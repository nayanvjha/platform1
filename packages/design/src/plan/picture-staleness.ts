import type {
  PictureStaleness,
  PlanCamera,
  PlanPictureSource,
  PlanScene,
} from '@tatva/contracts';
import {
  pictureLevel,
  pictureLineReference,
  pictureSpecHashes,
  type PictureFrame,
  type PictureLineReference,
} from './picture-source';

/**
 * AHS-P07.3: is a Tatva AI visual idea still made from the plan as it is now? Computed on read from
 * the picture's stored `checks.source` and the current version's hashes for the same camera; no
 * stored row is ever changed (the `estimateStaleness` shape: pure, so the server and any client
 * agree). The order of the rules is a decision of this part:
 *
 * 1. The same version (or an older current version, which cannot happen) is `current`.
 * 2. `stale_piece`: a spec hash the picture was made from is gone, so a modelled piece on the
 *    camera's floor changed (`edit_part_params`, a finish, a removal). "In view" is the camera's
 *    floor, as `pictureSpecHashes` defines it.
 * 3. `stale_version`: a newer version changed what the same camera sees: the visible line drawing
 *    of the same camera and frame (the drift reference) is different (a wall, an opening or a plain
 *    piece moved, or a piece was added). When that drawing could not be made, any newer version
 *    counts as `stale_version` (the safe side).
 * 4. Otherwise `current`: a newer version that changed nothing this camera sees (a piece on another
 *    floor) leaves the picture current.
 *
 * Staleness never changes the plan or the picture; it only adds "Made from an older design".
 */
export interface PictureNow {
  plan_version: number;
  /** `pictureSpecHashes` of the current version on the camera's floor. */
  spec_hashes: readonly string[];
  /** sha256 of the current version's line drawing of the same camera and frame; null if none. */
  line_ref_sha256: string | null;
}

export function pictureStaleness(
  source: Pick<PlanPictureSource, 'plan_version' | 'spec_hashes' | 'line_ref_sha256'>,
  now: PictureNow,
): PictureStaleness {
  if (now.plan_version <= source.plan_version) return 'current';
  const have = new Set(now.spec_hashes);
  if (source.spec_hashes.some((h) => !have.has(h))) return 'stale_piece';
  if (now.line_ref_sha256 === null || now.line_ref_sha256 !== source.line_ref_sha256)
    return 'stale_version';
  return 'current';
}

/**
 * The current version's hashes for a picture's camera and frame. `lineRef` lets the caller reuse a
 * cache (`PictureLineCache`); it defaults to making the drawing.
 */
export async function pictureNow(
  plan: PlanScene,
  version: number,
  camera: PlanCamera | null,
  frame: PictureFrame,
  lineRef: (camera: PlanCamera) => Promise<PictureLineReference> = (c) =>
    pictureLineReference(plan, c, frame),
): Promise<PictureNow> {
  if (!camera)
    return {
      plan_version: version,
      spec_hashes: await pictureSpecHashes(plan, plan.levels[0]?.id ?? null),
      line_ref_sha256: null,
    };
  const [spec_hashes, ref] = await Promise.all([
    pictureSpecHashes(plan, pictureLevel(plan, camera)),
    lineRef(camera),
  ]);
  return { plan_version: version, spec_hashes, line_ref_sha256: ref.sha256 };
}
