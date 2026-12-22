import {
  CanvasOpResult,
  MoodboardAssistLatest,
  MoodboardAssistPreview,
  MoodboardAssistStarted,
  MoodboardAssistState,
  type MoodboardAssistBody,
} from '@tatva/contracts';
import { api } from '../api';

/** MB-08 (`mvx_moodboard_assist`): the phone's side of "Suggest with Tatva AI" on a moodboard. */
const at = (docId: string) => `/canvas/documents/${encodeURIComponent(docId)}/assist`;
const S = 'B-04' as const;

export const assistApi = {
  latest: (docId: string) => api.request(at(docId), { schema: MoodboardAssistLatest, screenId: S }),
  start: (docId: string, body: MoodboardAssistBody, key: string) =>
    api.request(at(docId), {
      method: 'POST',
      idempotencyKey: key,
      body,
      schema: MoodboardAssistStarted,
      screenId: S,
    }),
  state: (docId: string, runId: string) =>
    api.request(`${at(docId)}/${runId}`, { schema: MoodboardAssistState, screenId: S }),
  preview: (docId: string, runId: string, direction: number) =>
    api.request(`${at(docId)}/${runId}/preview/${direction}`, {
      schema: MoodboardAssistPreview,
      screenId: S,
    }),
  apply: (docId: string, runId: string, direction: number, version: number, key: string) =>
    api.request(`${at(docId)}/${runId}/apply`, {
      method: 'POST',
      idempotencyKey: key,
      body: { direction, base_version: version },
      schema: CanvasOpResult,
      screenId: S,
    }),
};

/** How long between looks at a run that is still working. */
export const LOOK_MS = 2000;
