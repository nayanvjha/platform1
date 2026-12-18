import {
  DIRECTORY_BUDGET_LABEL,
  DIRECTORY_LANGUAGE_LABEL,
  DirectoryPincode,
  ProBudgetBand,
  WorkLanguage,
  type DirectoryCard,
} from '@tatva/contracts';
import { PROFESSIONAL_RATE_BASIS_LABEL } from '@tatva/core';

/**
 * HZ-06 on the web: the directory v2 filters live in the page URL (ids and codes only, never the
 * search text), so a filtered list can be shared and the back button keeps it. Anything malformed
 * in the URL is dropped rather than sent.
 */
export interface DirectoryParams {
  budget: ProBudgetBand | null;
  languages: WorkLanguage[];
  replies: 24 | 48 | null;
  pincode: string | null;
  cursor: string | null;
}

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
const many = (v: string | string[] | undefined) =>
  v === undefined ? [] : Array.isArray(v) ? v : [v];

export function directoryParams(
  raw: Record<string, string | string[] | undefined>,
): DirectoryParams {
  const budget = ProBudgetBand.safeParse(one(raw.budget));
  const languages = many(raw.lang)
    .map((l) => WorkLanguage.safeParse(l))
    .filter((r) => r.success)
    .map((r) => r.data);
  const replies = one(raw.replies);
  const pincode = DirectoryPincode.safeParse(one(raw.pincode));
  const cursor = one(raw.cursor);
  return {
    budget: budget.success ? budget.data : null,
    languages: [...new Set(languages)],
    replies: replies === '24' ? 24 : replies === '48' ? 48 : null,
    pincode: pincode.success ? pincode.data : null,
    cursor: cursor && cursor.length <= 1024 ? cursor : null,
  };
}

/** The `POST /professionals/directory` body for these params. */
export function directoryRequest(p: DirectoryParams, limit: number): Record<string, unknown> {
  return {
    limit,
    ...(p.budget ? { budget_band: p.budget } : {}),
    ...(p.languages.length ? { languages: p.languages } : {}),
    ...(p.replies ? { responds_within: p.replies } : {}),
    ...(p.pincode ? { pincode: p.pincode } : {}),
    ...(p.cursor ? { cursor: p.cursor } : {}),
  };
}

/** The same filters as a query string, for the "More" link (the cursor replaced). */
export function directoryQuery(p: DirectoryParams, cursor: string | null): string {
  const q = new URLSearchParams();
  if (p.budget) q.set('budget', p.budget);
  for (const l of p.languages) q.append('lang', l);
  if (p.replies) q.set('replies', String(p.replies));
  if (p.pincode) q.set('pincode', p.pincode);
  if (cursor) q.set('cursor', cursor);
  return q.toString();
}

export const activeFilterCount = (p: DirectoryParams) =>
  (p.budget ? 1 : 0) + (p.languages.length ? 1 : 0) + (p.replies ? 1 : 0) + (p.pincode ? 1 : 0);

export const BUDGET_OPTIONS = Object.entries(DIRECTORY_BUDGET_LABEL) as [ProBudgetBand, string][];
export const LANGUAGE_OPTIONS = Object.entries(DIRECTORY_LANGUAGE_LABEL) as [
  WorkLanguage,
  string,
][];

/** "From Rs <amount> per sq ft" from the card's lowest published typical price. */
export function priceLine(
  c: Pick<DirectoryCard, 'price_from_paise' | 'price_basis'>,
): string | null {
  if (c.price_from_paise === null) return null;
  const rupees = (c.price_from_paise / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 });
  const basis =
    c.price_basis && c.price_basis in PROFESSIONAL_RATE_BASIS_LABEL
      ? ` ${PROFESSIONAL_RATE_BASIS_LABEL[c.price_basis as keyof typeof PROFESSIONAL_RATE_BASIS_LABEL]}`
      : '';
  return `From Rs ${rupees}${basis}`;
}
