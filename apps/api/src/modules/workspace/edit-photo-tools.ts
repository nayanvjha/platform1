import { cleanKeepList } from '@tatva/ai';
import type { EditRegionRequest } from '@tatva/contracts';

/**
 * AHS-P06.3: what the mask canvas adds to a region edit while `features.ahs_photo_tools` is on.
 * "Keep unchanged" surfaces go first in the edit's keep list (compiler e3 states it as must not
 * change; e1 and e2 ignore it), ahead of the chat's keep list, so a full list never drops a box the
 * member ticked. The soft edge off sends feather 0 (a hard edge); on or absent keeps the setting.
 * While the switch is off both fields are ignored, so the edit is exactly what it was before.
 */
export function photoToolsEditOptions(
  body: Pick<EditRegionRequest, 'keep' | 'soft_edge'>,
  on: boolean,
  base: { keepList: string[]; featherPx: number },
): { keepList: string[]; featherPx: number } {
  if (!on) return base;
  return {
    keepList: body.keep?.length ? cleanKeepList([...body.keep, ...base.keepList]) : base.keepList,
    featherPx: body.soft_edge === false ? 0 : base.featherPx,
  };
}
