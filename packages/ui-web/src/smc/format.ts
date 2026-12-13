import type { CataloguePriceType, VerifiedPrice } from '@tatva/contracts';

/**
 * SMC-17: words and numbers for the price and band chips. Amounts are formatted by code from
 * integer paise (never typed into copy), in the Indian digit grouping, with the rupee sign.
 */
export function formatRupees(paise: number): string {
  const rupees = Math.round(paise / 100);
  return `₹${rupees.toLocaleString('en-IN')}`;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "2026-12-13" becomes "13 Dec 2026". An unreadable date is returned as given. */
export function formatAsOf(isoDate: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (!m) return isoDate;
  const month = MONTHS[Number(m[2]) - 1];
  return month ? `${Number(m[3])} ${month} ${m[1]}` : isoDate;
}

export const PRICE_TYPE_WORDS: Record<CataloguePriceType, string> = {
  mrp: 'MRP',
  list: 'list price',
  retailer_advertised: 'retailer price',
};

/** "₹12,400 (MRP), Hometown Living, as of 13 Dec 2026" (SMC-08 copy). */
export function verifiedPriceWords(p: VerifiedPrice): string {
  return `${formatRupees(p.amount_paise)} (${PRICE_TYPE_WORDS[p.price_type]}), ${p.source_label}, as of ${formatAsOf(p.as_of)}`;
}

/** A budget band as the screens receive it from the band code (SMC-10 owns the computation). */
export type BudgetBandView =
  | {
      state: 'shown';
      scope: 'room' | 'board';
      low_paise: number;
      high_paise: number;
      as_of: string;
      /** One line saying how the band was computed, from the band code. */
      basis: string;
    }
  | { state: 'pending'; scope: 'room' | 'board' }
  | { state: 'hidden'; scope: 'room' | 'board'; reason: string };

/** "Estimate ₹1,20,000 to ₹1,80,000, as of 13 Dec 2026": never a number without "Estimate". */
export function bandWords(b: Extract<BudgetBandView, { state: 'shown' }>): string {
  return `Estimate ${formatRupees(b.low_paise)} to ${formatRupees(b.high_paise)}, as of ${formatAsOf(b.as_of)}`;
}
