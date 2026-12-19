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
