import { edgeMap, round } from './edge';
import {
  LINE_ALIGN_ANGLE_DEG,
  LINE_ALIGN_TOLERANCE_PX,
  lineAlignment,
  type KindAlignment,
  type ReferenceLine,
} from './line-alignment';
import type { GreyRaster } from './raster';

/**
 * AHS-P07.3: how far a Tatva AI visual idea made from a 3D view drifts from the plan's own line
 * drawing of the same camera (doc 20 I-04). It reuses `lineAlignment` (recall against the shifted
 * baseline) and adds `furniture` to the kinds scored, so the method is a new version,
 * `line_align_v2`; the constants (tolerance, angle, shift) are those of `line_align_v1`, whose
 * stored results stay readable.
 *
 * The verdict reads the wall lines only. Until AHS-P10.2 calibrates a mark, a picture is `loose`
 * when its wall gap (recall minus shifted recall) is zero or below: it follows the plan no better
 * than a wrongly placed drawing, which `line_alignment.ts` itself calls chance. No other number is
 * set here. Doc 20 I-04 proposes "edge F1 at least 0.5"; that metric is not this one, and the
 * mismatch is recorded in R/20 for the lead, not hidden. This is a report, never a release gate
 * (D-AHS-10), and it never turns a picture into geometry or changes a spec: this file imports no
 * design or plan code.
 */
export const RENDER_DRIFT_METHOD = 'line_align_v2';
/** The kinds `line_align_v2` scores: `line_align_v1`'s wall and opening, plus furniture. */
export const RENDER_DRIFT_KINDS = ['wall', 'opening', 'furniture'] as const;
/** The version of the verdict rule above; a calibrated mark (AHS-P10.2) is a new version. */
export const RENDER_DRIFT_THRESHOLD_VERSION = 'placeholder-p07.3-1';

export type RenderDriftVerdict = 'close' | 'loose' | 'not_scored';

export interface RenderDriftKind extends KindAlignment {
  /** recall minus shifted_recall. */
  gap: number;
}

export interface RenderDrift {
  method: typeof RENDER_DRIFT_METHOD;
  threshold_version: string;
  tolerance_px: number;
  angle_deg: number;
  per_kind: Record<(typeof RENDER_DRIFT_KINDS)[number], RenderDriftKind | null>;
  /** The wall gap the verdict reads; null when not scored. */
  gap: number | null;
  verdict: RenderDriftVerdict;
  /**
   * Why a picture was not scored (absent when scored). The last three are the worker's: the render
   * never reached the model, the stored line drawing could not be made again byte for byte, or the
   * picture did not decode.
   */
  reason?:
    | 'no_edges'
    | 'no_wall_lines'
    | 'aspect_mismatch'
    | 'render_not_delivered'
    | 'reference_mismatch'
    | 'decode_failed';
}

export interface RenderDriftOptions {
  /** The size of the drawing the lines are in (the render's size). */
  reference_width_px: number;
  reference_height_px: number;
}

const EMPTY = { wall: null, opening: null, furniture: null } as const;

/** The not-scored result, for the caller's own reasons too (a render not delivered, say). */
export function notScored(reason: NonNullable<RenderDrift['reason']>): RenderDrift {
  return {
    method: RENDER_DRIFT_METHOD,
    threshold_version: RENDER_DRIFT_THRESHOLD_VERSION,
    tolerance_px: LINE_ALIGN_TOLERANCE_PX,
    angle_deg: LINE_ALIGN_ANGLE_DEG,
    per_kind: { ...EMPTY },
    gap: null,
    verdict: 'not_scored',
    reason,
  };
}

/**
 * Drift of a picture (already at the work size) from the reference lines. Not scored when the
 * picture has no edge at all (a blank picture would otherwise read as chance), when no wall line
 * falls inside it, or when its aspect ratio is not the drawing's.
 */
export function renderDrift(
  lines: readonly ReferenceLine[],
  picture: GreyRaster,
  opts: RenderDriftOptions,
): RenderDrift {
  const refAspect = opts.reference_width_px / opts.reference_height_px;
  if (Math.abs(refAspect - picture.width / picture.height) > 0.01 * refAspect)
    return notScored('aspect_mismatch');
  if (!edgeMap(picture).some((e) => e !== 0)) return notScored('no_edges');
  const a = lineAlignment(lines, picture, { ...opts, kinds: RENDER_DRIFT_KINDS });
  const per_kind = { ...EMPTY } as RenderDrift['per_kind'];
  for (const k of RENDER_DRIFT_KINDS) {
    const v = a.kinds[k];
    per_kind[k] = v ? { ...v, gap: round(v.recall - v.shifted_recall) } : null;
  }
  const wall = per_kind.wall;
  if (!wall) return { ...notScored('no_wall_lines'), per_kind };
  return {
    method: RENDER_DRIFT_METHOD,
    threshold_version: RENDER_DRIFT_THRESHOLD_VERSION,
    tolerance_px: a.tolerance_px,
    angle_deg: a.angle_deg,
    per_kind,
    gap: wall.gap,
    verdict: wall.gap <= 0 ? 'loose' : 'close',
  };
}
