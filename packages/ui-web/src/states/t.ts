import { createT, ENGLISH_DEVICE } from '@tatva/contracts/copy';
import { STATES } from '@tatva/contracts/copy/states';

/** UX-09 FR-2: `t(id, params)` for the shared state panels, over the one namespace they show. */
export const t = createT(STATES, ENGLISH_DEVICE);
