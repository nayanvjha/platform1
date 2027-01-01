import {
  CONSULTATION_MODE_LABELS,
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
import { t } from './t';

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

export const requestLine = (l: PipelineLead): string | null =>
  l.request
    ? `${l.request.room_type.replace(/_/g, ' ')}, ${CONSULTATION_MODE_LABELS[l.request.mode].toLowerCase()}`
    : null;

/** "New 2, Contacted 1": the stages that have leads. */
export const stageSummary = (p: Pick<Pipeline, 'counts'>): string =>
  PIPELINE_STAGES.filter((s) => p.counts[s] > 0)
    .map((s) => `${t(`home.pro.stage.${s}`)} ${p.counts[s]}`)
    .join(', ');

// The words the web `/pro` page shares.
export {
  consultationTimeWords as consultationWords,
  proMetricLines as metricLines,
  proReplyWords as replyWords,
} from '@tatva/contracts';
