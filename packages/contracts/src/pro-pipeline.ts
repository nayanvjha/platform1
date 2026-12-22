import { ProBudgetBand } from './professionals';
import { RoomType } from './portfolio';
import { ConsultationMode, ConsultationWindow } from './consultation';
import { z } from './zod';

const id = z.uuid();
const isoInstant = z.iso.datetime({ offset: false });

/**
 * HZ-10: the professional's leads pipeline and their own response metrics. Behind
 * `mvx_pro_pipeline` (404 while off). Visible only to the owning professional; notes are private;
 * metrics are counts and medians with their window and sample size, never a rank or a score.
 */
export const PIPELINE_STAGES = [
  'new',
  'contacted',
  'site_visit',
  'quote_sent',
  'negotiating',
  'won',
  'lost',
] as const;
export const PipelineStage = z.enum(PIPELINE_STAGES);
export type PipelineStage = z.infer<typeof PipelineStage>;

export const PIPELINE_STAGE_LABELS: Record<PipelineStage, string> = {
  new: 'New',
  contacted: 'Contacted',
  site_visit: 'Site visit',
  quote_sent: 'Quote sent',
  negotiating: 'Negotiating',
  won: 'Won',
  lost: 'Lost',
};

/** A reply is due when a lead has waited this long with no reply from the professional. */
export const REPLY_DUE_AFTER_HOURS = 24;
/** A median or a rate is shown only from this many requests (below it: "Not enough requests yet"). */
export const METRIC_MIN_SAMPLE = 10;
export const LEAD_NOTE_MAX = 500;

export const PipelineLead = z
  .object({
    conversation_id: id,
    stage: PipelineStage,
    /** True when the professional moved it by hand ("Marked by you"); false when facts decided it. */
    manual: z.boolean(),
    stage_changed_at: isoInstant.nullable(),
    homeowner_first_name: z.string().nullable(),
    created_at: isoInstant,
    last_message_at: isoInstant.nullable(),
    /** No reply from the professional yet and the lead has waited past the due time. */
    reply_due: z.boolean(),
    request: z
      .object({
        room_type: RoomType,
        budget_band: ProBudgetBand,
        mode: ConsultationMode,
        windows: z.number().int().min(0).max(3),
      })
      .strict()
      .nullable(),
    note: z.string().max(LEAD_NOTE_MAX).nullable(),
    /** Since when the client has been waiting for the professional; null when they are not. */
    waiting_since: isoInstant.nullable(),
    /** Why the lead is Lost when a decline or a cancelled job says so; null otherwise. */
    lost_reason: z.string().max(120).nullable(),
    /** The accepted job of this lead. */
    project_id: id.nullable(),
    /** The accepted consultation time, when it is today or later. */
    consultation: ConsultationWindow.nullable(),
  })
  .strict();
export type PipelineLead = z.infer<typeof PipelineLead>;

export const Pipeline = z
  .object({
    /** Counts per stage, every stage present. */
    counts: z.record(PipelineStage, z.number().int().min(0)),
    /** Oldest waiting first. */
    leads: z.array(PipelineLead),
    reply_due: z.number().int().min(0),
    /** Handed over or closed jobs with no review and no review link still in date. */
    review_requests_due: z.number().int().min(0),
  })
  .strict();
export type Pipeline = z.infer<typeof Pipeline>;

export const PipelineStagePatch = z.object({ stage: PipelineStage }).strict();
export type PipelineStagePatch = z.infer<typeof PipelineStagePatch>;

/** `null` clears the note. */
export const LeadNotePut = z
  .object({ body: z.string().trim().min(1).max(LEAD_NOTE_MAX).nullable() })
  .strict();
export type LeadNotePut = z.infer<typeof LeadNotePut>;

export const ProMetrics = z
  .object({
    /** Median first reply over the last 90 days; null below the sample minimum. */
    median_first_reply_s: z.number().int().min(0).nullable(),
    reply_sample: z.number().int().min(0),
    reply_window_days: z.literal(90),
    /**
     * Requests answered within 48 hours, over the requests of the last 30 days that are answered or
     * already older than 48 hours (`reply_rate_sample`); null below the minimum.
     */
    reply_rate_percent: z.number().int().min(0).max(100).nullable(),
    reply_rate_sample: z.number().int().min(0),
    rate_window_days: z.literal(30),
    requests_received_30d: z.number().int().min(0),
    jobs_won_90d: z.number().int().min(0),
    min_sample: z.literal(METRIC_MIN_SAMPLE),
    note: z.string(),
  })
  .strict();
export type ProMetrics = z.infer<typeof ProMetrics>;
export const PRO_METRICS_NOTE =
  'These numbers help clients choose. You can change them by replying sooner.';

/** The words the phone and the web `/pro` page share. */

/** "About 3 hours" or "About 2 days"; never a precise-looking figure. */
export function proReplyWords(s: number | null): string {
  if (s === null) return 'Not enough requests yet';
  const h = Math.max(1, Math.round(s / 3600));
  if (h < 24) return `About ${h} ${h === 1 ? 'hour' : 'hours'}`;
  const d = Math.round(h / 24);
  return `About ${d} ${d === 1 ? 'day' : 'days'}`;
}

/** Each response number with its window and sample size (AC-8). */
export function proMetricLines(m: ProMetrics): string[] {
  const few = `Not enough requests yet (needs ${m.min_sample})`;
  return [
    m.median_first_reply_s === null
      ? `Typical first reply, last ${m.reply_window_days} days: ${few}, ${m.reply_sample} so far`
      : `Typical first reply, last ${m.reply_window_days} days: ${proReplyWords(m.median_first_reply_s)}, from ${m.reply_sample} replies`,
    m.reply_rate_percent === null
      ? `Replied within 48 hours, last ${m.rate_window_days} days: ${few}, ${m.reply_rate_sample} so far`
      : `Replied within 48 hours, last ${m.rate_window_days} days: ${m.reply_rate_percent}% of ${m.reply_rate_sample} requests`,
    `Requests in the last ${m.rate_window_days} days: ${m.requests_received_30d}`,
    `Jobs won in the last ${m.reply_window_days} days: ${m.jobs_won_90d}`,
  ];
}

/** An accepted consultation time, as "30 Dec, evening". */
export const consultationTimeWords = (w: ConsultationWindow): string =>
  `${new Date(`${w.date}T00:00:00Z`).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  })}, ${w.part}`;

/**
 * The next-step reminder of a lead's detail (prompt section 6), from what the response already
 * says: nothing is stored and nothing is sent. Null once the lead is Lost.
 */
export function proNextStep(
  lead: Pick<PipelineLead, 'stage' | 'waiting_since' | 'consultation'>,
): string | null {
  if (lead.stage === 'lost') return null;
  if (lead.waiting_since || lead.stage === 'new') return 'Next: reply to the client';
  if (lead.stage === 'contacted')
    return lead.consultation
      ? `Next: meet the client, ${consultationTimeWords(lead.consultation)}`
      : 'Next: agree a consultation time';
  if (lead.stage === 'site_visit') return 'Next: send a quote';
  if (lead.stage === 'quote_sent') return 'Next: follow up on your quote';
  if (lead.stage === 'negotiating') return 'Next: agree the quote';
  return 'Next: keep the job up to date';
}
