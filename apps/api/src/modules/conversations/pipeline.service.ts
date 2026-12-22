import { Inject, Injectable } from '@nestjs/common';
import {
  METRIC_MIN_SAMPLE,
  PIPELINE_STAGES,
  PRO_METRICS_NOTE,
  type ConsultationWindow,
  type LeadNotePut,
  type Pipeline,
  type PipelineLead,
  type PipelineStage,
  type ProMetrics,
  type RoomType,
} from '@tatva/contracts';
import { DECLINE_REASON_LABEL, type DeclineReasonCode } from '@tatva/core';
import {
  blockedBetweenSql,
  replyFigures,
  requestFigures,
  waitingSinceSql,
  type DbHandle,
} from '@tatva/db';
import { sql } from 'drizzle-orm';
import type { UserActor } from '../../common/access/current-user.decorator';
import { runnerOf } from '../../common/database/transaction';
import { ApiError } from '../../common/errors/api-error';
import { DB } from '../../infra/infra.module';
import { FeatureFlagsService } from '../settings/feature-flags.service';
import { compareLeads, leadStage, ratePercent, replyDue, type LeadFacts } from './pipeline-rules';

const iso = (v: string | Date) => new Date(v).toISOString().replace(/\.\d{3}Z$/, '.000Z');
const date = (v: string | Date | null) => (v ? new Date(v) : null);

const CANCEL_LABEL: Record<string, string> = {
  by_homeowner: 'The client cancelled the job',
  by_professional: 'You cancelled the job',
  account_closed: 'The account was closed',
};

interface LeadRow {
  id: string;
  status: 'new' | 'active' | 'declined' | 'closed';
  first_reply_at: string | Date | null;
  created_at: string | Date;
  last_message_at: string | Date | null;
  ho_name: string | null;
  manual_stage: PipelineStage | null;
  changed_at: string | Date | null;
  waiting_since: string | Date | null;
  declined_at: string | Date | null;
  declined_reason_code: DeclineReasonCode | null;
  estimate_sent_at: string | Date | null;
  job_id: string | null;
  cancelled_at: string | Date | null;
  cancel_code: string | null;
  room_type: RoomType | null;
  budget_band: string | null;
  mode: string | null;
  windows: number | null;
  accepted_window: ConsultationWindow | null;
  note: string | null;
}

const firstNameOf = (n: string | null) => {
  const f = n?.trim().split(/\s+/)[0];
  return f ? f.slice(0, 40) : null;
};

/**
 * HZ-10: the professional's leads pipeline and response metrics. Only the owning professional reads
 * or writes (the professional is found from the session, never from the request). A lead's stage is
 * the one the facts say unless the professional moved it by hand, except that an accepted job is
 * always Won. Notes are private. 404 while `mvx_pro_pipeline` is off. Metrics are computed from the
 * conversations on read; the median is the same query, window and minimum sample the `first-reply`
 * worker stores for the directory card (`replyFigures` in `@tatva/db`). A lead between a blocked
 * pair is not listed; the counts in the metrics still include it, so blocking cannot improve them.
 */
@Injectable()
export class PipelineService {
  constructor(
    @Inject(DB) private readonly handle: DbHandle,
    private readonly flags: FeatureFlagsService,
  ) {}

  private async pro(actor: UserActor): Promise<string> {
    if (!(await this.flags.isOn('mvx_pro_pipeline'))) throw new ApiError('NOT_FOUND');
    const [row] = (await this.handle.db.execute(
      sql`SELECT id FROM professionals WHERE user_id = ${actor.userId} AND deleted_at IS NULL`,
    )) as unknown as { id: string }[];
    if (!row) throw new ApiError('NOT_FOUND');
    return row.id;
  }

  private async rows(proId: string, conversationId?: string): Promise<LeadRow[]> {
    return (await this.handle.db.execute(sql`
      SELECT c.id, c.status::text AS status, c.first_reply_at, c.created_at, c.last_message_at,
             ho.name AS ho_name, lp.stage AS manual_stage, lp.changed_at,
             ${sql.raw(waitingSinceSql('c', 'pr'))} AS waiting_since,
             c.declined_at, c.declined_reason_code,
             (SELECT max(e.sent_at) FROM projects p JOIN project_estimates e ON e.project_id = p.id
               WHERE p.conversation_id = c.id) AS estimate_sent_at,
             (SELECT p.id FROM projects p WHERE p.conversation_id = c.id
                 AND p.status IN ('active', 'handover', 'closed')
               ORDER BY p.accepted_at DESC NULLS LAST LIMIT 1) AS job_id,
             cx.cancelled_at, cx.cancel_code,
             cr.room_type, cr.budget_band, cr.mode, jsonb_array_length(cr.windows) AS windows,
             CASE WHEN cr.status = 'accepted'
                   AND (cr.accepted_window->>'date')::date >= (now() AT TIME ZONE 'Asia/Kolkata')::date
                  THEN cr.accepted_window END AS accepted_window,
             ln.body AS note
        FROM conversations c
        JOIN professionals pr ON pr.id = c.professional_id
        JOIN users ho ON ho.id = c.homeowner_user_id AND ho.deleted_at IS NULL
        LEFT JOIN lead_pipeline lp ON lp.conversation_id = c.id
        LEFT JOIN LATERAL (SELECT p.cancelled_at, p.cancel_code FROM projects p
                            WHERE p.conversation_id = c.id AND p.status = 'cancelled'
                              AND NOT EXISTS (SELECT 1 FROM projects q WHERE q.conversation_id = c.id
                                               AND q.status <> 'cancelled')
                            ORDER BY p.cancelled_at DESC LIMIT 1) cx ON true
        LEFT JOIN LATERAL (SELECT room_type, budget_band, mode, windows, status, accepted_window
                             FROM consultation_requests
                            WHERE conversation_id = c.id ORDER BY created_at DESC LIMIT 1) cr ON true
        LEFT JOIN lead_notes ln ON ln.conversation_id = c.id AND ln.professional_id = c.professional_id
       WHERE c.professional_id = ${proId}
         AND NOT ${sql.raw(blockedBetweenSql('c.homeowner_user_id', 'pr.user_id'))}
         ${conversationId ? sql`AND c.id = ${conversationId}` : sql``}
       ORDER BY c.created_at DESC
       LIMIT 500`)) as unknown as LeadRow[];
  }

  private lead(r: LeadRow, now: Date): PipelineLead {
    const facts: LeadFacts = {
      status: r.status,
      firstReplyAt: date(r.first_reply_at),
      estimateSentAt: date(r.estimate_sent_at),
      jobAccepted: r.job_id !== null,
      declinedAt: date(r.declined_at),
      jobCancelledAt: date(r.cancelled_at),
    };
    const hand =
      r.manual_stage && r.changed_at ? { stage: r.manual_stage, at: new Date(r.changed_at) } : null;
    const { stage, manual } = leadStage(facts, hand);
    const lostReason =
      stage !== 'lost' || manual
        ? null
        : r.status === 'declined' && r.declined_reason_code
          ? DECLINE_REASON_LABEL[r.declined_reason_code]
          : r.cancel_code
            ? (CANCEL_LABEL[r.cancel_code] ?? null)
            : null;
    return {
      conversation_id: r.id,
      stage,
      manual,
      stage_changed_at: r.changed_at ? iso(r.changed_at) : null,
      homeowner_first_name: firstNameOf(r.ho_name),
      created_at: iso(r.created_at),
      last_message_at: r.last_message_at ? iso(r.last_message_at) : null,
      reply_due: replyDue(date(r.waiting_since), now),
      request: r.room_type
        ? ({
            room_type: r.room_type,
            budget_band: r.budget_band,
            mode: r.mode,
            windows: r.windows ?? 0,
          } as PipelineLead['request'])
        : null,
      note: r.note,
      waiting_since: r.waiting_since ? iso(r.waiting_since) : null,
      lost_reason: lostReason,
      project_id: r.job_id,
      consultation: r.accepted_window,
    };
  }

  private async reviewRequestsDue(proId: string): Promise<number> {
    if (!(await this.flags.isOn('mvx_reviews'))) return 0;
    const [r] = (await this.handle.db.execute(sql`
      SELECT count(*)::int AS n FROM projects p
       WHERE p.professional_id = ${proId} AND p.status IN ('handover', 'closed')
         AND NOT EXISTS (SELECT 1 FROM professional_reviews v WHERE v.project_id = p.id)
         AND NOT EXISTS (SELECT 1 FROM review_requests q
                          WHERE q.project_id = p.id AND q.expires_at > now())`)) as unknown as {
      n: number;
    }[];
    return r?.n ?? 0;
  }

  async pipeline(actor: UserActor): Promise<Pipeline> {
    const proId = await this.pro(actor);
    const now = new Date();
    const leads = (await this.rows(proId)).map((r) => this.lead(r, now));
    const order = (l: PipelineLead) => ({
      waitingSince: date(l.waiting_since),
      lastAt: new Date(l.last_message_at ?? l.created_at),
    });
    leads.sort((a, b) => compareLeads(order(a), order(b)));
    const counts = Object.fromEntries(PIPELINE_STAGES.map((s) => [s, 0])) as Record<
      PipelineStage,
      number
    >;
    for (const lead of leads) counts[lead.stage] += 1;
    return {
      counts,
      leads,
      reply_due: leads.filter((l) => l.reply_due).length,
      review_requests_due: await this.reviewRequestsDue(proId),
    };
  }

  async setStage(
    actor: UserActor,
    conversationId: string,
    stage: PipelineStage,
  ): Promise<PipelineLead> {
    const proId = await this.pro(actor);
    const [before] = await this.rows(proId, conversationId);
    if (!before) throw new ApiError('NOT_FOUND');
    const now = new Date();
    const current = this.lead(before, now);
    if (current.stage === 'won' && !current.manual && stage !== 'won')
      throw new ApiError('INVALID_STATE', { reason: 'job_accepted' });
    await this.handle.db.transaction(async (tx) => {
      await tx.execute(sql`
        INSERT INTO lead_pipeline (conversation_id, professional_id, stage, changed_at)
        VALUES (${conversationId}, ${proId}, ${stage}, now())
        ON CONFLICT (conversation_id) DO UPDATE SET stage = EXCLUDED.stage, changed_at = now()`);
      if (current.stage !== stage)
        await tx.execute(sql`
          INSERT INTO lead_stage_events (conversation_id, professional_id, from_stage, to_stage, actor)
          VALUES (${conversationId}, ${proId}, ${current.stage}, ${stage}, 'professional')`);
    });
    const [after] = await this.rows(proId, conversationId);
    return this.lead(after!, now);
  }

  async setNote(
    actor: UserActor,
    conversationId: string,
    body: LeadNotePut,
  ): Promise<PipelineLead> {
    const proId = await this.pro(actor);
    const [before] = await this.rows(proId, conversationId);
    if (!before) throw new ApiError('NOT_FOUND');
    if (body.body === null)
      await this.handle.db.execute(
        sql`DELETE FROM lead_notes WHERE conversation_id = ${conversationId} AND professional_id = ${proId}`,
      );
    else
      await this.handle.db.execute(sql`
        INSERT INTO lead_notes (conversation_id, professional_id, body, updated_at)
        VALUES (${conversationId}, ${proId}, ${body.body}, now())
        ON CONFLICT (conversation_id, professional_id) DO UPDATE SET body = EXCLUDED.body, updated_at = now()`);
    const [after] = await this.rows(proId, conversationId);
    return this.lead(after!, new Date());
  }

  async metrics(actor: UserActor): Promise<ProMetrics> {
    const proId = await this.pro(actor);
    const run = runnerOf(this.handle.db as unknown as Parameters<typeof runnerOf>[0]);
    const first = await replyFigures(run, proId, true);
    const req = await requestFigures(run, proId);
    return {
      median_first_reply_s: first.reply_sample >= METRIC_MIN_SAMPLE ? first.median_s : null,
      reply_sample: first.reply_sample,
      reply_window_days: 90,
      reply_rate_percent: ratePercent(req.answered, req.rate_sample, METRIC_MIN_SAMPLE),
      reply_rate_sample: req.rate_sample,
      rate_window_days: 30,
      requests_received_30d: req.received,
      jobs_won_90d: req.jobs_won,
      min_sample: METRIC_MIN_SAMPLE,
      note: PRO_METRICS_NOTE,
    };
  }
}
