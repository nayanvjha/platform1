/**
 * MB-09 (`mvx_moodboard_share`): the words of an export footer and the page of "What is on this
 * moodboard". Pure functions, so the words are tested without drawing. Never a price.
 */
export const FOOTER_BAND = 28;
export const AI_LABEL = 'Tatva AI concept, not measured';
export const SIZE_SAMPLE = 'Sample size, not confirmed by the maker';
export const SIZE_CONFIRMED = 'Size confirmed by the maker';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** `DD MMM YYYY`, in UTC so a server's own zone never moves the day. */
export function footerDate(d: Date): string {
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

const tidy = (s: string) => s.replace(/_/g, ' ');

/** One line per product, `name by maker, material, colour, size chip`. Retired ones say so. */
export function itemLines(items: readonly ListedProduct[]): string[] {
  return items.map((p) => {
    const parts = [
      p.maker ? `${p.name} by ${p.maker}` : p.name,
      p.materials.slice(0, 2).map(tidy).join(' and '),
      p.colours.slice(0, 2).map(tidy).join(' and '),
      p.retired
        ? 'No longer available'
        : p.provenance === 'manufacturer_confirmed'
          ? SIZE_CONFIRMED
          : p.provenance === 'demo_template'
            ? SIZE_SAMPLE
            : '',
    ].filter(Boolean);
    return parts.join(', ');
  });
}

export type ExportSize = '4_3' | 'a4' | '9_16';
const ASPECT: Record<ExportSize, number> = { '4_3': 4 / 3, a4: 210 / 297, '9_16': 9 / 16 };

/** The smallest canvas of the chosen shape that holds the content, never cropping it. */
export function sizeBox(size: ExportSize, w: number, h: number): { w: number; h: number } {
  const r = ASPECT[size];
  const width = Math.max(w, Math.ceil(h * r));
  return { w: width, h: Math.max(h, Math.ceil(width / r)) };
}

/** PDF page in points for a chosen shape (a long side of 842, as A4 landscape). */
export function pdfSizePoints(size: ExportSize): [number, number] {
  const r = ASPECT[size];
  return r >= 1 ? [842, Math.round(842 / r)] : [Math.round(842 * r), 842];
}

const xml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** The footer band of a PNG or JPG: an SVG strip `width` wide and `FOOTER_BAND * scale` high. */
export function footerSvg(
  width: number,
  scale: number,
  words: ReturnType<typeof footerWords>,
): string {
  const band = FOOTER_BAND * scale;
  const size = 9 * scale;
  const y = band * 0.65;
  const font = "font-family=\"'IBM Plex Sans','Helvetica Neue',Arial,sans-serif\"";
  const t = (x: number, anchor: string, text: string) =>
    text
      ? `<text x="${x}" y="${y}" ${font} font-size="${size}" fill="#4d4a43" text-anchor="${anchor}">${xml(text)}</text>`
      : '';
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${band}" viewBox="0 0 ${width} ${band}">` +
    `<rect width="${width}" height="${band}" fill="#ffffff"/>` +
    t(14 * scale, 'start', words.left) +
    t(width / 2, 'middle', words.middle) +
    t(width - 14 * scale, 'end', words.right) +
    '</svg>'
  );
}
