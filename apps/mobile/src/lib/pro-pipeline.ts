import {
  CONSULTATION_MODE_LABELS,
  type ConsultationWindow,
  type LeadNotePut,
  Pipeline,
  PipelineLead,
  PIPELINE_STAGE_LABELS,
  PIPELINE_STAGES,
  ProMetrics,
  type PipelineStage,
} from '@tatva/contracts';
import { api } from './api';
import { featureOn, type Features } from './features';

/** HZ-10 SCR-66: the professional's leads in seven stages, a private note and their own numbers. */
export const pipelineOn = (f: Features) => featureOn(f, 'mvx_pro_pipeline');

export const fetchPipeline = () => api.request('/professionals/me/pipeline', { schema: Pipeline });
export const fetchMetrics = () => api.request('/professionals/me/metrics', { schema: ProMetrics });
export const moveLead = (id: string, stage: PipelineStage) =>
  api.request(`/professionals/me/conversations/${id}/stage`, {
    method: 'PATCH',
    body: { stage },
    schema: PipelineLead,
  });
export const saveNote = (id: string, body: string | null) =>
  api.request(`/professionals/me/conversations/${id}/note`, {
    method: 'PUT',
    body: { body } satisfies LeadNotePut,
    schema: PipelineLead,
  });

export const stageLabel = (s: PipelineStage) => PIPELINE_STAGE_LABELS[s];

/** "About 3 hours" or "About 2 days"; never a precise-looking figure from a small sample. */
export function replyWords(s: number | null): string {
  if (s === null) return 'Not enough requests yet';
  const h = Math.max(1, Math.round(s / 3600));
  if (h < 24) return `About ${h} ${h === 1 ? 'hour' : 'hours'}`;
  const d = Math.round(h / 24);
  return `About ${d} ${d === 1 ? 'day' : 'days'}`;
}

export const requestLine = (l: PipelineLead): string | null =>
  l.request
    ? `${l.request.room_type.replace(/_/g, ' ')}, ${CONSULTATION_MODE_LABELS[l.request.mode].toLowerCase()}`
    : null;

/** Each response number with its window and sample size (AC-8). */
export function metricLines(m: ProMetrics): string[] {
  const few = `Not enough requests yet (needs ${m.min_sample})`;
  return [
    m.median_first_reply_s === null
      ? `Typical first reply, last ${m.reply_window_days} days: ${few}, ${m.reply_sample} so far`
      : `Typical first reply, last ${m.reply_window_days} days: ${replyWords(m.median_first_reply_s)}, from ${m.reply_sample} replies`,
    m.reply_rate_percent === null
      ? `Replied within 48 hours, last ${m.rate_window_days} days: ${few}, ${m.reply_rate_sample} so far`
      : `Replied within 48 hours, last ${m.rate_window_days} days: ${m.reply_rate_percent}% of ${m.reply_rate_sample} requests`,
    `Requests in the last ${m.rate_window_days} days: ${m.requests_received_30d}`,
    `Jobs won in the last ${m.reply_window_days} days: ${m.jobs_won_90d}`,
  ];
}

/** "New 2, Contacted 1": the stages that have leads. */
export const stageSummary = (p: Pipeline): string =>
  PIPELINE_STAGES.filter((s) => p.counts[s] > 0)
    .map((s) => `${PIPELINE_STAGE_LABELS[s]} ${p.counts[s]}`)
    .join(', ');

const PART: Record<ConsultationWindow['part'], string> = {
  morning: 'morning',
  afternoon: 'afternoon',
  evening: 'evening',
};

export const consultationWords = (w: ConsultationWindow): string =>
  `${new Date(`${w.date}T00:00:00Z`).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  })}, ${PART[w.part]}`;
