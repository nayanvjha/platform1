/**
 * SI-003 (D-SI-05): scale capture for an uploaded plan. A plan photo or PDF has no scale, so the
 * user must set one reference dimension (draw a line, type its real length) before any measurement
 * is shown. This module turns that reference into millimetres per pixel and blocks measurement until
 * it is set. Pure and deterministic; no I/O.
 *
 * The rule is strict (strict rule 9, Report 4 module 1): never present a pixel distance as a
 * measurement. `measureMm` throws unless a scale has been set from a real reference.
 */

export interface PixelPoint {
  x: number;
  y: number;
}

export interface ScaleReference {
  /** The two endpoints of the reference line the user drew, in image pixels. */
  from: PixelPoint;
  to: PixelPoint;
  /** The real length of that line, in millimetres, as the user typed it. */
  realLengthMm: number;
}

export interface PlanScale {
  mmPerPixel: number;
  /** Echoed for provenance: the reference the scale came from. */
  reference: ScaleReference;
}

const pixelDistance = (a: PixelPoint, b: PixelPoint): number => Math.hypot(b.x - a.x, b.y - a.y);

/** The smallest reference line (pixels) and real length (mm) that give a usable scale. */
export const MIN_REFERENCE_PIXELS = 10;
export const MIN_REFERENCE_MM = 100;
export const MAX_REFERENCE_MM = 200_000;

export type ScaleError = 'reference_too_short_pixels' | 'reference_length_out_of_range';

/** Build a scale from a reference, or an error naming why it cannot be used. */
export function planScaleFromReference(
  reference: ScaleReference,
): { ok: true; scale: PlanScale } | { ok: false; error: ScaleError } {
  const px = pixelDistance(reference.from, reference.to);
  if (px < MIN_REFERENCE_PIXELS) return { ok: false, error: 'reference_too_short_pixels' };
  if (reference.realLengthMm < MIN_REFERENCE_MM || reference.realLengthMm > MAX_REFERENCE_MM)
    return { ok: false, error: 'reference_length_out_of_range' };
  return { ok: true, scale: { mmPerPixel: reference.realLengthMm / px, reference } };
}

/** A pixel distance to millimetres, once a scale is set. */
export function pixelsToMm(scale: PlanScale, pixels: number): number {
  return pixels * scale.mmPerPixel;
}

/** The real length (mm) of a line between two image points, once a scale is set. */
export function measureMm(scale: PlanScale | null, from: PixelPoint, to: PixelPoint): number {
  if (!scale) throw new Error('No scale set: a reference dimension must be set before measuring.');
  return pixelsToMm(scale, pixelDistance(from, to));
}

/** A pixel point to a scene coordinate (mm), with an optional origin offset in pixels. */
export function pixelToSceneMm(
  scale: PlanScale,
  point: PixelPoint,
  originPx: PixelPoint = { x: 0, y: 0 },
): { x_mm: number; y_mm: number } {
  return {
    x_mm: (point.x - originPx.x) * scale.mmPerPixel,
    y_mm: (point.y - originPx.y) * scale.mmPerPixel,
  };
}

/**
 * PS-02 (FR-1): the editor's calibration as a pure step. `a` and `b` are the two points the person
 * picked, in scene millimetres at the underlay's current `mmPerPx`; `realLengthMm` is the length
 * they typed. Returns the factor `calibrate_underlay` applies (and the resulting mm per pixel), or
 * a named error, using the same limits as `planScaleFromReference`. Never throws.
 */
export function calibrationFromReference(input: {
  mmPerPx: number;
  a: { x: number; y: number };
  b: { x: number; y: number };
  realLengthMm: number;
}): { ok: true; factor: number; mmPerPx: number } | { ok: false; error: ScaleError } {
  const sceneMm = Math.hypot(input.b.x - input.a.x, input.b.y - input.a.y);
  const pixels = input.mmPerPx > 0 ? sceneMm / input.mmPerPx : 0;
  if (!Number.isFinite(pixels) || pixels < MIN_REFERENCE_PIXELS)
    return { ok: false, error: 'reference_too_short_pixels' };
  const real = input.realLengthMm;
  if (!Number.isFinite(real) || real < MIN_REFERENCE_MM || real > MAX_REFERENCE_MM)
    return { ok: false, error: 'reference_length_out_of_range' };
  const factor = real / sceneMm;
  return { ok: true, factor, mmPerPx: input.mmPerPx * factor };
}
