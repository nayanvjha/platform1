import {
  LookRequestCreated,
  LookResults,
  type LookQuery,
  type LookRequestInput,
} from '@tatva/contracts';
import { api } from './api';

/** INT-03: professionals for a board or a photo. 404 while `mvx_look_search` is off. */
export const forLook = (body: LookQuery) =>
  api.request('/professionals/for-look', { method: 'POST', body, schema: LookResults });

/** INT-03 FR-8: what the member needs, for Tatva staff. The same key never makes a second request. */
export const sendLookRequest = (body: LookRequestInput, idempotencyKey: string) =>
  api.request('/discovery/look-requests', {
    method: 'POST',
    body,
    idempotencyKey,
    schema: LookRequestCreated,
  });
