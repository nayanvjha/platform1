import { Inject, Injectable } from '@nestjs/common';
import {
  METRIC_MIN_SAMPLE,
  PIPELINE_STAGES,
  PRO_METRICS_NOTE,
  type LeadNotePut,
  type Pipeline,
  type PipelineLead,
  type PipelineStage,
  type ProMetrics,
  type RoomType,
} from '@tatva/contracts';
import { blockedBetweenSql, type DbHandle } from '@tatva/db';
import { sql } from 'drizzle-orm';
import type { UserActor } from '../../common/access/current-user.decorator';
import { ApiError } from '../../common/errors/api-error';
import { DB } from '../../infra/infra.module';
import { FeatureFlagsService } from '../settings/feature-flags.service';
import { compareLeads, derivedStage, ratePercent, replyDue } from './pipeline-rules';

const iso = (v: string | Date) => new Date(v).toISOString().replace(/\.\d{3}Z$/, '.000Z');

interface LeadRow {
  id: string;
  status: 'new' | 'active' | 'declined' | 'closed';
  first_reply_at: string | Date | null;
  created_at: string | Date;
  last_message_at: string | Date | null;
  ho_name: string | null;
  manual_stage: PipelineStage | null;
  changed_at: string | Date | null;
  estimate_sent: boolean;
  job_accepted: boolean;
  job_cancelled: boolean;
  room_type: RoomType | null;
  budget_band: string | null;
  mode: string | null;
  windows: number | null;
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
 * conversations on read, so there is no second copy to drift: the median uses the same rule as the
 * directory card (`first-reply` worker), with the same minimum sample.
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
             EXISTS (SELECT 1 FROM projects p JOIN project_estimates e ON e.project_id = p.id
                      WHERE p.conversation_id = c.id AND e.sent_at IS NOT NULL) AS estimate_sent,
             EXISTS (SELECT 1 FROM projects p WHERE p.conversation_id = c.id
                      AND p.status IN ('active', 'handover', 'closed')) AS job_accepted,
             (EXISTS (SELECT 1 FROM projects p WHERE p.conversation_id = c.id AND p.status = 'cancelled')
               AND NOT EXISTS (SELECT 1 FROM projects p WHERE p.conversation_id = c.id
                                AND p.status <> 'cancelled')) AS job_cancelled,
             cr.room_type, cr.budget_band, cr.mode, jsonb_array_length(cr.windows) AS windows,
             ln.body AS note
        FROM conversations c
        JOIN professionals pr ON pr.id = c.professional_id
        JOIN users ho ON ho.id = c.homeowner_user_id AND ho.deleted_at IS NULL
        LEFT JOIN lead_pipeline lp ON lp.conversation_id = c.id
        LEFT JOIN LATERAL (SELECT room_type, budget_band, mode, windows FROM consultation_requests
                            WHERE conversation_id = c.id ORDER BY created_at DESC LIMIT 1) cr ON true
        LEFT JOIN lead_notes ln ON ln.conversation_id = c.id AND ln.professional_id = c.professional_id
       WHERE c.professional_id = ${proId}
         AND NOT ${sql.raw(blockedBetweenSql('c.homeowner_user_id', 'pr.user_id'))}
         ${conversationId ? sql`AND c.id = ${conversationId}` : sql``}
       ORDER BY c.created_at DESC
       LIMIT 500`)) as unknown as LeadRow[];
  }

  private lead(r: LeadRow, now: Date): PipelineLead & { replied: boolean } {
    const facts = {
      status: r.status,
      firstReplyAt: r.first_reply_at ? new Date(r.first_reply_at) : null,
      estimateSent: r.estimate_sent,
      jobAccepted: r.job_accepted,
      jobCancelled: r.job_cancelled,
    };
    const derived = derivedStage(facts);
    // An accepted job is a fact the professional cannot move away from; every other stage can be moved by hand.
    const stage = derived === 'won' ? 'won' : (r.manual_stage ?? derived);
    return {
      conversation_id: r.id,
      stage,
      manual: derived !== 'won' && r.manual_stage !== null,
      stage_changed_at: r.changed_at ? iso(r.changed_at) : null,
      homeowner_first_name: firstNameOf(r.ho_name),
      created_at: iso(r.created_at),
      last_message_at: r.last_message_at ? iso(r.last_message_at) : null,
      reply_due: replyDue(facts, new Date(r.created_at), now),
      request: r.room_type
        ? ({
            room_type: r.room_type,
            budget_band: r.budget_band,
            mode: r.mode,
            windows: r.windows ?? 0,
          } as PipelineLead['request'])
        : null,
      note: r.note,
      replied: facts.firstReplyAt !== null,
    };
  }

  async pipeline(actor: UserActor): Promise<Pipeline> {
    const proId = await this.pro(actor);
    const now = new Date();
    const rows = await this.rows(proId);
    const leads = rows.map((r) => ({ lead: this.lead(r, now), since: new Date(r.created_at) }));
    leads.sort((a, b) =>
      compareLeads(
        { replied: a.lead.replied, waitingSince: a.since },
        { replied: b.lead.replied, waitingSince: b.since },
      ),
    );
    const counts = Object.fromEntries(PIPELINE_STAGES.map((s) => [s, 0])) as Record<
      PipelineStage,
      number
    >;
    for (const { lead } of leads) counts[lead.stage] += 1;
    return {
      counts,
      leads: leads.map(({ lead: { replied: _replied, ...rest } }) => rest),
      reply_due: leads.filter(({ lead }) => lead.reply_due).length,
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
    const { replied: _r, ...out } = this.lead(after!, now);
    return out;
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
    const { replied: _r, ...out } = this.lead(after!, new Date());
    return out;
  }

  async metrics(actor: UserActor): Promise<ProMetrics> {
    const proId = await this.pro(actor);
    const [m] = (await this.handle.db.execute(sql`
      SELECT
        (SELECT count(*)::int FROM conversations c
          WHERE c.professional_id = ${proId} AND c.first_reply_at IS NOT NULL
            AND coalesce(c.reopened_at, c.created_at) > now() - interval '90 days') AS reply_sample,
        (SELECT round(percentile_cont(0.5) WITHIN GROUP (ORDER BY
            extract(epoch FROM c.first_reply_at - coalesce(c.reopened_at, c.created_at))))::int
           FROM conversations c
          WHERE c.professional_id = ${proId} AND c.first_reply_at IS NOT NULL
            AND coalesce(c.reopened_at, c.created_at) > now() - interval '90 days') AS median_s,
        (SELECT count(*)::int FROM conversations c
          WHERE c.professional_id = ${proId} AND c.created_at > now() - interval '30 days') AS received,
        (SELECT count(*)::int FROM conversations c
          WHERE c.professional_id = ${proId} AND c.created_at > now() - interval '30 days'
            AND c.first_reply_at IS NOT NULL
            AND c.first_reply_at - c.created_at <= interval '48 hours') AS answered,
        (SELECT count(*)::int FROM projects p
          WHERE p.professional_id = ${proId} AND p.accepted_at > now() - interval '90 days') AS won`)) as unknown as {
      reply_sample: number;
      median_s: number | null;
      received: number;
      answered: number;
      won: number;
    }[];
    return {
      median_first_reply_s:
        m!.reply_sample >= METRIC_MIN_SAMPLE && m!.median_s !== null
          ? Math.max(0, m!.median_s)
          : null,
      reply_sample: m!.reply_sample,
      reply_window_days: 90,
      reply_rate_percent: ratePercent(m!.answered, m!.received, METRIC_MIN_SAMPLE),
      rate_window_days: 30,
      requests_received_30d: m!.received,
      jobs_won_90d: m!.won,
      min_sample: METRIC_MIN_SAMPLE,
      note: PRO_METRICS_NOTE,
    };
  }
}
