import { Inject, Injectable } from '@nestjs/common';
import {
  roomTitle,
  type IntelligenceProject,
  type IntelligenceProjectList,
  type IntelligenceProjectPut,
  type IntelligenceProjectRead,
  type IntelligenceProjectSaved,
  type IntelligenceRates,
  type IntelligenceRatesPut,
} from '@tatva/contracts';
import type { DbHandle } from '@tatva/db';
import { sql } from 'drizzle-orm';
import type { UserActor } from '../../common/access/current-user.decorator';
import { AuditService } from '../../common/audit/audit.service';
import { ApiError } from '../../common/errors/api-error';
import { DB } from '../../infra/infra.module';
import { assertJobOpen, firmAccess, firmJobAccess } from '../firms/firm-access';
import { invalid, rowsOf } from '../firms/firms.service';
import { RoomEngineService } from '../room-engine/room-engine.service';
import { FeatureFlagsService } from '../settings/feature-flags.service';
import { FirmEngineService } from './firm-engine.service';

type Tx = Parameters<Parameters<DbHandle['db']['transaction']>[0]>[0];

const SHOWN = 200;
const PROJECTS_MAX = 2_000;
const iso = (v: string | Date) => new Date(v).toISOString();
const json = (v: unknown) => sql`${JSON.stringify(v)}::jsonb`;

/**
 * The projects a firm keeps, and its rate book. Three rules hold whatever a browser sends:
 * - a row is found by its firm and its id together, after the person's place in the firm is checked;
 * - a version that is kept once never changes and never goes missing from its project;
 * - a new version is priced and checked again here, so a price nobody worked out is never kept.
 * What was said in a project is written to no log and no audit entry.
 */
@Injectable()
export class IntelligenceService {
  constructor(
    @Inject(DB) private readonly handle: DbHandle,
    private readonly flags: FeatureFlagsService,
    private readonly audit: AuditService,
    private readonly engine: RoomEngineService,
    private readonly firmEngine: FirmEngineService,
  ) {}

  private async inFirm<T>(
    actor: UserActor,
    firmId: string,
    need: 'price.read' | 'price.write',
    work: (tx: Tx) => Promise<T>,
  ): Promise<T> {
    await this.flags.assertFirms();
    await firmAccess(this.handle.db, actor.userId, firmId, need);
    return this.handle.db.transaction(work);
  }

  private log(tx: Tx, actor: UserActor, firmId: string, action: string, after: object) {
    return this.audit.write(tx, {
      actor: { actorType: 'user', actorId: actor.userId },
      action,
      entityType: 'firm',
      entityId: firmId,
      after: { ...after },
    });
  }

  async list(actor: UserActor, firmId: string, job?: string): Promise<IntelligenceProjectList> {
    if (job) await this.flags.assertOn('lab_client_rooms');
    return this.inFirm(actor, firmId, 'price.read', async (tx) => {
      if (job) await firmJobAccess(tx, actor.userId, { firm_id: firmId, id: job }, 'price.read');
      const rows = await rowsOf<{
        id: string;
        title: string;
        total_paise: string | null;
        versions: number;
        rates: string | null;
        job_id: string | null;
        updated_at: string | Date;
      }>(
        tx,
        sql`SELECT p.id, p.title, p.total_paise, p.rates_name AS rates, p.job_id, p.updated_at,
                   (SELECT count(*)::int FROM intelligence_versions v
                     WHERE v.firm_id = p.firm_id AND v.project_id = p.id) AS versions
              FROM intelligence_projects p
             WHERE p.firm_id = ${firmId} ${job ? sql`AND p.job_id = ${job}` : sql``}
             ORDER BY p.updated_at DESC, p.id LIMIT ${SHOWN}`,
      );
      // With a cost sheet the firm's price comes from its own rates. The quick estimate kept with a
      // room is another number, so it is not given beside it.
      const sheets = await this.flags.isOn('lab_cost_sheet');
      return {
        data: rows.map(({ updated_at, total_paise, ...r }) => ({
          ...r,
          total_paise: sheets || total_paise === null ? null : Number(total_paise),
          saved_at: iso(updated_at),
        })),
      };
    });
  }

  open(actor: UserActor, firmId: string, id: string): Promise<IntelligenceProjectRead> {
    return this.inFirm(actor, firmId, 'price.read', async (tx) => {
      const [row] = await rowsOf<{
        body: object;
        revision: number;
        job_id: string | null;
        updated_at: string | Date;
      }>(
        tx,
        sql`SELECT body, revision, job_id, updated_at FROM intelligence_projects
             WHERE firm_id = ${firmId} AND id = ${id}`,
      );
      if (!row) throw new ApiError('NOT_FOUND');
      const versions = await rowsOf<{ body: object }>(
        tx,
        sql`SELECT body FROM intelligence_versions
             WHERE firm_id = ${firmId} AND project_id = ${id} ORDER BY n`,
      );
      return {
        project: { ...row.body, id, versions: versions.map((v) => v.body) },
        revision: row.revision,
        job_id: row.job_id,
        saved_at: iso(row.updated_at),
      };
    });
  }

  async save(
    actor: UserActor,
    firmId: string,
    id: string,
    { project, revision, job_id }: IntelligenceProjectPut,
  ): Promise<IntelligenceProjectSaved> {
    if (job_id) await this.flags.assertOn('lab_client_rooms');
    const { versions: sent } = project;
    const old = await this.inFirm(actor, firmId, 'price.write', (tx) =>
      rowsOf<{ n: number }>(
        tx,
        sql`SELECT n FROM intelligence_versions WHERE firm_id = ${firmId} AND project_id = ${id}`,
      ),
    );
    // Asked before the project is locked, so that a slow answer holds nobody up.
    const checked = sent.filter((v) => !old.some((o) => o.n === v.n));
    const wrong = new Map((await this.engine.wrong(checked)).map((w) => [w.n, w.why]));
    return this.inFirm(actor, firmId, 'price.write', async (tx) => {
      const { versions, ...body } = project;
      if (project.id !== id) throw invalid('project.id', 'not_this_project');
      if (new Set(versions.map((v) => v.n)).size !== versions.length)
        throw invalid('project.versions', 'repeated');
      const now = versions.find((v) => v.n === project.current) ?? null;
      if (project.current !== null && !now) throw invalid('project.current', 'unknown_version');

      const [row] = await rowsOf<{
        revision: number;
        same: boolean;
        job_id: string | null;
        updated_at: string | Date;
      }>(
        tx,
        sql`SELECT revision, job_id, updated_at, body = ${json(body)} AS same FROM intelligence_projects
             WHERE firm_id = ${firmId} AND id = ${id} FOR UPDATE`,
      );
      if (row && job_id && row.job_id !== job_id) throw new ApiError('NOT_FOUND');
      const job = row ? row.job_id : (job_id ?? null);
      if (job)
        assertJobOpen(
          await firmJobAccess(tx, actor.userId, { firm_id: firmId, id: job }, 'price.write', true),
        );
      if (row && row.revision !== revision) {
        // The answer to this very save was lost on its way, and the browser sends it once more.
        if (row.same && row.revision === (revision ?? 0) + 1)
          return { revision: row.revision, saved_at: iso(row.updated_at) };
        throw new ApiError('DESIGN_VERSION_CONFLICT', { current_version: row.revision });
      }
      if (!row && revision !== null) throw new ApiError('NOT_FOUND');
      if (!row) {
        const [many] = await rowsOf<{ n: number }>(
          tx,
          sql`SELECT count(*)::int AS n FROM intelligence_projects WHERE firm_id = ${firmId}`,
        );
        if (many!.n >= PROJECTS_MAX)
          throw new ApiError('PROJECT_STATE', { reason: 'too_many_projects', max: PROJECTS_MAX });
      }
      const [saved] = await rowsOf<{ revision: number; updated_at: string | Date }>(
        tx,
        sql`INSERT INTO intelligence_projects (firm_id, id, title, body, current_version, total_paise,
                                               rates_name, job_id, created_by_user_id, updated_by_user_id)
            VALUES (${firmId}, ${id}, ${roomTitle(project).slice(0, 120)}, ${json(body)}, ${project.current},
                    ${now?.estimate.total_paise ?? null}, ${project.rates?.name ?? null}, ${job},
                    ${actor.userId}, ${actor.userId})
            ON CONFLICT (firm_id, id) DO UPDATE
              SET title = EXCLUDED.title, body = EXCLUDED.body,
                  current_version = EXCLUDED.current_version, total_paise = EXCLUDED.total_paise,
                  rates_name = EXCLUDED.rates_name, updated_by_user_id = EXCLUDED.updated_by_user_id,
                  revision = intelligence_projects.revision + 1, updated_at = now()
              WHERE intelligence_projects.revision = ${revision ?? 0}
            RETURNING revision, updated_at`,
      );
      // Two people made the first save of the same project at the same moment.
      if (!saved) throw new ApiError('DESIGN_VERSION_CONFLICT', { current_version: 1 });
      await this.keepVersions(tx, actor, firmId, id, versions, (n) =>
        checked.some((v) => v.n === n) ? wrong.get(n) : 'not_readable',
      );
      return { revision: saved.revision, saved_at: iso(saved.updated_at) };
    });
  }

  private async keepVersions(
    tx: Tx,
    actor: UserActor,
    firmId: string,
    id: string,
    versions: IntelligenceProject['versions'],
    wrongIn: (n: number) => string | undefined,
  ): Promise<void> {
    const kept = new Set<number>();
    const old = await rowsOf<{ n: number; same: boolean | null }>(
      tx,
      sql`SELECT v.n, v.body = s.body AS same
            FROM intelligence_versions v
            LEFT JOIN jsonb_array_elements(${json(versions)}) AS s(body)
              ON (s.body->>'n')::int = v.n
           WHERE v.firm_id = ${firmId} AND v.project_id = ${id}`,
    );
    for (const { n, same } of old) {
      if (!same) throw invalid(`project.versions.${n}`, same === null ? 'missing' : 'changed');
      kept.add(n);
    }
    for (const v of versions.filter((x) => !kept.has(x.n))) {
      const why = wrongIn(v.n);
      if (why) throw invalid(`project.versions.${v.n}`, why);
      await tx.execute(sql`
        INSERT INTO intelligence_versions (firm_id, project_id, n, body, total_paise, created_by_user_id)
        VALUES (${firmId}, ${id}, ${v.n}, ${json(v)}, ${v.estimate.total_paise}, ${actor.userId})`);
    }
  }

  remove(actor: UserActor, firmId: string, id: string): Promise<void> {
    return this.inFirm(actor, firmId, 'price.write', async (tx) => {
      const gone = await rowsOf<{ id: string }>(
        tx,
        sql`DELETE FROM intelligence_projects WHERE firm_id = ${firmId} AND id = ${id} RETURNING id`,
      );
      if (!gone.length) throw new ApiError('NOT_FOUND');
      await this.log(tx, actor, firmId, 'firm.intelligence_project_delete', { project_id: id });
    });
  }

  rates(actor: UserActor, firmId: string): Promise<IntelligenceRates> {
    return this.inFirm(actor, firmId, 'price.read', (tx) => this.book(tx, firmId));
  }

  private async book(tx: Tx, firmId: string): Promise<IntelligenceRates> {
    const [row] = await rowsOf<IntelligenceRates>(
      tx,
      sql`SELECT book, revision FROM intelligence_rate_books WHERE firm_id = ${firmId}`,
    );
    return row ? { book: row.book, revision: row.revision } : { book: null, revision: null };
  }

  /** Prices already worked out stay as they are: a project keeps the rates it was made with. */
  async setRates(
    actor: UserActor,
    firmId: string,
    { book, revision }: IntelligenceRatesPut,
  ): Promise<IntelligenceRates> {
    // Nobody without a place in the firm has the engine asked for them.
    await this.inFirm(actor, firmId, 'price.write', () => Promise.resolve());
    if (book && !(await this.firmEngine.bookUsable(book))) throw invalid('book', 'not_usable');
    return this.inFirm(actor, firmId, 'price.write', async (tx) => {
      const at = sql`firm_id = ${firmId} AND revision = ${revision ?? 0}`;
      const done = await rowsOf<{ firm_id: string }>(
        tx,
        book === null
          ? sql`DELETE FROM intelligence_rate_books WHERE ${at} RETURNING firm_id`
          : revision === null
            ? sql`INSERT INTO intelligence_rate_books (firm_id, book, updated_by_user_id)
                  VALUES (${firmId}, ${json(book)}, ${actor.userId})
                  ON CONFLICT (firm_id) DO NOTHING RETURNING firm_id`
            : sql`UPDATE intelligence_rate_books
                     SET book = ${json(book)}, revision = revision + 1,
                         updated_by_user_id = ${actor.userId}, updated_at = now()
                   WHERE ${at} RETURNING firm_id`,
      );
      const now = await this.book(tx, firmId);
      if (!done.length) {
        if (book === null && now.book === null) return now;
        throw new ApiError('DESIGN_VERSION_CONFLICT', { current_version: now.revision });
      }
      await this.log(tx, actor, firmId, 'firm.rate_book_change', { revision: now.revision });
      return now;
    });
  }
}
