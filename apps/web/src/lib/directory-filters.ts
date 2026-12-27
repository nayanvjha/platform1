import {
  CitySlug,
  DIRECTORY_BUDGET_LABEL,
  DIRECTORY_LANGUAGE_LABEL,
  DirectoryPincode,
  ProBudgetBand,
  REVIEW_RATING_MIN_COUNT,
  WorkLanguage,
  type DirectoryCard,
  type DirectoryFilterKey,
} from '@tatva/contracts';
import { PROFESSIONAL_RATE_BASIS_LABEL } from '@tatva/core';

/**
 * HZ-06 on the web: the directory v2 filters live in the page URL (ids and codes only, never the
 * search text), so a filtered list can be shared and the back button keeps it. Anything malformed
 * in the URL is dropped rather than sent. The pincode is never in the URL, in or out: it is held in
 * a session cookie and sent in the POST body.
 */
export const PINCODE_COOKIE = 'tatva_dir_pincode';

/** A query string or submitted form, in the shape Next gives a page's search params. */
export function rawFrom(source: {
  keys(): IterableIterator<string>;
  getAll(name: string): unknown[];
}): Record<string, string[]> {
  return Object.fromEntries(
    [...source.keys()].map((k) => [k, source.getAll(k).filter((v) => typeof v === 'string')]),
  );
}
export interface DirectoryParams {
  budget: ProBudgetBand | null;
  languages: WorkLanguage[];
  replies: 24 | 48 | null;
  pincode: string | null;
  cursor: string | null;
  /** Trade and area slugs, style ids (at most 3), and the rating filter. */
  trade: string | null;
  area: string | null;
  styles: string[];
  rating: 3 | 4 | 4.5 | null;
  includeNew: boolean;
  /**
   * INT-01 FR-6: the project the search was opened from, the city it is limited to, and whether the
   * person took that city away (`city=any`), so the project's own city is not chosen again.
   */
  project: string | null;
  city: string | null;
  anyCity: boolean;
}

const SLUG = /^[a-z0-9-]{1,80}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const slug = (v: string | undefined) => (v && SLUG.test(v) ? v : null);
const RATING: Record<string, 3 | 4 | 4.5> = { '3': 3, '4': 4, '4.5': 4.5 };

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
const many = (v: string | string[] | undefined) =>
  v === undefined ? [] : Array.isArray(v) ? v : [v];

export function directoryParams(
  raw: Record<string, string | string[] | undefined>,
  heldPincode?: string | null,
): DirectoryParams {
  const budget = ProBudgetBand.safeParse(one(raw.budget));
  const languages = many(raw.lang)
    .map((l) => WorkLanguage.safeParse(l))
    .filter((r) => r.success)
    .map((r) => r.data);
  const replies = one(raw.replies);
  const pincode = DirectoryPincode.safeParse(heldPincode ?? undefined);
  const cursor = one(raw.cursor);
  const city = CitySlug.safeParse(one(raw.city));
  const anyCity = one(raw.city) === 'any';
  const project = one(raw.project);
  return {
    budget: budget.success ? budget.data : null,
    languages: [...new Set(languages)],
    replies: replies === '24' ? 24 : replies === '48' ? 48 : null,
    pincode: pincode.success ? pincode.data : null,
    cursor: cursor && cursor.length <= 1024 ? cursor : null,
    trade: slug(one(raw.trade)),
    area: slug(one(raw.area)),
    styles: [...new Set(many(raw.style).filter((s) => UUID.test(s)))].slice(0, 3),
    rating: RATING[one(raw.rating) ?? ''] ?? null,
    includeNew: one(raw.new) === '1',
    project: project && UUID.test(project) ? project : null,
    city: city.success && !anyCity ? city.data : null,
    anyCity,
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
    ...(p.trade ? { category: p.trade } : {}),
    ...(p.area ? { locality: [p.area] } : {}),
    ...(p.city ? { city: p.city } : {}),
    ...(p.styles.length ? { style_ids: p.styles } : {}),
    ...(p.rating ? { min_rating: p.rating } : {}),
    ...(p.rating && p.includeNew ? { include_new: true } : {}),
    ...(p.cursor ? { cursor: p.cursor } : {}),
  };
}

/** The same filters as a query string, for the "More" link (the cursor replaced). */
export function directoryQuery(p: DirectoryParams, cursor: string | null): string {
  const q = new URLSearchParams();
  if (p.budget) q.set('budget', p.budget);
  for (const l of p.languages) q.append('lang', l);
  if (p.replies) q.set('replies', String(p.replies));
  if (p.trade) q.set('trade', p.trade);
  if (p.area) q.set('area', p.area);
  for (const s of p.styles) q.append('style', s);
  if (p.rating) q.set('rating', String(p.rating));
  if (p.rating && p.includeNew) q.set('new', '1');
  if (p.project) q.set('project', p.project);
  if (p.city) q.set('city', p.city);
  else if (p.anyCity) q.set('city', 'any');
  if (cursor) q.set('cursor', cursor);
  return q.toString();
}

export const activeFilterCount = (p: DirectoryParams) =>
  (p.budget ? 1 : 0) +
  (p.languages.length ? 1 : 0) +
  (p.replies ? 1 : 0) +
  (p.pincode ? 1 : 0) +
  (p.trade ? 1 : 0) +
  (p.area ? 1 : 0) +
  (p.city ? 1 : 0) +
  (p.styles.length ? 1 : 0) +
  (p.rating ? 1 : 0);

const WITHOUT: Record<DirectoryFilterKey, Partial<DirectoryParams>> = {
  category: { trade: null },
  locality: { area: null },
  years_min: {},
  budget_band: { budget: null },
  languages: { languages: [] },
  style_ids: { styles: [] },
  min_rating: { rating: null, includeNew: false },
  responds_within: { replies: null },
  pincode: { pincode: null },
  city: { city: null, anyCity: true },
};

/** The link that removes one filter, offered when nothing matches. */
export const withoutQuery = (p: DirectoryParams, key: DirectoryFilterKey) =>
  directoryQuery({ ...p, ...WITHOUT[key] }, null);

/** "Clear filters": every filter goes, the project the search was opened from stays. */
export const clearedQuery = (p: DirectoryParams) =>
  directoryQuery({ ...directoryParams({}), project: p.project, anyCity: p.project !== null }, null);

export const FILTER_WORDS: Record<DirectoryFilterKey, string> = {
  category: 'trade',
  locality: 'area',
  years_min: 'experience',
  budget_band: 'budget',
  languages: 'language',
  style_ids: 'style',
  min_rating: 'rating',
  responds_within: 'reply time',
  pincode: 'pincode',
  city: 'city',
};

/**
 * HZ-05 FR-6: "4.6 (12 reviews)" from 3 reviews, "New on Tatva" below that; nothing while reviews
 * are off (the count is then null) or on an answer that carries no count.
 */
export function ratingLine(
  c: Partial<Pick<DirectoryCard, 'rating_avg' | 'review_count'>>,
): string | null {
  if (c.review_count == null) return null;
  if (c.rating_avg == null || c.review_count < REVIEW_RATING_MIN_COUNT) return 'New on Tatva';
  return `${c.rating_avg.toFixed(1)} (${c.review_count} reviews)`;
}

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
