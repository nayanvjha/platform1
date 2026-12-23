import { CanvasCutoutCheck, CanvasCutoutStarted, CanvasCutoutState } from '@tatva/contracts';
import { api } from '../api';

/** MB-03 (`mvx_moodboard_cutout`): cut a picture out of its background, on the server. */
const enc = encodeURIComponent;
const S = 'B-04' as const;

export const cutoutApi = {
  check: (docId: string, elementId: string) =>
    api.request(`/canvas/documents/${enc(docId)}/cutout?element_id=${enc(elementId)}`, {
      schema: CanvasCutoutCheck,
      screenId: S,
    }),
  start: (docId: string, elementId: string) =>
    api.request(`/canvas/documents/${enc(docId)}/cutout`, {
      method: 'POST',
      body: { element_id: elementId },
      schema: CanvasCutoutStarted,
      screenId: S,
    }),
  read: (jobId: string) =>
    api.request(`/canvas/cutouts/${enc(jobId)}`, { schema: CanvasCutoutState, screenId: S }),
  cancel: (jobId: string) =>
    api.request(`/canvas/cutouts/${enc(jobId)}/cancel`, {
      method: 'POST',
      schema: CanvasCutoutState,
      screenId: S,
    }),
};
