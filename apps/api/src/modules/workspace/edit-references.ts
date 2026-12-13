import type { EditRegionRequest, MaskSelection, ReferencePlacement } from '@tatva/contracts';
import { ApiError } from '../../common/errors/api-error';

/**
 * AHS-P06.5: collage placement on a region edit. While `features.ahs_photo_tools` is off a
 * placement is dropped (the edit is exactly what it was before this part, as AHS-P06.1 does with the
 * room state). While on, the active `room_edit` row must be e8 or later (only e8 says the item was
 * pasted; an older row would describe it as inspiration), else 503 `AI_DISABLED` `not_set_up`, the
 * same answer the locks give for c12. The box becomes the edit's mask (`selection`), so the worker
 * composites the result back inside it and nothing outside the box can change.
 */
export const COLLAGE_MIN_EDIT_COMPILER = 8;

/** The `eN` number of a stored `room_edit` prompt version, or 0. */
export function editCompilerNumber(version: string): number {
  const m = /^e(\d+)$/.exec(version);
  return m ? Number(m[1]) : 0;
}

/** The box a placement paints, as the edit's selection. */
export function collageSelection(p: ReferencePlacement): MaskSelection {
  return { kind: 'box', x: p.x, y: p.y, w: p.w, h: p.h, mode: 'paint' };
}

/** The placement the API acts on, or null (absent, or the switch off). */
export async function collagePlacement(
  body: Pick<EditRegionRequest, 'placement'>,
  photoToolsOn: () => Promise<boolean>,
  activeEditVersion: () => Promise<string>,
): Promise<ReferencePlacement | null> {
  if (!body.placement) return null;
  if (!(await photoToolsOn())) return null;
  if (editCompilerNumber(await activeEditVersion()) < COLLAGE_MIN_EDIT_COMPILER)
    throw new ApiError('AI_DISABLED', { reason: 'not_set_up' });
  return body.placement;
}
