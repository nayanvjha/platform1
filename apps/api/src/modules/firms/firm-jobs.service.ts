import { Inject, Injectable } from '@nestjs/common';
import {
  firmRoleCan,
  RECORDED_BY_FIRM,
  type FirmApproval,
  type FirmApprovalCreate,
  type FirmJob,
  type FirmJobClose,
  type FirmJobCreate,
  type FirmJobList,
  type FirmJobPatch,
  type FirmJobPlanCreate,
  type FirmJobPlanMade,
  type FirmJobStatus,
  type FirmJobSummary,
  type FirmProofKind,
  type FirmQuoteState,
  type QuoteDocument,
} from '@tatva/contracts';
import type { DbHandle } from '@tatva/db';
import { sql } from 'drizzle-orm';
import type { UserActor } from '../../common/access/current-user.decorator';
import { AuditService } from '../../common/audit/audit.service';
import { ApiError } from '../../common/errors/api-error';
import { DB } from '../../infra/infra.module';
import { PlansService } from '../plans/plans.service';
import { DAY_S, ProjectRecordService } from '../project-record/project-record.service';
import { money } from '../quotation-studio/library.service';
import { assertFeeOptionChosen, recordAcceptedFee, todayIst } from '../quotation-studio/priced';
import {
  assertJobOpen,
  firmAccess,
  firmJobAccess,
  sameRoom,
  type FirmJobRef,
  type FirmJobRow,
} from './firm-access';
import { firstName, FirmsService, invalid, rowsOf, screen } from './firms.service';

type Tx = Parameters<Parameters<DbHandle['db']['transaction']>[0]>[0];

const PLANS_MAX = 10;
const JOBS_SHOWN = 200;
const iso = (v: string | Date) => new Date(v).toISOString();

const STATUS: Record<FirmJobRow['status'], FirmJobStatus> = {
  proposed: 'open',
  active: 'approved',
  handover: 'approved',
  closed: 'done',
  cancelled: 'dropped',
};
const QUOTE_STATE: Record<QuoteDocument['status'], FirmQuoteState> = {
  draft: 'draft',
  sent: 'final',
  accepted: 'approved',
  declined: 'replaced',
  withdrawn: 'replaced',
  superseded: 'replaced',
};

interface JobRow {
  id: string;
  title: string;
  status: FirmJobRow['status'];
  client_id: string;
  client_name: string;
  updated_at: string | Date;
}

/**
 * A firm's jobs for clients who are not on Tatva. They use the same estimates, quotes and
 * plans as every job, and never a homeowner, a conversation, a card or a notice. An agreement is
 * "Recorded by the firm": the client approved nothing here.
 */
@Injectable()
export class FirmJobsService {
  constructor(
    @Inject(DB) private readonly handle: DbHandle,
    private readonly firms: FirmsService,
    private readonly records: ProjectRecordService,
    private readonly plans: PlansService,
    private readonly audit: AuditService,
  ) {}

  private get db() {
    return this.handle.db;
  }

  private write(
    tx: Tx,
    actor: UserActor,
    jobId: string,
    action: string,
    after: Record<string, unknown> = {},
  ): Promise<void> {
    return this.audit.write(tx, {
      actor: { actorType: 'user', actorId: actor.userId },
      action,
      entityType: 'project',
      entityId: jobId,
      after,
    });
  }

  private summary(r: JobRow): FirmJobSummary {
    return {
      id: r.id,
      title: r.title,
      kind: 'external',
      client: { id: r.client_id, name: r.client_name },
      status: STATUS[r.status],
      updated_at: iso(r.updated_at),
    };
  }

  async list(actor: UserActor, firmId: string): Promise<FirmJobList> {
    await this.firms.assertOn();
    await firmAccess(this.db, actor.userId, firmId, 'job.read');
    const rows = await rowsOf<JobRow>(
      this.db,
      sql`SELECT p.id, p.title, p.status::text AS status, p.updated_at, c.id AS client_id,
                 c.name AS client_name
            FROM projects p JOIN firm_clients c ON c.id = p.firm_client_id AND c.firm_id = p.firm_id
           WHERE p.firm_id = ${firmId} AND p.kind = 'external'
           ORDER BY p.updated_at DESC, p.id LIMIT ${JOBS_SHOWN}`,
    );
    return { data: rows.map((r) => this.summary(r)) };
  }

  async create(actor: UserActor, firmId: string, body: FirmJobCreate): Promise<FirmJob> {
    await this.firms.assertOn();
    await this.records.assertOn();
    screen(body.title);
    const limit = await this.records.limit('project_create_per_day');
    const id = await this.db.transaction(async (tx) => {
      await firmAccess(tx, actor.userId, firmId, 'job.write', true);
      const [client] = await rowsOf(
        tx,
        sql`SELECT 1 FROM firm_clients
             WHERE id = ${body.client_id} AND firm_id = ${firmId} AND erased_at IS NULL FOR SHARE`,
      );
      if (!client) throw new ApiError('NOT_FOUND');
      const [made] = await rowsOf<{ n: number; oldest: string | null }>(
        tx,
        sql`SELECT count(*)::int AS n, min(created_at) AS oldest FROM projects
             WHERE firm_id = ${firmId} AND created_by_user_id = ${actor.userId}
               AND created_at > now() - interval '1 day'`,
      );
      if (Number(made!.n) >= limit) throw this.records.rateLimited(made!.oldest, DAY_S);
      const [job] = await rowsOf<{ id: string }>(
        tx,
        sql`INSERT INTO projects (kind, firm_id, firm_client_id, title, created_by_user_id)
            VALUES ('external', ${firmId}, ${body.client_id}, ${body.title}, ${actor.userId})
            RETURNING id`,
      );
      await this.records.history(tx, job!.id, 'project_updated', actor.userId, {
        change: 'created',
      });
      await this.write(tx, actor, job!.id, 'firm_job.create', { firm_id: firmId });
      return job!.id;
    });
    return this.get(actor, { firm_id: firmId, id });
  }

  async get(actor: UserActor, ref: FirmJobRef): Promise<FirmJob> {
    await this.firms.assertOn();
    const job = await firmJobAccess(this.db, actor.userId, ref, 'job.read');
    const [head] = await rowsOf<{ updated_at: string | Date; started_by: string | null }>(
      this.db,
      sql`SELECT p.updated_at, u.name AS started_by FROM projects p
            LEFT JOIN users u ON u.id = p.created_by_user_id AND u.deleted_at IS NULL
           WHERE p.id = ${job.id}`,
    );
    const plans = await rowsOf<{
      id: string;
      title: string;
      version: number;
      updated_at: string | Date;
    }>(
      this.db,
      sql`SELECT id, title, current_version AS version, updated_at FROM home_plans
           WHERE firm_job_id = ${job.id} AND firm_id = ${job.firm_id} AND deleted_at IS NULL
           ORDER BY created_at, id`,
    );
    return {
      ...this.summary({ ...job, updated_at: head!.updated_at }),
      started_by: firstName(head!.started_by) ?? 'Former member',
      plans: plans.map((p) => ({
        id: p.id,
        title: p.title,
        version: Number(p.version),
        updated_at: iso(p.updated_at),
      })),
      ...(firmRoleCan(job.role, 'price.read') ? { quotes: await this.quotesOf(job.id) } : {}),
    };
  }

  private async quotesOf(jobId: string): Promise<NonNullable<FirmJob['quotes']>> {
    const rows = await rowsOf<{
      version: number;
      status: QuoteDocument['status'];
      quote_number: string | null;
      total_paise: string;
      final_on: string | null;
      recorded_by: string | null;
      recorded_at: string | Date | null;
      approved_on: string | null;
      proof_kind: FirmProofKind | null;
      proof_note: string | null;
      approved_paise: string | null;
      link_name: string | null;
      link_at: string | Date | null;
      room: string | null;
    }>(
      this.db,
      sql`SELECT e.version, e.status::text AS status, e.quote_number, e.total_paise,
                 (e.sent_at AT TIME ZONE 'Asia/Kolkata')::date::text AS final_on,
                 u.name AS recorded_by, a.recorded_at, a.approved_on::text AS approved_on,
                 a.proof_kind, a.proof_note, a.total_paise AS approved_paise,
                 y.name AS link_name, y.created_at AS link_at, x.content->>'title' AS room
            FROM project_estimates e
            LEFT JOIN firm_job_approvals a ON a.project_id = e.project_id AND a.version = e.version
            LEFT JOIN users u ON u.id = a.recorded_by_user_id AND u.deleted_at IS NULL
            LEFT JOIN firm_proposal_answers y ON y.project_id = e.project_id
                  AND y.version = e.version AND y.kind = 'approved'
            LEFT JOIN firm_proposals x ON x.project_id = e.project_id AND x.version = e.version
           WHERE e.project_id = ${jobId} ORDER BY e.version DESC`,
    );
    return rows.map((r) => ({
      version: Number(r.version),
      state: QUOTE_STATE[r.status],
      quote_number: r.quote_number,
      total: money(r.total_paise),
      made_final_on: r.final_on,
      approval: r.recorded_at
        ? ({
            label: RECORDED_BY_FIRM,
            version: Number(r.version),
            recorded_by: firstName(r.recorded_by) ?? 'Former member',
            recorded_at: iso(r.recorded_at),
            approved_on: r.approved_on!,
            proof_kind: r.proof_kind!,
            proof_note: r.proof_note!,
            total: money(r.approved_paise!),
          } satisfies FirmApproval)
        : null,
      ...(r.room ? { room: r.room } : {}),
      ...(r.link_at ? { agreed_on_link: { name: r.link_name!, at: iso(r.link_at) } } : {}),
    }));
  }

  async rename(actor: UserActor, ref: FirmJobRef, body: FirmJobPatch): Promise<FirmJob> {
    await this.firms.assertOn();
    screen(body.title);
    await this.db.transaction(async (tx) => {
      const job = await firmJobAccess(tx, actor.userId, ref, 'job.write', true);
      assertJobOpen(job);
      await tx.execute(sql`
        UPDATE projects SET title = ${body.title}, updated_at = now() WHERE id = ${job.id}`);
      await this.records.history(tx, job.id, 'project_updated', actor.userId, {
        change: 'title',
      });
      await this.write(tx, actor, job.id, 'firm_job.rename');
    });
    return this.get(actor, ref);
  }

  /** Done needs a recorded agreement. Either way the job becomes read only. */
  async close(actor: UserActor, ref: FirmJobRef, body: FirmJobClose): Promise<FirmJob> {
    await this.firms.assertOn();
    await this.db.transaction(async (tx) => {
      const job = await firmJobAccess(tx, actor.userId, ref, 'job.write', true);
      assertJobOpen(job);
      const done = body.outcome === 'done';
      if (done && job.status !== 'active')
        throw new ApiError('PROJECT_STATE', { reason: 'not_approved' });
      await this.records.history(tx, job.id, 'project_updated', actor.userId, {
        change: done ? 'done' : 'dropped',
      });
      await tx.execute(
        done
          ? sql`UPDATE projects SET status = 'closed', closed_at = now(), updated_at = now()
                 WHERE id = ${job.id}`
          : sql`UPDATE projects SET status = 'cancelled', cancelled_at = now(),
                       cancel_code = 'by_professional', updated_at = now() WHERE id = ${job.id}`,
      );
      await this.write(tx, actor, job.id, 'firm_job.close', { outcome: body.outcome });
    });
    return this.get(actor, ref);
  }

  async addPlan(
    actor: UserActor,
    ref: FirmJobRef,
    body: FirmJobPlanCreate,
  ): Promise<FirmJobPlanMade> {
    await this.firms.assertOn();
    await this.plans.assertOn();
    const plan_id = await this.db.transaction(async (tx) => {
      const job = await firmJobAccess(tx, actor.userId, ref, 'plan.write', true);
      assertJobOpen(job);
      const [count] = await rowsOf<{ n: number }>(
        tx,
        sql`SELECT count(*)::int AS n FROM home_plans
             WHERE firm_job_id = ${job.id} AND deleted_at IS NULL`,
      );
      if (Number(count!.n) >= PLANS_MAX)
        throw new ApiError('DESIGN_LIMIT_REACHED', { limit: PLANS_MAX });
      const id = await this.plans.createForFirmJob(tx, actor, job, body);
      await this.records.touch(tx, job.id);
      await this.write(tx, actor, job.id, 'firm_job.plan_add', { plan_id: id });
      return id;
    });
    return { plan_id };
  }

  /**
   * Writes down that the client agreed, for the newest final version only. It is the firm's own
   * record: no approval, milestone, card or notice of the marketplace is written.
   */
  async recordApproval(
    actor: UserActor,
    ref: FirmJobRef,
    version: number,
    body: FirmApprovalCreate,
  ): Promise<FirmJob> {
    await this.firms.assertOn();
    screen(body.proof_note);
    await this.db.transaction(async (tx) => {
      const job = await firmJobAccess(tx, actor.userId, ref, 'approval.record', true);
      assertJobOpen(job);
      const [e] = await rowsOf<{
        status: string;
        total_paise: string;
        final_on: string | null;
        valid_until: string | null;
      }>(
        tx,
        sql`SELECT status::text AS status, total_paise, valid_until::text AS valid_until,
                   (sent_at AT TIME ZONE 'Asia/Kolkata')::date::text AS final_on
              FROM project_estimates WHERE project_id = ${job.id} AND version = ${version}`,
      );
      if (!e) throw new ApiError('NOT_FOUND');
      if (e.status !== 'sent') throw new ApiError('PROJECT_STATE', { reason: 'not_final' });
      if (Number(e.total_paise) !== body.total_paise)
        throw new ApiError('PROJECT_STATE', { reason: 'total_changed' });
      if (body.approved_on < e.final_on! || body.approved_on > todayIst())
        throw invalid('$.approved_on', 'out_of_range');
      if (e.valid_until !== null && body.approved_on > e.valid_until)
        throw new ApiError('PROJECT_STATE', { reason: 'expired' });
      let agreed = Number(e.total_paise);
      if (body.fee_option_id === undefined) await assertFeeOptionChosen(tx, job.id, version);
      else {
        const fee = await recordAcceptedFee(tx, job.id, version, body.fee_option_id, actor.userId);
        agreed += fee.total_paise;
      }
      await tx.execute(sql`
        UPDATE project_estimates SET status = 'superseded'
         WHERE project_id = ${job.id} AND status = 'accepted' AND ${sameRoom(job.id, version)}`);
      await tx.execute(sql`
        UPDATE project_estimates
           SET status = 'accepted', decided_at = now(), decided_by_user_id = ${actor.userId}
         WHERE project_id = ${job.id} AND version = ${version}`);
      await tx.execute(sql`
        UPDATE projects SET status = 'active', accepted_estimate_version = ${version},
               accepted_at = now(), updated_at = now() WHERE id = ${job.id}`);
      await tx.execute(sql`
        INSERT INTO firm_job_approvals (project_id, version, firm_id, recorded_by_user_id,
                                        approved_on, proof_kind, proof_note, total_paise)
        VALUES (${job.id}, ${version}, ${job.firm_id}, ${actor.userId}, ${body.approved_on}::date,
                ${body.proof_kind}, ${body.proof_note}, ${agreed})`);
      await this.write(tx, actor, job.id, 'firm_job.approval_record', {
        version,
        proof_kind: body.proof_kind,
      });
    });
    return this.get(actor, ref);
  }
}
