import { scene } from '@tatva/core';
import { tokens } from '@tatva/tokens';

/**
 * MB-09 (`mvx_moodboard_share`): the words of an export footer and the page of "What is on this
 * moodboard". Pure functions, so the words are tested without drawing. Never a price.
 */
export const FOOTER_BAND = 28;
export const AI_LABEL = scene.TATVA_AI_LABEL;
export const SIZE_SAMPLE = 'Sample size, not confirmed by the maker';
export const SIZE_CONFIRMED = 'Size confirmed by the maker';

const C = tokens.color;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** `DD MMM YYYY`, the day in India (5 h 30 min ahead of UTC), whatever the server's own zone is. */
export function footerDate(at: Date): string {
  const d = new Date(at.getTime() + 330 * 60_000);
  return `${String(d.getUTCDate()).padStart(2, '0')} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

/** The left, middle and right words of the footer band. The middle one is empty without a Tatva AI item. */
export function footerWords(o: { title: string; date: Date; hasAi: boolean }): {
  left: string;
  middle: string;
  right: string;
} {
  const title = o.title.replace(/\s+/g, ' ').trim().slice(0, 60) || 'Moodboard';
  return {
    left: `${title}, ${footerDate(o.date)}`,
    middle: o.hasAi ? AI_LABEL : '',
    right: 'Made on Tatva',
  };
}

export interface ListedProduct {
  name: string;
  maker: string | null;
  materials: string[];
  colours: string[];
  retired: boolean;
  provenance: 'demo_template' | 'manufacturer_confirmed' | null;
}

/** What one row of the item page says: the name, the facts, and the chip in words. */
export interface ItemRow {
  name: string;
  detail: string;
  chip: string;
}

const tidy = (s: string) => s.replace(/_/g, ' ');

const listed = (values: readonly string[]) => values.slice(0, 2).map(tidy).join(' and ');

/** `name by maker`, `material, colour`, and the size or "No longer available" in words. */
export function itemRows(items: readonly ListedProduct[]): ItemRow[] {
  return items.map((p) => ({
    name: p.maker ? `${p.name} by ${p.maker}` : p.name,
    detail: [listed(p.materials), listed(p.colours)].filter(Boolean).join(', '),
    chip: p.retired
      ? 'No longer available'
      : p.provenance === 'manufacturer_confirmed'
        ? SIZE_CONFIRMED
        : p.provenance === 'demo_template'
          ? SIZE_SAMPLE
          : '',
  }));
}

export type ExportSize = '4_3' | 'a4' | '9_16';
const ASPECT: Record<ExportSize, number> = { '4_3': 4 / 3, a4: 210 / 297, '9_16': 9 / 16 };

/** The long edge of a picture in a chosen shape (AC-6); "Extra sharp" doubles it. */
export const LONG_EDGE = 2400;

export interface SizedPage {
  /** The finished picture, footer included: exactly the chosen shape. */
  w: number;
  h: number;
  /** The footer's height; 0 without one. */
  band: number;
  /** How many pixels one canvas unit is drawn at. */
  k: number;
  left: number;
  top: number;
}

/** Where content of `cw` by `ch` canvas units sits on a page of the chosen shape. Never cropped. */
export function sizedPage(
  size: ExportSize,
  cw: number,
  ch: number,
  o: { footer: boolean; scale: 1 | 2 },
): SizedPage {
  const r = ASPECT[size];
  const long = LONG_EDGE * o.scale;
  const w = Math.round(r >= 1 ? long : long * r);
  const h = Math.round(r >= 1 ? long / r : long);
  const band = o.footer ? Math.max(24, Math.round(h * 0.025)) : 0;
  const k = Math.min(w / cw, (h - band) / ch);
  return {
    w,
    h,
    band,
    k,
    left: Math.max(0, Math.floor((w - cw * k) / 2)),
    top: Math.max(0, Math.floor((h - band - ch * k) / 2)),
  };
}

/** PDF page in points for a chosen shape (a long side of 842, as A4 landscape). */
export function pdfSizePoints(size: ExportSize): [number, number] {
  const r = ASPECT[size];
  return r >= 1 ? [842, Math.round(842 / r)] : [Math.round(842 * r), 842];
}

const xml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/**
 * The footer band of a PNG or JPG: an SVG strip `width` by `band`. The words shrink together when they
 * would meet, and the title is cut before the Tatva AI label ever is.
 */
export function footerSvg(
  width: number,
  band: number,
  words: ReturnType<typeof footerWords>,
): string {
  const pad = band * 0.5;
  // 0.56 em is a safe average glyph width for IBM Plex Sans (an estimate, on the wide side).
  const em = (t: string) => t.length * 0.56;
  const room = width - pad * 2;
  const total = em(words.left) + em(words.middle) + em(words.right) + 4;
  const size = Math.max(band * 0.3, Math.min(band * 0.42, room / total));
  const rest = room / size - em(words.middle) - em(words.right) - 4;
  const left =
    em(words.left) <= rest
      ? words.left
      : `${words.left.slice(0, Math.max(0, Math.floor(rest / 0.56) - 3)).trimEnd()}...`;
  const y = band * 0.64;
  const font = "font-family=\"'IBM Plex Sans','Helvetica Neue',Arial,sans-serif\"";
  const t = (x: number, anchor: string, text: string) =>
    text
      ? `<text x="${x}" y="${y}" ${font} font-size="${size}" fill="${C['ink-2']}" text-anchor="${anchor}">${xml(text)}</text>`
      : '';
  const right = width - pad;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${band}" viewBox="0 0 ${width} ${band}">` +
    `<rect width="${width}" height="${band}" fill="${C.white}"/>` +
    t(pad, 'start', left) +
    t(right - (em(words.right) + 2) * size, 'end', words.middle) +
    t(right, 'end', words.right) +
    '</svg>'
  );
}
