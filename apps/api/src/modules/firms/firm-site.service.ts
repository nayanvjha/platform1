import { createHash } from 'node:crypto';
import {
  firmRoleCan,
  SITE_PHOTOS_MOST,
  SITE_QUESTIONS_MOST,
  SiteStage,
  type FirmSite,
  type FirmSiteStage,
  type SiteAnswerPut,
  type SitePhoto,
  type SitePhotoCreate,
  type SiteQuestion,
  type SiteQuestionCreate,
  type SiteStagePut,
} from '@tatva/contracts';
import type { DbHandle } from '@tatva/db';
import { screenText } from '@tatva/core';
import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import type { UserActor } from '../../common/access/current-user.decorator';
import { AuditService } from '../../common/audit/audit.service';
import type { Tx } from '../../common/database/transaction';
import { ApiError } from '../../common/errors/api-error';
import { DB } from '../../infra/infra.module';
import type { Runner } from '../conversations/conversation-views';
import { FilesService } from '../files/files.service';
import { invalid } from '../project-record/project-milestones.store';
import { FeatureFlagsService } from '../settings/feature-flags.service';
import { firmJobAccess, type FirmJobRef, type FirmJobRow } from './firm-access';
import { rowsOf } from './firms.service';

type When = Date | string;
const iso = (d: When) => new Date(d).toISOString();
const state = (reason: string) => new ApiError('PROJECT_STATE', { reason });
const TODAY = sql`(now() AT TIME ZONE 'Asia/Kolkata')::date`;

/** What each stage is kept as: one row of `project_milestones`, known by its key. */
const AS_KEPT: Record<SiteStage, { key: string; seq: number; title: string }> = {
  measured: { key: '5e000000-0000-4000-8000-000000000001', seq: 1901, title: 'Site measured' },
  boards_cut: { key: '5e000000-0000-4000-8000-000000000002', seq: 1902, title: 'Boards cut' },
  made: { key: '5e000000-0000-4000-8000-000000000003', seq: 1903, title: 'Made in the workshop' },
  delivered: { key: '5e000000-0000-4000-8000-000000000004', seq: 1904, title: 'Delivered' },
  fitted: { key: '5e000000-0000-4000-8000-000000000005', seq: 1905, title: 'Fitted' },
};
/** The places in the job's order that the steps of its rooms take, below those of a whole job. */
const ROOM_SEQ = { first: 1001, last: 1900 };
/** A step of one room has a key of its own, the same one every time it is worked out. */
function keyOf(stage: SiteStage, design: string | null): string {
  if (design === null) return AS_KEPT[stage].key;
  const h = createHash('sha256').update(`site:${design}:${stage}`).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
}
const STAGES = SiteStage.options;

interface StageRow {
  id: string;
  milestone_key: string;
  due: string;
  late: boolean;
  status: string;
  submitted_at: When | null;
  estimate_version: number;
  moved: string | null;
}
/** What the client agreed to: one room's proposal, or a quote for the whole job. */
interface Agreed {
  version: number;
  at: When;
  /** The design it was proposed from; null for a quote written by hand. */
  design_id: string | null;
  room_id: string | null;
  design_version: number | null;
  moved_on: boolean;
}
interface QuestionRow {
  id: string;
  title: string;
  asked_by: string | null;
  created_at: When;
  due: string | null;
  late: boolean;
  resolution_note: string | null;
  answered_by: string | null;
  fixed_at: When | null;
}

/** The site as the database has it: a photo is still a file, not yet an address. */
interface KeptPhoto {
  id: string;
  file_id: string;
  added_at: string;
}
type WithFiles<T> = Omit<T, 'photos'> & { photos: KeptPhoto[] };
interface Kept extends Omit<FirmSite, 'stages' | 'questions'> {
  stages: WithFiles<FirmSiteStage>[];
  questions: WithFiles<SiteQuestion>[];
}

/**
 * The site work of a job, against the version its client agreed to and never before. A stage
 * is a milestone and a question is an issue of the job's own record, so there is no second one. Each
 * room that was agreed to has steps of its own; the questions are the job's. A
 * stage has a row only once the firm gave its day or did it. "Done" is the firm's own word
 * (`submitted`); `confirmed` stays the client's, and nobody gives it here.
 */
@Injectable()
export class FirmSiteService {
  constructor(
    @Inject(DB) private readonly handle: DbHandle,
    private readonly flags: FeatureFlagsService,
    private readonly files: FilesService,
    private readonly audit: AuditService,
  ) {}

  private async assertOn(): Promise<void> {
    await this.flags.assertFirms();
    await this.flags.assertOn('lab_firm_site');
  }

  async read(actor: UserActor, ref: FirmJobRef, room?: string): Promise<FirmSite> {
    await this.assertOn();
    const site = await this.handle.db.transaction(async (tx) =>
      this.view(tx, await firmJobAccess(tx, actor.userId, ref, 'job.read'), room),
    );
    return this.signed(actor.userId, site);
  }

  /** Every write: the job is locked, and has to have a version its client agreed to. */
  private async write(
    actor: UserActor,
    ref: FirmJobRef,
    room: string | undefined,
    what: string,
    work: (tx: Tx, job: FirmJobRow, agreed: Agreed) => Promise<void>,
  ): Promise<FirmSite> {
    await this.assertOn();
    const site = await this.handle.db.transaction(async (tx) => {
      const job = await firmJobAccess(tx, actor.userId, ref, 'job.write', true);
      const agreed = await this.agreedTo(tx, job.id, room);
      if (!agreed) throw state('no_approval');
      if (job.status !== 'active') throw state(job.status);
      await work(tx, job, agreed);
      await tx.execute(sql`UPDATE projects SET updated_at = now() WHERE id = ${job.id}`);
      await this.audit.write(tx, {
        actor: { actorType: 'user', actorId: actor.userId },
        action: `firm_site.${what}`,
        entityType: 'project',
        entityId: job.id,
      });
      return this.view(tx, job, room);
    });
    return this.signed(actor.userId, site);
  }

  putStage(
    actor: UserActor,
    ref: FirmJobRef,
    stage: SiteStage,
    body: SiteStagePut,
    room?: string,
  ): Promise<FirmSite> {
    return this.write(actor, ref, room, 'stage', async (tx, job, { version, design_id }) => {
      const rows = await this.stageRows(tx, job.id, design_id);
      const row = rows.get(stage);
      const done = (s: SiteStage) => rows.get(s)?.status === 'submitted';
      const key = keyOf(stage, design_id);
      const { title } = AS_KEPT[stage];
      const seq =
        design_id === null
          ? sql`${AS_KEPT[stage].seq}::int`
          : sql`(SELECT coalesce(max(seq), ${ROOM_SEQ.first - 1}::int) + 1 FROM project_milestones
                  WHERE project_id = ${job.id} AND seq BETWEEN ${ROOM_SEQ.first} AND ${ROOM_SEQ.last})`;
      if ('due' in body) {
        if (done(stage)) throw state('stage_done');
        if (!row) {
          await tx.execute(sql`
            INSERT INTO project_milestones (project_id, milestone_key, seq, title, planned_date,
                                            due_date, estimate_version)
            VALUES (${job.id}, ${key}, ${seq}, ${title}, ${body.due}, ${body.due}, ${version})`);
          return;
        }
        if (row.due === body.due) return;
        if (!body.reason) throw invalid([{ path: '$.reason', rule: 'required' }]);
        if (screenText(body.reason) !== null) throw new ApiError('BLOCKED_TEXT');
        await tx.execute(sql`
          INSERT INTO project_milestone_date_changes (milestone_id, from_date, to_date, reason,
                                                      changed_by_user_id)
          VALUES (${row.id}, ${row.due}, ${body.due}, ${body.reason}, ${actor.userId})`);
        await tx.execute(
          sql`UPDATE project_milestones SET due_date = ${body.due} WHERE id = ${row.id}`,
        );
        return;
      }
      if (body.done === done(stage)) return;
      const at = STAGES.indexOf(stage);
      // Boards are not cut before the site is measured, and an earlier step is not undone under a later one.
      if (body.done && !STAGES.slice(0, at).every(done)) throw state('stage_before');
      if (!body.done && STAGES.slice(at + 1).some(done)) throw state('stage_after');
      if (!body.done)
        await tx.execute(sql`
          UPDATE project_milestones SET status = 'in_progress', submitted_at = NULL
           WHERE id = ${row!.id}`);
      else if (row)
        await tx.execute(sql`
          UPDATE project_milestones
             SET status = 'submitted', submitted_at = now(), started_at = coalesce(started_at, now()),
                 estimate_version = ${version}
           WHERE id = ${row.id}`);
      else
        await tx.execute(sql`
          INSERT INTO project_milestones (project_id, milestone_key, seq, title, planned_date, due_date,
                                          estimate_version, status, started_at, submitted_at)
          VALUES (${job.id}, ${key}, ${seq}, ${title}, ${TODAY}, ${TODAY}, ${version}, 'submitted',
                  now(), now())`);
    });
  }

  ask(
    actor: UserActor,
    ref: FirmJobRef,
    body: SiteQuestionCreate,
    room?: string,
  ): Promise<FirmSite> {
    return this.write(actor, ref, room, 'question', async (tx, job) => {
      if (screenText(body.question) !== null) throw new ApiError('BLOCKED_TEXT');
      const [n] = await rowsOf<{ n: number }>(
        tx,
        sql`SELECT count(*)::int AS n FROM project_issues
             WHERE project_id = ${job.id} AND kind = 'issue'`,
      );
      if (n!.n >= SITE_QUESTIONS_MOST) throw state('too_many_questions');
      await tx.execute(sql`
        INSERT INTO project_issues (project_id, kind, title, severity, owner_user_id,
                                    raised_by_user_id, due_date)
        VALUES (${job.id}, 'issue', ${body.question}, 'minor', ${actor.userId}, ${actor.userId},
                ${body.due})`);
    });
  }

  answer(
    actor: UserActor,
    ref: FirmJobRef,
    questionId: string,
    body: SiteAnswerPut,
    room?: string,
  ): Promise<FirmSite> {
    return this.write(actor, ref, room, 'answer', async (tx, job) => {
      if (screenText(body.answer) !== null) throw new ApiError('BLOCKED_TEXT');
      const [q] = await rowsOf<{ status: string }>(
        tx,
        sql`SELECT status FROM project_issues
             WHERE id = ${questionId} AND project_id = ${job.id} AND kind = 'issue'`,
      );
      if (!q) throw new ApiError('NOT_FOUND');
      if (q.status === 'fixed') throw state('answered');
      await tx.execute(sql`
        UPDATE project_issues
           SET status = 'fixed', resolution_note = ${body.answer}, fixed_at = now(),
               fixed_by_user_id = ${actor.userId}, started_at = coalesce(started_at, now()),
               updated_at = now()
         WHERE id = ${questionId}`);
    });
  }

  addPhoto(
    actor: UserActor,
    ref: FirmJobRef,
    body: SitePhotoCreate,
    room?: string,
  ): Promise<FirmSite> {
    return this.write(actor, ref, room, 'photo', async (tx, job, { design_id }) => {
      const [target] = await rowsOf<{ id: string; n: number }>(
        tx,
        'stage' in body
          ? sql`SELECT m.id, (SELECT count(*)::int FROM project_evidence WHERE milestone_id = m.id) AS n
                  FROM project_milestones m
                 WHERE m.project_id = ${job.id} AND m.milestone_key = ${keyOf(body.stage, design_id)}`
          : sql`SELECT i.id, (SELECT count(*)::int FROM project_evidence WHERE issue_id = i.id) AS n
                  FROM project_issues i
                 WHERE i.project_id = ${job.id} AND i.id = ${body.question_id} AND i.kind = 'issue'`,
      );
      if (!target) throw 'stage' in body ? state('stage_not_begun') : new ApiError('NOT_FOUND');
      if (target.n >= SITE_PHOTOS_MOST) throw state('too_many_photos');
      // From here on the photo is the firm's: its staff see it, and it goes when the firm goes.
      const [file] = await rowsOf(
        tx,
        sql`UPDATE files SET firm_id = ${job.firm_id}
             WHERE id = ${body.file_id} AND owner_user_id = ${actor.userId}
               AND purpose::text = 'project_evidence' AND deleted_at IS NULL
               AND (firm_id IS NULL OR firm_id = ${job.firm_id})
               AND NOT EXISTS (SELECT 1 FROM project_evidence e WHERE e.file_id = files.id)
             RETURNING id`,
      );
      if (!file) throw invalid([{ path: '$.file_id', rule: 'file_not_allowed' }]);
      await tx.execute(
        'stage' in body
          ? sql`INSERT INTO project_evidence (project_id, milestone_id, file_id, uploaded_by_user_id)
                VALUES (${job.id}, ${target.id}, ${body.file_id}, ${actor.userId})`
          : sql`INSERT INTO project_evidence (project_id, issue_id, role, file_id, uploaded_by_user_id)
                VALUES (${job.id}, ${target.id}, 'report', ${body.file_id}, ${actor.userId})`,
      );
    });
  }

  private async stageRows(
    run: Runner,
    jobId: string,
    design: string | null,
  ): Promise<Map<SiteStage, StageRow>> {
    const rows = await rowsOf<StageRow>(
      run,
      sql`SELECT m.id, m.milestone_key, to_char(m.due_date, 'YYYY-MM-DD') AS due,
                 m.due_date < ${TODAY} AS late, m.status, m.submitted_at, m.estimate_version,
                 (SELECT c.reason FROM project_milestone_date_changes c WHERE c.milestone_id = m.id
                   ORDER BY c.created_at DESC, c.id LIMIT 1) AS moved
            FROM project_milestones m WHERE m.project_id = ${jobId}`,
    );
    const by = new Map(rows.map((r) => [r.milestone_key, r]));
    return new Map(
      STAGES.flatMap((s) => {
        const r = by.get(keyOf(s, design));
        return r ? [[s, r] as const] : [];
      }),
    );
  }

  /** The yes that stands for a room, or the last one of the job when no room is named. */
  private async agreedTo(tx: Tx, jobId: string, room?: string): Promise<Agreed | undefined> {
    const [agreed] = await rowsOf<Agreed>(
      tx,
      sql`SELECT e.version, coalesce(e.decided_at, p.accepted_at, p.updated_at) AS at,
                 x.design_id, d.id AS room_id, x.design_version,
                 coalesce((d.body->>'current')::int <> x.design_version, false) AS moved_on
            FROM projects p
            JOIN project_estimates e ON e.project_id = p.id
            LEFT JOIN firm_proposals x ON x.project_id = p.id AND x.version = e.version
            LEFT JOIN intelligence_projects d ON d.id = x.design_id AND d.firm_id = p.firm_id
                                             AND d.job_id = p.id
           WHERE p.id = ${jobId}
             AND ${room ? sql`d.id = ${room} AND e.status = 'accepted'` : sql`e.version = p.accepted_estimate_version`}`,
    );
    return agreed;
  }

  private async view(tx: Tx, job: FirmJobRow, room?: string): Promise<Kept> {
    const agreed = await this.agreedTo(tx, job.id, room);
    const rooms = await rowsOf<FirmSite['rooms'][number]>(
      tx,
      sql`SELECT d.id AS room_id, x.content->>'title' AS title,
                 (SELECT count(*)::int FROM project_milestones m
                    JOIN firm_proposals y ON y.project_id = m.project_id
                                         AND y.version = m.estimate_version
                   WHERE m.project_id = e.project_id AND y.design_id = d.id
                     AND m.status = 'submitted') AS stages_done
            FROM project_estimates e
            JOIN firm_proposals x ON x.project_id = e.project_id AND x.version = e.version
            JOIN intelligence_projects d ON d.id = x.design_id AND d.job_id = e.project_id
           WHERE e.project_id = ${job.id} AND e.status = 'accepted'
           ORDER BY e.decided_at DESC, e.version DESC LIMIT 200`,
    );
    if (!agreed) return { agreed: null, rooms, can_write: false, stages: [], questions: [] };
    const { design_id, ...said } = agreed;
    const stages = await this.stageRows(tx, job.id, design_id);
    const questions = await rowsOf<QuestionRow>(
      tx,
      sql`SELECT i.id, i.title, i.created_at, to_char(i.due_date, 'YYYY-MM-DD') AS due,
                 coalesce(i.due_date < ${TODAY}, false) AS late, i.resolution_note, i.fixed_at,
                 nullif(split_part(btrim(a.name), ' ', 1), '') AS asked_by,
                 nullif(split_part(btrim(b.name), ' ', 1), '') AS answered_by
            FROM project_issues i
            LEFT JOIN users a ON a.id = i.raised_by_user_id
            LEFT JOIN users b ON b.id = i.fixed_by_user_id
           WHERE i.project_id = ${job.id} AND i.kind = 'issue'
           ORDER BY i.fixed_at DESC NULLS FIRST, i.due_date NULLS LAST, i.created_at, i.id
           LIMIT ${SITE_QUESTIONS_MOST}`,
    );
    const photos = await this.photos(tx, job.id);
    return {
      agreed: { ...said, at: iso(said.at) },
      rooms,
      can_write: job.status === 'active' && firmRoleCan(job.role, 'job.write'),
      stages: STAGES.map((stage) => {
        const r = stages.get(stage);
        const done = r?.status === 'submitted';
        return {
          stage,
          due: r?.due ?? null,
          late: r !== undefined && !done && r.late,
          done_at: done ? iso(r.submitted_at!) : null,
          done_version: done ? r.estimate_version : null,
          moved: r?.moved ?? null,
          photos: (r && photos.get(r.id)) ?? [],
        };
      }),
      questions: questions.map((q) => ({
        id: q.id,
        question: q.title,
        asked_by: q.asked_by,
        asked_at: iso(q.created_at),
        due: q.due,
        late: q.fixed_at === null && q.late,
        answer: q.resolution_note,
        answered_by: q.answered_by,
        answered_at: q.fixed_at === null ? null : iso(q.fixed_at),
        photos: photos.get(q.id) ?? [],
      })),
    };
  }

  /** The photos of the job by the stage or question they are on, oldest first. */
  private async photos(run: Runner, jobId: string): Promise<Map<string, KeptPhoto[]>> {
    const rows = await rowsOf<{ id: string; on: string; file_id: string; created_at: When }>(
      run,
      sql`SELECT id, coalesce(milestone_id, issue_id) AS on, file_id, created_at
            FROM project_evidence
           WHERE project_id = ${jobId} AND num_nonnulls(milestone_id, issue_id) = 1
           ORDER BY created_at, id`,
    );
    const by = new Map<string, KeptPhoto[]>();
    for (const r of rows)
      by.set(r.on, [
        ...(by.get(r.on) ?? []),
        { id: r.id, file_id: r.file_id, added_at: iso(r.created_at) },
      ]);
    return by;
  }

  /** Each photo with addresses that end in minutes. Asked for after the transaction, on its own connection. */
  private async signed(me: string, site: Kept): Promise<FirmSite> {
    const link = async (file: string, variant: 'thumb' | 'display') => {
      try {
        return (await this.files.readerLink(me, file, variant)).path;
      } catch (e) {
        // Still being checked, or gone: the place stays, without a picture.
        if (e instanceof ApiError) return null;
        throw e;
      }
    };
    const photos = (list: KeptPhoto[]): Promise<SitePhoto[]> =>
      Promise.all(
        list.map(async ({ file_id, ...p }) => ({
          ...p,
          thumb_path: await link(file_id, 'thumb'),
          display_path: await link(file_id, 'display'),
        })),
      );
    return {
      ...site,
      stages: await Promise.all(
        site.stages.map(async (s) => ({ ...s, photos: await photos(s.photos) })),
      ),
      questions: await Promise.all(
        site.questions.map(async (q) => ({ ...q, photos: await photos(q.photos) })),
      ),
    };
  }
}
