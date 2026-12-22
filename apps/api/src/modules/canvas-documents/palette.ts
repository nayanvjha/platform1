import { deltaE, hexToLab, type Lab } from '@tatva/core';
import sharp from 'sharp';

/** Longest edge of the copy the colour is measured on (a downscaled read, never the full picture). */
const SAMPLE_EDGE = 64;

/**
 * Scenario 2 W2.02: the main colour of a picture, measured by code (never named by Tatva AI). The
 * picture is downscaled first; sharp's `dominant` colour is the most common colour bucket. Null when
 * the bytes are not a readable picture.
 */
export async function dominantHex(bytes: Buffer): Promise<string | null> {
  try {
    const small = await sharp(bytes, { failOn: 'none' })
      .rotate()
      .resize(SAMPLE_EDGE, SAMPLE_EDGE, { fit: 'inside' })
      .removeAlpha()
      .toBuffer();
    const { dominant } = await sharp(small).stats();
    return `#${[dominant.r, dominant.g, dominant.b].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
  } catch {
    return null;
  }
}

/** MB-05: colours closer than this (CIELAB delta E 1976) are one colour in an extracted palette. */
export const PALETTE_MERGE_DE = 8;
/** Channel levels kept when counting a picture's colours (32 levels: 5 bits a channel). */
const LEVEL = 8;

export interface MeasuredColour {
  hex: string;
  /** Share of the measured picture, 0 to 1. */
  weight: number;
}

const toHex = (r: number, g: number, b: number) =>
  `#${[r, g, b]
    .map((v) =>
      Math.max(0, Math.min(255, Math.round(v)))
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`;

/**
 * MB-05: up to `max` colours of a picture by weight, near colours merged under delta E 8. Measured by
 * code on a 64 px copy (never named by Tatva AI): pixels are counted in coarse buckets, each bucket
 * keeps its mean colour, and buckets within the merge distance join the heavier one.
 */
export async function measuredPalette(bytes: Buffer, max = 5): Promise<MeasuredColour[] | null> {
  try {
    const { data, info } = await sharp(bytes, { failOn: 'none' })
      .rotate()
      .resize(SAMPLE_EDGE, SAMPLE_EDGE, { fit: 'inside' })
      .removeAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    const buckets = new Map<number, { r: number; g: number; b: number; n: number }>();
    const step = info.channels;
    for (let i = 0; i + 2 < data.length; i += step) {
      const r = data[i]!;
      const g = data[i + 1]!;
      const b = data[i + 2]!;
      const k = ((r / LEVEL) | 0) * 1024 + ((g / LEVEL) | 0) * 32 + ((b / LEVEL) | 0);
      const x = buckets.get(k) ?? { r: 0, g: 0, b: 0, n: 0 };
      x.r += r;
      x.g += g;
      x.b += b;
      x.n += 1;
      buckets.set(k, x);
    }
    const total = data.length / step;
    if (!total) return null;
    return mergeColours(
      [...buckets.values()].map((x) => ({
        hex: toHex(x.r / x.n, x.g / x.n, x.b / x.n),
        weight: x.n / total,
      })),
      max,
    );
  } catch {
    return null;
  }
}

/** A colour under this share of the picture (a blended edge, a speck) is left out. */
const MIN_SHARE = 0.02;

/** Near colours (under `PALETTE_MERGE_DE`) join the heavier one; the heaviest `max` remain. */
export function mergeColours(colours: readonly MeasuredColour[], max = 5): MeasuredColour[] {
  const groups: { hex: string; lab: Lab; weight: number }[] = [];
  for (const c of [...colours].sort((a, b) => b.weight - a.weight)) {
    if (!/^#[0-9a-f]{6}$/i.test(c.hex) || !(c.weight > 0)) continue;
    const lab = hexToLab(c.hex.toLowerCase());
    const g = groups.find((x) => deltaE(x.lab, lab) < PALETTE_MERGE_DE);
    if (g) g.weight += c.weight;
    else groups.push({ hex: c.hex.toLowerCase(), lab, weight: c.weight });
  }
  const all = groups.reduce((t, g) => t + g.weight, 0);
  const top = groups
    .filter((g) => g.weight >= MIN_SHARE * all)
    .sort((a, b) => b.weight - a.weight)
    .slice(0, max);
  const sum = top.reduce((s, g) => s + g.weight, 0) || 1;
  return top.map((g) => ({ hex: g.hex, weight: Math.round((g.weight / sum) * 1000) / 1000 }));
}
