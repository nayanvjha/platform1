import { LookResults, type LookQuery } from '@tatva/contracts';
import { api } from './api';

/** INT-03: professionals for a board or a photo. 404 while `mvx_look_search` is off. */
export const forLook = (body: LookQuery) =>
  api.request('/professionals/for-look', { method: 'POST', body, schema: LookResults });
