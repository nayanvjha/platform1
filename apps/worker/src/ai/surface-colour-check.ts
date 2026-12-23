import {
  DEFAULT_SURFACE_MAX_DELTA_E,
  hexToLab,
  type SurfaceColourCheck,
  type SurfaceLabel,
} from '@tatva/contracts';
import type { Sql } from 'postgres';
import { erode, rgbOf } from '../media/composite';
import { maskBits } from '../media/mask-raster';
import { jsonValue } from './settings';

/**
 * AI-06 (FR-4): how far the painted surface came out from the colour the member chose. Code only:
 * the mean CIELAB colour of the pixels well inside the changed area (the soft edge is left out)
 * and its distance (delta E 1976) to the chosen colour. A far result is reported, never retried.
 */

/** The picture is measured at this width at most; a mean needs no more. */
const MEASURE_WIDTH = 512;

const linear = Float64Array.from({ length: 256 }, (_, i) => {
  const v = i / 255;
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
});
const f = (t: number) => (t > 216 / 24389 ? Math.cbrt(t) : ((24389 / 27) * t + 16) / 116);
const inv = (t: number) => (t ** 3 > 216 / 24389 ? t ** 3 : (116 * t - 16) / (24389 / 27));

function labOf(r8: number, g8: number, b8: number): [number, number, number] {
  const r = linear[r8]!;
  const g = linear[g8]!;
  const b = linear[b8]!;
  const x = f((r * 0.4124 + g * 0.3576 + b * 0.1805) / 0.95047);
  const y = f(r * 0.2126 + g * 0.7152 + b * 0.0722);
  const z = f((r * 0.0193 + g * 0.1192 + b * 0.9505) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}

/** CIELAB (D65) back to an sRGB hex, for the "Came out as" swatch. */
export function labToHex([l, a, b]: readonly [number, number, number]): string {
  const fy = (l + 16) / 116;
  const x = inv(fy + a / 500) * 0.95047;
  const y = inv(fy);
  const z = inv(fy - b / 200) * 1.08883;
  const rgb = [
    x * 3.2406 - y * 1.5372 - z * 0.4986,
    -x * 0.9689 + y * 1.8758 + z * 0.0415,
    x * 0.0557 - y * 0.204 + z * 1.057,
  ];
  return `#${rgb
    .map((v) => {
      const c = Math.min(1, Math.max(0, v));
      const s = c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055;
      return Math.round(s * 255)
        .toString(16)
        .padStart(2, '0');
    })
    .join('')}`;
}

/** The mean colour of the picture inside the mask, or null when the mask holds no pixel. */
export async function meanLabInside(
  picture: Buffer,
  mask: { png: Buffer; width: number; height: number },
  /** The soft edge of the change, in mask pixels; it reaches twice this far inside the mask. */
  featherPx = 0,
): Promise<[number, number, number] | null> {
  const width = Math.min(MEASURE_WIDTH, mask.width);
  const height = Math.max(1, Math.round((mask.height * width) / mask.width));
  const { data } = await rgbOf(picture, { width, height });
  const bits = await maskBits(mask.png, width, height);
  const inner = erode(
    bits,
    width,
    height,
    Math.max(1, Math.ceil((2 * featherPx * width) / mask.width) + 1),
  );
  // A narrow surface may erode away entirely; then the whole mask is measured.
  const use = inner.some((b) => b === 1) ? inner : bits;
  const sum = [0, 0, 0];
  let n = 0;
  for (let p = 0; p < use.length; p++) {
    if (!use[p]) continue;
    const lab = labOf(data[p * 3]!, data[p * 3 + 1]!, data[p * 3 + 2]!);
    sum[0]! += lab[0];
    sum[1]! += lab[1];
    sum[2]! += lab[2];
    n += 1;
  }
  return n ? [sum[0]! / n, sum[1]! / n, sum[2]! / n] : null;
}

const round = (v: number) => Math.round(v * 100) / 100;

export async function checkSurfaceColour(input: {
  surface: SurfaceLabel;
  chosenHex: string;
  picture: Buffer;
  mask: { png: Buffer; width: number; height: number };
  maxDeltaE: number;
  featherPx?: number;
}): Promise<SurfaceColourCheck | null> {
  const measured = await meanLabInside(input.picture, input.mask, input.featherPx);
  if (!measured) return null;
  const target = hexToLab(input.chosenHex);
  const deltaE = Math.hypot(
    target[0] - measured[0],
    target[1] - measured[1],
    target[2] - measured[2],
  );
  return {
    surface: input.surface,
    chosen_hex: input.chosenHex,
    measured_hex: labToHex(measured),
    target_lab: target.map(round),
    measured_lab: measured.map(round),
    delta_e: round(deltaE),
    close: deltaE <= input.maxDeltaE,
  };
}

/** `ai.surface.max_delta_e`, else 12. */
export async function surfaceMaxDeltaE(sql: Sql): Promise<number> {
  const [row] = await sql<{ value: unknown }[]>`
    SELECT value FROM settings WHERE key = 'ai.surface.max_delta_e'`;
  const v = row ? Number(jsonValue(row.value)) : NaN;
  return Number.isFinite(v) && v > 0 ? v : DEFAULT_SURFACE_MAX_DELTA_E;
}
