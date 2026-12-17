import type { MetricValue } from '@tatva/contracts';
import { round } from './edge';
import { sameSize, type GreyRaster, type RegionMask } from './raster';

/**
 * AHS-P06.7 `ssim_v1`: windowed structural similarity (Wang et al. 2004) on two greyscale rasters
 * of the same size. Square uniform windows of `SSIM_WINDOW` pixels (the scikit-image default of 7),
 * constants K1 0.01 and K2 0.03 on an 8-bit range, and the mean of the SSIM map over the window
 * centres. Pure code, summed-area tables, so the cost is linear in the pixel count.
 *
 * With a `region`, only windows that lie wholly inside the region count, so a window that reaches
 * across a mask edge never mixes changed and unchanged pixels. Windows must also lie wholly inside
 * the picture. When no window qualifies the value is null: "not computed", never a perfect score.
 */
export const SSIM_METHOD = 'ssim_v1';
export const SSIM_WINDOW = 7;
const C1 = (0.01 * 255) ** 2;
const C2 = (0.03 * 255) ** 2;

/** A (w + 1) x (h + 1) summed-area table of `f(p)` over the pixels. */
function integral(w: number, h: number, f: (p: number) => number): Float64Array {
  const t = new Float64Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) {
    let row = 0;
    for (let x = 0; x < w; x++) {
      row += f(y * w + x);
      t[(y + 1) * (w + 1) + x + 1] = t[y * (w + 1) + x + 1]! + row;
    }
  }
  return t;
}

/** The sum of a table over the half-open box [x0, x1) x [y0, y1). */
function boxSum(t: Float64Array, w: number, x0: number, y0: number, x1: number, y1: number) {
  const s = w + 1;
  return t[y1 * s + x1]! - t[y0 * s + x1]! - t[y1 * s + x0]! + t[y0 * s + x0]!;
}

/** Mean SSIM and the number of windows it averaged (0 means not computed). */
export function ssimDetail(
  a: GreyRaster,
  b: GreyRaster,
  region?: RegionMask | null,
): { value: number | null; windows: number } {
  sameSize(a, b);
  if (region) sameSize(a, region);
  const { width: w, height: h } = a;
  const win = SSIM_WINDOW;
  if (w < win || h < win) return { value: null, windows: 0 };
  const A = a.data;
  const B = b.data;
  const sa = integral(w, h, (p) => A[p]!);
  const sb = integral(w, h, (p) => B[p]!);
  const saa = integral(w, h, (p) => A[p]! * A[p]!);
  const sbb = integral(w, h, (p) => B[p]! * B[p]!);
  const sab = integral(w, h, (p) => A[p]! * B[p]!);
  const inside = region ? integral(w, h, (p) => (region.data[p] ? 1 : 0)) : null;
  const n = win * win;
  let total = 0;
  let windows = 0;
  for (let y0 = 0; y0 + win <= h; y0++) {
    const y1 = y0 + win;
    for (let x0 = 0; x0 + win <= w; x0++) {
      const x1 = x0 + win;
      if (inside && boxSum(inside, w, x0, y0, x1, y1) < n) continue;
      const ma = boxSum(sa, w, x0, y0, x1, y1) / n;
      const mb = boxSum(sb, w, x0, y0, x1, y1) / n;
      // Sample (co)variances, as scikit-image computes them for a uniform window.
      const k = n / (n - 1);
      const va = (boxSum(saa, w, x0, y0, x1, y1) / n - ma * ma) * k;
      const vb = (boxSum(sbb, w, x0, y0, x1, y1) / n - mb * mb) * k;
      const cov = (boxSum(sab, w, x0, y0, x1, y1) / n - ma * mb) * k;
      total += ((2 * ma * mb + C1) * (2 * cov + C2)) / ((ma * ma + mb * mb + C1) * (va + vb + C2));
      windows++;
    }
  }
  return { value: windows === 0 ? null : round(total / windows), windows };
}

/** `ssim_v1` as a versioned metric; null when no window lies inside the region. */
export function ssim(a: GreyRaster, b: GreyRaster, region?: RegionMask | null): MetricValue | null {
  const { value } = ssimDetail(a, b, region);
  return value === null ? null : { value, method_version: SSIM_METHOD };
}
