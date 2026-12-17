import type { CataloguePriceType, VerifiedPrice } from './catalogue';

/**
 * The one way Tatva writes money (R-07-money, 15 Dec 2026): "Rs 12,40,000", as the founder's brief
 * and the design references write it, never the rupee sign. A no-break space joins "Rs" to the
 * figure so a line never ends on "Rs". Every money formatter, on the web and the phone, starts
 * with this.
 */
export const RUPEES_PREFIX = 'Rs\u00a0';

/**
 * SMC-17: words and numbers (shared by the web and phone layers) for the price and band chips. Amounts are formatted by code from
 * integer paise (never typed into copy), in the Indian digit grouping, after `RUPEES_PREFIX`.
 */
export function formatRupees(paise: number): string {
  const rupees = Math.round(paise / 100);
  return `${RUPEES_PREFIX}${rupees.toLocaleString('en-IN')}`;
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

/** "Rs 12,400 (MRP), Hometown Living, as of 13 Dec 2026" (SMC-08 copy). */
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

/** "Estimate Rs 1,20,000 to Rs 1,80,000, as of 13 Dec 2026": never a number without "Estimate". */
export function bandWords(b: Extract<BudgetBandView, { state: 'shown' }>): string {
  return `Estimate ${formatRupees(b.low_paise)} to ${formatRupees(b.high_paise)}, as of ${formatAsOf(b.as_of)}`;
}

/**
 * SMC-17 label kinds (doc 19 section 2). Read from server fields only; a screen never decides a
 * label from what a picture looks like.
 */
export type ProvenanceKind =
  'real_project' | 'tatva_ai' | 'provider_ai' | 'licensed' | 'catalogue_item' | 'sample';

/** The server fields a label is read from. */
export interface ProvenanceFields {
  made_with_ai: boolean;
  /** The named third-party provider when the picture was made by one; null for Tatva AI. */
  ai_provider?: string | null;
  source_kind: 'real_project' | 'licensed' | 'catalogue' | 'sample' | 'tatva_owned';
}

export function provenanceKind(f: ProvenanceFields): ProvenanceKind {
  if (f.made_with_ai) return f.ai_provider ? 'provider_ai' : 'tatva_ai';
  if (f.source_kind === 'sample') return 'sample';
  if (f.source_kind === 'catalogue') return 'catalogue_item';
  if (f.source_kind === 'licensed') return 'licensed';
  if (f.source_kind === 'real_project') return 'real_project';
  return 'licensed';
}

export function labelWords(kind: ProvenanceKind, provider?: string | null): string {
  switch (kind) {
    case 'real_project':
      return 'Real project';
    case 'tatva_ai':
      return 'Made with Tatva AI';
    case 'provider_ai':
      return `Made with ${provider ?? 'another provider'}`;
    case 'licensed':
      return 'Licensed';
    case 'catalogue_item':
      return 'Catalogue item';
    case 'sample':
      return 'Sample';
  }
}
