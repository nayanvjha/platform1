import { Inject, Injectable } from '@nestjs/common';
import {
  budgetSaid,
  COST_LOT,
  type CostChange,
  type CostItemRate,
  type CostRatePut,
  type CostSheetRead,
  type CostSwapMake,
  type CostTry,
  type CostTryBody,
  type IntelligenceProject,
  type IntelligenceVersion,
} from '@tatva/contracts';
import { canonicalJson } from '@tatva/core';
import type { DbHandle } from '@tatva/db';
import { sql } from 'drizzle-orm';
import type { UserActor } from '../../common/access/current-user.decorator';
import { AuditService } from '../../common/audit/audit.service';
import { ApiError } from '../../common/errors/api-error';
import { DB } from '../../infra/infra.module';
import { firmAccess } from '../firms/firm-access';
import { invalid, rowsOf } from '../firms/firms.service';
import { FeatureFlagsService } from '../settings/feature-flags.service';
import { FirmEngineService } from './firm-engine.service';
import { IntelligenceService } from './intelligence.service';

type Tx = Parameters<Parameters<DbHandle['db']['transaction']>[0]>[0];
const RATES_MAX = 20_000;

/**
 * The cost sheet of a project's version. The quantities are the version's own, which is
 * written once; the rates are the firm's as they stood when the next version was made. So nothing
 * done later changes what an earlier version cost. The engine makes every price; it is asked between
 * transactions, never inside one, so that a slow answer holds no row.
 */
@Injectable()
export class CostSheetService {
  constructor(
    @Inject(DB) private readonly handle: DbHandle,
    private readonly flags: FeatureFlagsService,
    private readonly audit: AuditService,
    private readonly projects: IntelligenceService,
    private readonly engine: FirmEngineService,
  ) {}

  private async inFirm<T>(
    actor: UserActor,
    firmId: string,
    need: 'price.read' | 'price.write',
    work: (tx: Tx) => Promise<T>,
  ): Promise<T> {
    await this.flags.assertFirms();
    await this.flags.assertOn('lab_cost_sheet');
    await firmAccess(this.handle.db, actor.userId, firmId, need);
    return this.handle.db.transaction(work);
  }

  async open(actor: UserActor, firmId: string, id: string, n?: number): Promise<CostSheetRead> {
    return this.engine.costs.sheet(await this.priced(actor, firmId, id, n ?? null));
  }

  private async priced(
    actor: UserActor,
    firmId: string,
    id: string,
    n: number | null,
    need: 'price.read' | 'price.write' = 'price.read',
  ) {
    const { version, rates, more } = await this.inFirm(actor, firmId, need, (tx) =>
      this.read(tx, firmId, id, n),
    );
    return { version, rates, more };
  }

  /** `today` reads the rates a new version would get, also when the project stands on an older one. */
  async read(tx: Tx, firmId: string, id: string, n: number | null, today = false) {
    const [row] = await rowsOf<{
      body: object;
      version: object;
      next: string | null;
      versions: number;
    }>(
      tx,
      sql`SELECT p.body, v.body AS version,
                 (SELECT x.created_at::text FROM intelligence_versions x
                   WHERE x.firm_id = v.firm_id AND x.project_id = v.project_id AND x.n > v.n
                   ORDER BY x.n LIMIT 1) AS next,
                 (SELECT max(x.n) FROM intelligence_versions x
                   WHERE x.firm_id = v.firm_id AND x.project_id = v.project_id) AS versions
            FROM intelligence_versions v
            JOIN intelligence_projects p ON p.firm_id = v.firm_id AND p.id = v.project_id
           WHERE v.firm_id = ${firmId} AND v.project_id = ${id}
             AND (${n}::int IS NULL OR v.n = ${n}::int)
           ORDER BY v.n = p.current_version DESC NULLS LAST, v.n DESC LIMIT 1`,
    );
    if (!row) throw new ApiError('NOT_FOUND');
    const until = today ? null : row.next;
    const rates = await rowsOf<{
      rate_key: string;
      project: boolean;
      rate_paise: string | null;
      set_by: string | null;
      set_at: string | Date;
    }>(
      tx,
      sql`SELECT DISTINCT ON (r.project_id, r.rate_key)
                 r.rate_key, r.project_id IS NOT NULL AS project, r.rate_paise, u.name AS set_by,
                 r.created_at AS set_at
            FROM intelligence_item_rates r LEFT JOIN users u ON u.id = r.created_by_user_id
           WHERE r.firm_id = ${firmId} AND (r.project_id IS NULL OR r.project_id = ${id})
             AND (${until}::timestamptz IS NULL OR r.created_at < ${until}::timestamptz)
           ORDER BY r.project_id, r.rate_key, r.seq DESC`,
    );
    const project = row.body as IntelligenceProject;
    return {
      project,
      version: row.version as IntelligenceVersion,
      rates: rates.map((r): CostItemRate => ({
        rate_key: r.rate_key,
        scope: r.project ? 'project' : 'firm',
        rate_paise: r.rate_paise === null ? null : Number(r.rate_paise),
        set_by: r.set_by,
        set_at: new Date(r.set_at).toISOString(),
      })),
      more: {
        newest: row.next === null,
        versions: row.versions,
        budget_paise: budgetSaid(project),
      },
    };
  }

  /** What the change that waits for an answer would cost at these rates. Nothing is kept. */
  async change(actor: UserActor, firmId: string, id: string): Promise<CostChange> {
    const rates = await this.inFirm(actor, firmId, 'price.read', async (tx) => {
      const { rates: now, more } = await this.read(tx, firmId, id, null);
      const { rates: then } = await this.read(tx, firmId, id, null, true);
      return { now, then, more };
    });
    const { project } = await this.projects.open(actor, firmId, id);
    const { price } = await this.engine.costs.change({
      project: project as IntelligenceProject,
      ...rates,
    });
    if (!price) throw new ApiError('INVALID_STATE', { reason: 'no_change_waiting' });
    return price;
  }

  /** What another board or finish would do to the price. Nothing is kept. */
  async try(actor: UserActor, firmId: string, id: string, b: CostTryBody): Promise<CostTry> {
    const at = await this.priced(actor, firmId, id, b.version);
    const { tried } = await this.engine.costs.try({ ...at, swap: b.swap });
    if (!tried) throw invalid('swap', 'not_offered');
    return tried;
  }

  /** Makes it as a new version, through the same steps and checks as any change of the design. */
  async swap(
    actor: UserActor,
    firmId: string,
    id: string,
    b: CostSwapMake,
  ): Promise<CostSheetRead> {
    const at = await this.priced(actor, firmId, id, b.version, 'price.write');
    const { tried } = await this.engine.costs.try({ ...at, swap: b.swap });
    if (!tried) throw invalid('swap', 'not_offered');
    if (tried.total_paise !== b.total_paise)
      throw new ApiError('DESIGN_VERSION_CONFLICT', { reason: 'total_changed' });
    const open = await this.projects.open(actor, firmId, id);
    const project = open.project as IntelligenceProject & { proposal?: unknown };
    if (project.current !== b.version)
      throw new ApiError('INVALID_STATE', { reason: 'not_the_current_version' });
    if (project.proposal) throw new ApiError('INVALID_STATE', { reason: 'change_waiting' });
    const made = await this.engine.costs.swap({ project, swap: b.swap });
    if (!made.project) throw new ApiError('INVALID_STATE', { reason: 'refused' });
    await this.projects.save(actor, firmId, id, {
      project: made.project,
      revision: open.revision,
    });
    return this.open(actor, firmId, id);
  }

  async setRate(
    actor: UserActor,
    firmId: string,
    id: string,
    b: CostRatePut,
  ): Promise<CostSheetRead> {
    const at = await this.priced(actor, firmId, id, b.version, 'price.write');
    const { sheet: now } = await this.engine.costs.sheet(at);
    const said = (rates: readonly CostItemRate[]) =>
      canonicalJson(rates.filter((r) => r.rate_key === b.rate_key));
    await this.inFirm(actor, firmId, 'price.write', async (tx) => {
      // One at a time in a firm, so that what the person saw is still so when it is replaced.
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${`rate ${firmId}`}, 0))`);
      const today = await this.read(tx, firmId, id, b.version);
      if (!today.more.newest)
        throw new ApiError('INVALID_STATE', { reason: 'not_the_newest_version' });
      const line = now.lines.find((l) => l.rate_key === b.rate_key);
      // What the plan does not count takes one amount for its piece, and only on this project.
      const lump = line?.unit === COST_LOT;
      if (!line || (line.from === 'unknown' && !lump))
        throw invalid('rate_key', 'not_on_this_sheet');
      if (lump && b.scope === 'firm') throw invalid('scope', 'this_project_only');
      // Somebody else's rate for the same thing may have come in since the sheet was worked out.
      if (line.rate_paise !== b.was_paise || said(today.rates) !== said(at.rates))
        throw new ApiError('DESIGN_VERSION_CONFLICT', { reason: 'rate_changed' });
      const [many] = await rowsOf<{ n: number }>(
        tx,
        sql`SELECT count(*)::int AS n FROM intelligence_item_rates WHERE firm_id = ${firmId}`,
      );
      if (many!.n >= RATES_MAX)
        throw new ApiError('PROJECT_STATE', { reason: 'too_many_rates', max: RATES_MAX });
      const set = (project: string | null, paise: number | null) =>
        tx.execute(sql`
          INSERT INTO intelligence_item_rates (firm_id, project_id, rate_key, rate_paise, created_by_user_id)
          VALUES (${firmId}, ${project}, ${b.rate_key}, ${paise}, ${actor.userId})`);
      // A rate for the whole firm holds here too, so this project's own one goes.
      if (b.scope === 'firm') {
        await set(null, b.rate_paise);
        if (line.from === 'project') await set(id, null);
      } else await set(id, b.rate_paise);
      await this.audit.write(tx, {
        actor: { actorType: 'user', actorId: actor.userId },
        action: 'firm.item_rate_change',
        entityType: 'firm',
        entityId: firmId,
        after: { project_id: b.scope === 'project' ? id : null, taken_away: b.rate_paise === null },
      });
    });
    return this.open(actor, firmId, id, b.version);
  }
}
