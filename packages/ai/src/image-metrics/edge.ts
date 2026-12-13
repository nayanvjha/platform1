import type { MetricValue } from '@tatva/contracts';
import { sameSize, type GreyRaster, type RegionMask } from './raster';

/**
 * ARD 12 `edge_v1`: edge-map drift. Sobel gradient magnitude, an edge where the magnitude passes
 * the image's own 85th percentile (and at least 16, so a flat picture has no edges), dilated by one
 * pixel; drift = 1 minus the IoU of the two edge maps. 0 means the same edges, 1 means none shared.
 * Lower is closer to the input. Pure code; the caller resizes both images to the same size.
 */
export const EDGE_METHOD = 'edge_v1';
export const EDGE_PERCENTILE = 0.85;
export const EDGE_MIN_MAGNITUDE = 16;
export const EDGE_DILATE_PX = 1;

export interface Gradients {
  gx: Float32Array;
  gy: Float32Array;
  mag: Float32Array;
}

/** 3x3 Sobel with edge replication. Interior pixels read the raster directly (same values). */
export function sobel(r: GreyRaster): Gradients {
  const { width: w, height: h, data } = r;
  const gx = new Float32Array(w * h);
  const gy = new Float32Array(w * h);
  const mag = new Float32Array(w * h);
  const at = (x: number, y: number) =>
    data[Math.min(h - 1, Math.max(0, y)) * w + Math.min(w - 1, Math.max(0, x))]!;
  for (let y = 0; y < h; y++) {
    const border = y === 0 || y === h - 1;
    for (let x = 0; x < w; x++) {
      const p = y * w + x;
      let tl, tc, tr, ml, mr, bl, bc, br;
      if (border || x === 0 || x === w - 1) {
        tl = at(x - 1, y - 1);
        tc = at(x, y - 1);
        tr = at(x + 1, y - 1);
        ml = at(x - 1, y);
        mr = at(x + 1, y);
        bl = at(x - 1, y + 1);
        bc = at(x, y + 1);
        br = at(x + 1, y + 1);
      } else {
        tl = data[p - w - 1]!;
        tc = data[p - w]!;
        tr = data[p - w + 1]!;
        ml = data[p - 1]!;
        mr = data[p + 1]!;
        bl = data[p + w - 1]!;
        bc = data[p + w]!;
        br = data[p + w + 1]!;
      }
      const sx = tr + 2 * mr + br - tl - 2 * ml - bl;
      const sy = bl + 2 * bc + br - tl - 2 * tc - tr;
      gx[p] = sx;
      gy[p] = sy;
      mag[p] = Math.sqrt(sx * sx + sy * sy);
    }
  }
  return { gx, gy, mag };
}

function percentile(values: Float32Array, q: number): number {
  const sorted = Float32Array.from(values).sort();
  if (sorted.length === 0) return 0;
  return sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))]!;
}

/**
 * Square dilation by `radius` (a pixel is 1 when any pixel within `radius` in x and y is 1), as two
 * separable passes (rows, then columns), so the cost does not grow with the square's area.
 */
export function dilate(map: Uint8Array, w: number, h: number, radius: number): Uint8Array {
  if (radius <= 0) return map;
  const rows = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const o = y * w;
    // Distance to the last 1 seen from the left, then from the right.
    let last = -Infinity;
    for (let x = 0; x < w; x++) {
      if (map[o + x]) last = x;
      if (x - last <= radius) rows[o + x] = 1;
    }
    last = Infinity;
    for (let x = w - 1; x >= 0; x--) {
      if (map[o + x]) last = x;
      if (last - x <= radius) rows[o + x] = 1;
    }
  }
  const out = new Uint8Array(w * h);
  for (let x = 0; x < w; x++) {
    let last = -Infinity;
    for (let y = 0; y < h; y++) {
      if (rows[y * w + x]) last = y;
      if (y - last <= radius) out[y * w + x] = 1;
    }
    last = Infinity;
    for (let y = h - 1; y >= 0; y--) {
      if (rows[y * w + x]) last = y;
      if (last - y <= radius) out[y * w + x] = 1;
    }
  }
  return out;
}

/**
 * The binary (0 or 1) dilated edge map of a raster and the threshold it was cut at. `threshold`
 * defaults to the raster's own (`edge_v1`); AHS-P06.7 `edge_f1_v1` passes the reference's, so a
 * change elsewhere in the output cannot move the edges of an unchanged region.
 */
export function edgeMapWithThreshold(
  r: GreyRaster,
  threshold?: number,
): { map: Uint8Array; threshold: number } {
  const { mag } = sobel(r);
  const t = threshold ?? Math.max(EDGE_MIN_MAGNITUDE, percentile(mag, EDGE_PERCENTILE));
  const map = new Uint8Array(mag.length);
  for (let p = 0; p < mag.length; p++) map[p] = mag[p]! > t ? 1 : 0;
  return { map: dilate(map, r.width, r.height, EDGE_DILATE_PX), threshold: t };
}

/** The binary (0 or 1) dilated edge map of a raster (`edge_v1`). */
export function edgeMap(r: GreyRaster, threshold?: number): Uint8Array {
  return edgeMapWithThreshold(r, threshold).map;
}

/**
 * Shrinks a region by `radius` pixels, so the protected drift of an edit does not count the
 * Sobel window, the dilation and the resize blur that reach across the mask edge (3 px at work size).
 */
export function erode(region: RegionMask, radius = PROTECTED_ERODE_PX): RegionMask {
  const inverse = region.data.map((v) => (v ? 0 : 1));
  const grown = dilate(inverse, region.width, region.height, radius);
  return { width: region.width, height: region.height, data: grown.map((v) => (v ? 0 : 1)) };
}

export const PROTECTED_ERODE_PX = 3;

/** 1 minus IoU of two binary maps, counted where `region` is 1 (everywhere without one). */
export function mapDrift(a: Uint8Array, b: Uint8Array, region?: Uint8Array): number {
  let inter = 0;
  let union = 0;
  for (let p = 0; p < a.length; p++) {
    if (region && !region[p]) continue;
    const x = a[p]!;
    const y = b[p]!;
    if (x && y) inter++;
    if (x || y) union++;
  }
  return union === 0 ? 0 : 1 - inter / union;
}

/** Edge-map drift between two rasters of the same size, optionally inside a region only. */
export function edgeDrift(input: GreyRaster, output: GreyRaster, region?: RegionMask): MetricValue {
  sameSize(input, output);
  if (region) sameSize(input, region);
  const value = mapDrift(edgeMap(input), edgeMap(output), region?.data);
  return { value: round(value), method_version: EDGE_METHOD };
}

export const round = (v: number, digits = 4) => Math.round(v * 10 ** digits) / 10 ** digits;
