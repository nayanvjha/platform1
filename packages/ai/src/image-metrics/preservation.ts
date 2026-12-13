import {
  PRESERVATION_BAND_PX,
  PRESERVATION_METHODS,
  PRESERVATION_WORK_WIDTH,
  type PreservationChecks,
  type PreservationSetting,
  type PreservationVerdict,
} from '@tatva/contracts';
import { dilate, edgeMapWithThreshold, erode, round } from './edge';
import { ssim } from './ssim';
import { rgbToGrey, sameSize, type GreyRaster, type RegionMask, type RgbRaster } from './raster';

/**
 * AHS-P06.7: structure preservation checks of a photo result (doc 20 section 5). Pure code on
 * decoded rasters; the worker and the eval harness decode and resize with sharp to
 * `PRESERVATION_WORK_WIDTH` wide first. No thresholds are applied here except by
 * `preservationVerdict`, and nothing here refuses a result.
 *
 * - I-01 `edge_f1_v1`: F1 of the `edge_v1` (Sobel) edge maps (base as truth, output as prediction),
 *   edges matched within `PRESERVATION_BAND_PX`, outside the mark less the same band; the whole
 *   frame when there is no mark. Sobel, not Canny: Tatva's existing edge map, no new library.
 * - I-02 `ssim_v1`: SSIM outside the mark less the band. Measured on the provider's own picture
 *   before compositing (after it, the outside equals the base by design, so it is 1).
 * - I-03 `mad_v1`: mean absolute RGB change inside the mark (the mark really changed).
 *
 * Reusable beyond edits (AHS-P07.3 compares a render with a picture): `edgeF1` and `ssim` take any
 * two rasters of one size and an optional region.
 */

export { PRESERVATION_BAND_PX, PRESERVATION_METHODS, PRESERVATION_WORK_WIDTH };

/**
 * `edge_f1_v1`: F1 of two `edge_v1` maps where `region` is 1 (everywhere without one), both cut at
 * `a`'s threshold (`a` is the reference), matched within `PRESERVATION_BAND_PX`. Precision is the
 * share of `b`'s edges near an edge of `a`, recall the share of `a`'s edges near an edge of `b`. 1 when
 * neither has an edge there; null when the region is empty.
 */
export function edgeF1(a: GreyRaster, b: GreyRaster, region?: RegionMask | null): number | null {
  sameSize(a, b);
  if (region) sameSize(a, region);
  // One threshold (the reference's) for both maps, so only real edge changes count.
  const ref = edgeMapWithThreshold(a);
  return f1Of(ref.map, edgeMapWithThreshold(b, ref.threshold).map, a.width, a.height, region);
}

/**
 * F1 with a matching tolerance (doc 20: "within a 3 px band"): an edge pixel of one map counts as
 * matched when the other map has an edge within `PRESERVATION_BAND_PX`, so a resize or a sub-pixel
 * shift is not a lost edge. Counted where `region` is 1.
 */
function f1Of(ea: Uint8Array, eb: Uint8Array, w: number, h: number, region?: RegionMask | null) {
  const nearA = dilate(ea, w, h, PRESERVATION_BAND_PX);
  const nearB = dilate(eb, w, h, PRESERVATION_BAND_PX);
  let pixels = 0;
  let inA = 0;
  let inB = 0;
  let aMatched = 0;
  let bMatched = 0;
  for (let p = 0; p < ea.length; p++) {
    if (region && !region.data[p]) continue;
    pixels++;
    if (ea[p]) {
      inA++;
      if (nearB[p]) aMatched++;
    }
    if (eb[p]) {
      inB++;
      if (nearA[p]) bMatched++;
    }
  }
  if (pixels === 0) return null;
  if (inA === 0 && inB === 0) return 1;
  if (inA === 0 || inB === 0) return 0;
  const recall = aMatched / inA;
  const precision = bMatched / inB;
  return precision + recall === 0 ? 0 : round((2 * precision * recall) / (precision + recall));
}

/** Mean absolute RGB difference (0 to 255) where `region` is 1; null when it is empty. */
export function regionMad(a: RgbRaster, b: RgbRaster, region: RegionMask): number | null {
  sameSize(a, b);
  sameSize(a, region);
  let sum = 0;
  let n = 0;
  for (let p = 0; p < region.data.length; p++) {
    if (!region.data[p]) continue;
    const o = p * 3;
    sum +=
      Math.abs(a.data[o]! - b.data[o]!) +
      Math.abs(a.data[o + 1]! - b.data[o + 1]!) +
      Math.abs(a.data[o + 2]! - b.data[o + 2]!);
    n++;
  }
  return n === 0 ? null : round(sum / (n * 3), 3);
}

export interface PreservationInputs {
  /** The base (an edit's master, a generation's input), at the work size. */
  base: RgbRaster;
  /** The provider's own picture, resized to the base's work size, before any composite. */
  provider: RgbRaster;
  /** The stored picture after Tatva's composite (marked edits), at the work size. */
  final?: RgbRaster | null;
  /** 1 marks the edited region at the work size; null or absent for a whole-picture result. */
  editRegion?: RegionMask | null;
}

export type PreservationValues = Pick<
  PreservationChecks,
  'i01_f1' | 'i01_f1_final' | 'i02_ssim' | 'i02_ssim_final' | 'i03_mad'
>;

const any = (m: RegionMask) => m.data.some((v) => v !== 0);

/** The three values; whole-picture results (no mark, or an empty one) get I-01 only. */
export function preservationValues(q: PreservationInputs): PreservationValues {
  sameSize(q.base, q.provider);
  if (q.final) sameSize(q.base, q.final);
  const gBase = rgbToGrey(q.base);
  const gProv = rgbToGrey(q.provider);
  const region = q.editRegion && any(q.editRegion) ? q.editRegion : null;
  if (!region) {
    return {
      i01_f1: edgeF1(gBase, gProv),
      i01_f1_final: null,
      i02_ssim: null,
      i02_ssim_final: null,
      i03_mad: null,
    };
  }
  sameSize(q.base, region);
  const keep: RegionMask = { ...region, data: region.data.map((v) => (v ? 0 : 1)) };
  // Outside the mark less the band: the feather and the resize blur reach across the mark edge.
  const outside = erode(keep, PRESERVATION_BAND_PX);
  // The core of the mark for I-03 (the feathered rim is a blend); the whole mark if it is thinner.
  const core = erode(region, PRESERVATION_BAND_PX);
  const inside = any(core) ? core : region;
  const gFinal = q.final ? rgbToGrey(q.final) : null;
  const ref = edgeMapWithThreshold(gBase);
  const f1 = (g: GreyRaster) =>
    f1Of(ref.map, edgeMapWithThreshold(g, ref.threshold).map, g.width, g.height, outside);
  return {
    i01_f1: f1(gProv),
    i01_f1_final: gFinal ? f1(gFinal) : null,
    i02_ssim: ssim(gBase, gProv, outside)?.value ?? null,
    i02_ssim_final: gFinal ? (ssim(gBase, gFinal, outside)?.value ?? null) : null,
    i03_mad: regionMad(q.base, q.final ?? q.provider, inside),
  };
}

const judge = (v: number | null, min: number): PreservationVerdict =>
  v === null ? 'not_computed' : v >= min ? 'pass' : 'below';

/** Each value against its placeholder threshold (doc 20); a verdict is a report, never a refusal. */
export function preservationVerdict(
  v: PreservationValues,
  t: Pick<PreservationSetting, 'i01_f1_min' | 'i02_ssim_min' | 'i03_mad_min'>,
): PreservationChecks['verdict'] {
  return {
    i01: judge(v.i01_f1, t.i01_f1_min),
    i02: judge(v.i02_ssim, t.i02_ssim_min),
    i03: judge(v.i03_mad, t.i03_mad_min),
  };
}

/** The `checks.preservation` block: values, method ids, verdicts and the worded result. */
export function preservationChecks(
  q: PreservationInputs,
  thresholds: Pick<
    PreservationSetting,
    'thresholds_version' | 'i01_f1_min' | 'i02_ssim_min' | 'i03_mad_min'
  >,
  meta: {
    compared_with: PreservationChecks['compared_with'];
    computed_at: string;
    started?: number;
  },
): PreservationChecks {
  const started = meta.started ?? Date.now();
  const values = preservationValues(q);
  const verdict = preservationVerdict(values, thresholds);
  return {
    ...values,
    method: {
      i01: PRESERVATION_METHODS.i01,
      i02: PRESERVATION_METHODS.i02,
      i03: PRESERVATION_METHODS.i03,
      work_width: q.base.width,
      band_px: PRESERVATION_BAND_PX,
    },
    thresholds_version: thresholds.thresholds_version,
    verdict,
    outside_mark:
      verdict.i02 === 'pass' ? 'unchanged' : verdict.i02 === 'below' ? 'repainted' : null,
    compared_with: meta.compared_with,
    elapsed_ms: Math.max(0, Math.round(Date.now() - started)),
    computed_at: meta.computed_at,
  };
}

/** The work size of a picture: `PRESERVATION_WORK_WIDTH` wide at its own aspect (method v1). */
export function preservationWorkSize(width: number, height: number) {
  const w = PRESERVATION_WORK_WIDTH;
  return { width: w, height: Math.max(1, Math.round((w * height) / Math.max(1, width))) };
}
