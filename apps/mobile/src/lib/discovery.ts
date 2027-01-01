import {
  CategoryList,
  CityList,
  CitySlug,
  DirectoryCard,
  DirectoryList,
  DISCOVERY_PAGE,
  hasDigitRun,
  HomeContinue,
  HomeFeed,
  HomeownerProfile,
  LocalityList,
  normaliseSearchText,
  PortfolioProjectPublic,
  ProfessionalCount,
  ProfessionalList,
  ProfessionalProfile,
  type Category,
  type DiscoveryMeta,
  type DirectoryFilterKey,
  type DirectoryMeta,
  type DirectoryMinRating,
  type DirectoryRespondsWithin,
  type Locality,
  type ProBudgetBand,
  type ProfessionalCard,
  SavedSearchQuery,
  type WorkLanguage,
} from '@tatva/contracts';
import { useCallback, useEffect, useRef, useState } from 'react';
import { z, type ZodType } from 'zod';
import { useOnReconnect } from './connection';
import { api, ApiError, NetworkError } from './api';
import { currentFeatures, featureOn } from './features';
import { revisionNow, useLiveReread } from './live-marketplace';
import { dropCache, readCache, writeCache } from './offline-cache';

/**
 * The app's discovery data layer (P8 phase 3.6, T27): the list and search reads, the live filter
 * count, listed trades and localities, and the error kinds H-30 and H-31 draw. Search text only
 * ever travels in a POST body (MVP-D-077); it is never in a route, a URL or the offline cache.
 */

export type Experience = 3 | 5 | 10 | null;

export interface Filters {
  categoryId: string | null;
  localityIds: string[];
  minYears: Experience;
  /** HZ-06 directory v2 (only sent while `mvx_directory_v2` is on): hard filters that exclude. */
  budgetBand?: ProBudgetBand | null;
  languages?: WorkLanguage[];
  respondsWithin?: DirectoryRespondsWithin | null;
  pincode?: string | null;
  styleIds?: string[];
  minRating?: DirectoryMinRating | null;
  /** With `minRating`: keep professionals with fewer than 3 reviews too. */
  includeNew?: boolean;
  matchSaved?: boolean;
  /** INT-01 FR-6: a city's slug, taken from the project the search was opened from. */
  city?: string | null;
}

export const NO_FILTERS: Filters = { categoryId: null, localityIds: [], minYears: null };

/** HZ-06: the directory v2 route answers while its switch is on; the older routes otherwise. */
export const directoryOn = () => featureOn(currentFeatures(), 'mvx_directory_v2');

/** The number of filter groups in use: trade, area, experience ("Filters, 3 active"). */
export function filterGroups(f: Filters): number {
  return (
    (f.categoryId ? 1 : 0) +
    (f.localityIds.length > 0 ? 1 : 0) +
    (f.minYears ? 1 : 0) +
    (f.budgetBand ? 1 : 0) +
    ((f.languages?.length ?? 0) > 0 ? 1 : 0) +
    (f.respondsWithin ? 1 : 0) +
    (f.pincode ? 1 : 0) +
    ((f.styleIds?.length ?? 0) > 0 ? 1 : 0) +
    (f.minRating ? 1 : 0) +
    (f.city ? 1 : 0)
  );
}

export function sameFilters(a: Filters, b: Filters): boolean {
  const langs = (f: Filters) => (f.languages ?? []).join(',');
  return (
    a.categoryId === b.categoryId &&
    a.minYears === b.minYears &&
    a.localityIds.length === b.localityIds.length &&
    a.localityIds.every((id, i) => id === b.localityIds[i]) &&
    (a.budgetBand ?? null) === (b.budgetBand ?? null) &&
    langs(a) === langs(b) &&
    (a.respondsWithin ?? null) === (b.respondsWithin ?? null) &&
    (a.pincode ?? null) === (b.pincode ?? null) &&
    (a.styleIds ?? []).join(',') === (b.styleIds ?? []).join(',') &&
    (a.minRating ?? null) === (b.minRating ?? null) &&
    !!a.includeNew === !!b.includeNew &&
    !!a.matchSaved === !!b.matchSaved &&
    (a.city ?? null) === (b.city ?? null)
  );
}

/** `POST /professionals/directory` (HZ-06). The text travels only in this body, as with search. */
export function directoryBody(
  text: string | null,
  f: Filters,
  opts: { cursor?: string; countOnly?: boolean; limit?: number } = {},
): Record<string, unknown> {
  return {
    ...(text ? { q: text } : {}),
    ...(f.categoryId ? { category: f.categoryId } : {}),
    ...(f.localityIds.length ? { locality: f.localityIds } : {}),
    ...(f.minYears ? { years_min: f.minYears } : {}),
    ...(f.budgetBand ? { budget_band: f.budgetBand } : {}),
    ...(f.languages?.length ? { languages: f.languages } : {}),
    ...(f.respondsWithin ? { responds_within: f.respondsWithin } : {}),
    ...(f.pincode ? { pincode: f.pincode } : {}),
    ...(f.styleIds?.length ? { style_ids: f.styleIds } : {}),
    ...(f.minRating ? { min_rating: f.minRating } : {}),
    ...(f.minRating && f.includeNew ? { include_new: true } : {}),
    ...(f.matchSaved ? { match_saved: true } : {}),
    ...(f.city ? { city: f.city } : {}),
    ...(opts.countOnly ? { count_only: true } : {}),
    ...(opts.cursor ? { cursor: opts.cursor } : {}),
    ...(opts.limit ? { limit: opts.limit } : {}),
  };
}

/**
 * A directory page in the list shape the screens already draw. The cards keep their extra facts
 * (why, price, reply time, badges); the published ordering text gains one line per filter.
 */
/** A saved search (the directory vocabulary) as the screen's filters. */
export function fromSavedQuery(q: SavedSearchQuery): Filters {
  return {
    ...NO_FILTERS,
    categoryId: q.category ?? null,
    localityIds: q.locality ?? [],
    minYears: q.years_min ?? null,
    budgetBand: q.budget_band ?? null,
    languages: q.languages ?? [],
    styleIds: q.style_ids ?? [],
    minRating: q.min_rating ?? null,
    includeNew: q.include_new ?? false,
    matchSaved: q.match_saved ?? false,
    respondsWithin: q.responds_within ?? null,
    pincode: q.pincode ?? null,
  };
}

export type DirectoryExtras = Pick<DirectoryMeta, 'relax' | 'rating_filter' | 'match_saved'>;
const extras = new WeakMap<object, DirectoryExtras>();
/** What only the directory says about a first page (removal counts, whether to offer rating). */
export const directoryExtras = (meta: DiscoveryMeta | null): DirectoryExtras | null =>
  (meta && extras.get(meta)) ?? null;

export const FILTER_WORDS: Record<DirectoryFilterKey, string> = {
  category: 'Trade',
  locality: 'Area',
  years_min: 'Experience',
  budget_band: 'Budget',
  languages: 'Language',
  style_ids: 'Style',
  min_rating: 'Rating',
  responds_within: 'Replies',
  pincode: 'Pincode',
  city: 'City',
};

/** The filters with one directory filter removed (the empty state's offer). */
export function withoutFilter(f: Filters, key: DirectoryFilterKey): Filters {
  const gone: Record<DirectoryFilterKey, Partial<Filters>> = {
    category: { categoryId: null },
    locality: { localityIds: [] },
    years_min: { minYears: null },
    budget_band: { budgetBand: null },
    languages: { languages: [] },
    style_ids: { styleIds: [] },
    min_rating: { minRating: null, includeNew: false },
    responds_within: { respondsWithin: null },
    pincode: { pincode: null },
    city: { city: null },
  };
  return { ...f, ...gone[key] };
}

/** An offline copy may be a directory page, whose cards carry more than the list's. */
const CachedList = z.union([
  ProfessionalList,
  z
    .object({
      data: z.array(DirectoryCard),
      next_cursor: z.string().nullable(),
      meta: ProfessionalList.shape.meta,
    })
    .strict(),
]) as unknown as ZodType<ProfessionalList>;

// Filters chosen on the home sheet, handed to the results screen without a route parameter (a
// pincode never goes into a route).
let handed: Filters | null = null;
export const handOffFilters = (f: Filters) => {
  handed = f;
};
export const takeHandedFilters = (): Filters | null => {
  const f = handed;
  handed = null;
  return f;
};

function fromDirectory(d: DirectoryList): ProfessionalList {
  const list: ProfessionalList = {
    data: d.data,
    next_cursor: d.next_cursor,
    meta: d.meta
      ? {
          // The no-payment line stays last, where the sheet emphasises it.
          ordering_explained: [...d.meta.filter_lines, d.meta.ordering_explained].join('\n'),
          result_count: d.meta.result_count,
          match: {
            matched_kind: 'none',
            matched_category_id: null,
            matched_service_id: null,
            matched_locality_id: null,
          },
          suggestions: null,
        }
      : null,
  };
  if (d.meta && list.meta)
    extras.set(list.meta, {
      relax: d.meta.relax,
      rating_filter: d.meta.rating_filter,
      match_saved: d.meta.match_saved,
    });
  return list;
}

const directoryRead = (
  text: string | null,
  f: Filters,
  cursor?: string,
  screenId?: string,
  background?: boolean,
  limit?: number,
) =>
  api
    .request('/professionals/directory', {
      method: 'POST',
      body: directoryBody(text, f, { cursor, limit }),
      schema: DirectoryList,
      screenId,
      background,
    })
    .then(fromDirectory);

/** `GET /professionals` with structured filters only (ids are not personal and may be in a URL). */
export function listPath(
  f: Filters,
  opts: { cursor?: string; countOnly?: boolean; limit?: number } = {},
): string {
  const q = new URLSearchParams();
  if (f.categoryId) q.append('category', f.categoryId);
  for (const id of f.localityIds) q.append('locality', id);
  if (f.minYears) q.append('years_min', String(f.minYears));
  if (opts.countOnly) q.append('count_only', 'true');
  if (opts.cursor) q.append('cursor', opts.cursor);
  if (opts.limit) q.append('limit', String(opts.limit));
  const s = q.toString();
  return s ? `/professionals?${s}` : '/professionals';
}

export function searchBody(
  text: string,
  f: Filters,
  opts: { cursor?: string; countOnly?: boolean; limit?: number } = {},
): Record<string, unknown> {
  return {
    q: text,
    ...(f.categoryId ? { category: f.categoryId } : {}),
    ...(f.localityIds.length ? { locality: f.localityIds } : {}),
    ...(f.minYears ? { years_min: f.minYears } : {}),
    ...(opts.countOnly ? { count_only: true } : {}),
    ...(opts.cursor ? { cursor: opts.cursor } : {}),
    ...(opts.limit ? { limit: opts.limit } : {}),
  };
}

export const discoveryApi = {
  list: async (
    f: Filters,
    cursor?: string,
    screenId?: string,
    background?: boolean,
    limit?: number,
  ) =>
    directoryOn()
      ? directoryRead(null, f, cursor, screenId, background, limit)
      : api.request(listPath(f, { cursor, limit }), {
          schema: ProfessionalList,
          screenId,
          background,
        }),
  search: async (
    text: string,
    f: Filters,
    cursor?: string,
    screenId?: string,
    background?: boolean,
    limit?: number,
  ) =>
    directoryOn()
      ? directoryRead(text, f, cursor, screenId, background, limit)
      : api.request('/professionals/search', {
          method: 'POST',
          body: searchBody(text, f, { cursor, limit }),
          schema: ProfessionalList,
          screenId,
          background,
        }),
  count: async (f: Filters, text: string | null) =>
    directoryOn()
      ? api.request('/professionals/directory', {
          method: 'POST',
          body: directoryBody(text, f, { countOnly: true }),
          schema: ProfessionalCount,
        })
      : text
        ? api.request('/professionals/search', {
            method: 'POST',
            body: searchBody(text, f, { countOnly: true }),
            schema: ProfessionalCount,
          })
        : api.request(listPath(f, { countOnly: true }), { schema: ProfessionalCount }),
  /** Only trades with somebody visible (D-P8-07): a trade is never drawn disabled. */
  trades: async () =>
    api.request('/taxonomy/categories?listed=true', { schema: CategoryList }).then((r) => r.data),
  /** Gurugram's areas; with a city (SMC-07), that city's. */
  localities: async (city?: string) =>
    api
      .request(city ? `/locations?city=${encodeURIComponent(city)}` : '/locations', {
        schema: LocalityList,
      })
      .then((r) => r.data),
  /** SMC-07: cities with Ideas on show; empty while the city filter is switched off. */
  cities: async () => api.request('/taxonomy/cities', { schema: CityList }).then((r) => r.data),
  profile: async (slug: string, screenId?: string) =>
    api.request(`/professionals/${encodeURIComponent(slug)}`, {
      schema: ProfessionalProfile,
      screenId,
    }),
  project: async (id: string, screenId?: string) =>
    api.request(`/portfolio-projects/${encodeURIComponent(id)}`, {
      schema: PortfolioProjectPublic,
      screenId,
    }),
  /** H-10 (homeowners only): listed trades and up to 10 cards near the saved area (D-P8-41). */
  home: async () => api.request('/home', { schema: HomeFeed, screenId: 'H-10' }),
  /** H-11 continue sources, each ok, failed or off (A1, D-A1-01). */
  homeContinue: async () =>
    api.request('/home/continue', { schema: HomeContinue, screenId: 'H-11' }),
  homeArea: async () =>
    api.request('/me/homeowner-profile', { schema: HomeownerProfile }).then((r) => r.locality),
};

// ---------------------------------------------------------------------------------------------
// The search field (H-31 field states 3, 5, 6)

export const SEARCH_MAX = 80; // the field stops at 80; the API accepts 100 (D-P8-14)

export type FieldNote = 'short' | 'too_long' | 'digits' | null;

/** What the field says under itself, and whether the text can be sent. */
export function fieldState(raw: string): { note: FieldNote; sendable: boolean } {
  const text = normaliseSearchText(raw);
  if (hasDigitRun(text)) return { note: 'digits', sendable: false };
  if (text.length === 1) return { note: 'short', sendable: false };
  if (raw.length >= SEARCH_MAX) return { note: 'too_long', sendable: text.length >= 2 };
  return { note: null, sendable: text.length >= 2 };
}

// ---------------------------------------------------------------------------------------------
// Errors as the screens draw them

export type Problem =
  | { kind: 'offline' }
  | { kind: 'rate_limited'; seconds: number }
  | { kind: 'invalid_filter'; fields: ('category' | 'locality')[] }
  | { kind: 'failed' };

export function problemOf(err: unknown): Problem {
  if (err instanceof NetworkError) return err.timedOut ? { kind: 'failed' } : { kind: 'offline' };
  if (err instanceof ApiError && err.code === 'RATE_LIMITED') {
    const s = err.details.retry_after_s;
    return { kind: 'rate_limited', seconds: typeof s === 'number' && s > 0 ? Math.ceil(s) : 60 };
  }
  if (err instanceof ApiError && err.code === 'VALIDATION_FAILED') {
    const fields = Array.isArray(err.details.fields) ? err.details.fields : [];
    const unknown = fields
      .map((f) => (f as { rule?: unknown }).rule)
      .flatMap((r) =>
        r === 'unknown_category'
          ? ['category' as const]
          : r === 'unknown_locality'
            ? ['locality' as const]
            : [],
      );
    if (unknown.length > 0) return { kind: 'invalid_filter', fields: unknown };
  }
  return { kind: 'failed' };
}

/** Removes the filters the API did not recognise ("Some filters weren't valid and were cleared."). */
export function withoutInvalid(f: Filters, fields: readonly ('category' | 'locality')[]): Filters {
  return {
    ...f,
    categoryId: fields.includes('category') ? null : f.categoryId,
    localityIds: fields.includes('locality') ? [] : f.localityIds,
  };
}

// ---------------------------------------------------------------------------------------------
// Results (H-30 list and H-31)

/** `text` null reads `GET /professionals`; a text runs `POST /professionals/search`. */
export interface Source {
  text: string | null;
  filters: Filters;
}

const sourceKey = (s: Source | null) => (s ? JSON.stringify([s.text, s.filters]) : '');

/** The source back from its key, so effects depend on one string and never read stale props. */
function sourceOf(key: string): Source | null {
  if (!key) return null;
  const [text, filters] = JSON.parse(key) as [string | null, Filters];
  return { text, filters };
}

/** By what is asked for, so the same filters written another way find the same copy. */
const cacheKey = (f: Filters) => `list:${JSON.stringify(directoryBody(null, f))}`;

const LAST_RESULTS = 'last-results';
/** A saved search has no city; the last results keep the one they were read with. */
const LastQuery = SavedSearchQuery.extend({ city: CitySlug.optional() });
/** The filters of the last results this phone kept, for H-31 opened again with no connection. */
export const lastResultsFilters = (): Promise<Filters | null> =>
  readCache(LAST_RESULTS, LastQuery).then((c) => {
    if (!c) return null;
    const { city, ...query } = c.value;
    return { ...fromSavedQuery(query), ...(city ? { city } : {}) };
  });

let lastOrdering: string | null = null;
/** The ordering text from the last list (H-33's "How results are ordered" opens it). */
export function lastOrderingText(): string | null {
  return lastOrdering;
}

export interface Results {
  items: ProfessionalCard[] | null;
  /** First-page meta: count, ordering text, match, suggestions. */
  meta: DiscoveryMeta | null;
  nextCursor: string | null;
  /** loading: nothing to show yet; ready: items shown (maybe stale); failed: nothing to keep. */
  status: 'idle' | 'loading' | 'ready' | 'failed';
  /** A request is running for the current source while earlier items stay. */
  searching: boolean;
  refreshing: boolean;
  problem: Problem | null;
  /** Seconds left while rate limited, else 0. */
  waitSeconds: number;
  /** When the cards on screen were loaded (from the offline copy: when it was saved). */
  loadedAt: string | null;
  fromCache: boolean;
  more: 'idle' | 'loading' | 'failed';
  loadMore: () => void;
  retry: () => void;
  refresh: () => void;
}

interface Page {
  items: ProfessionalCard[];
  meta: DiscoveryMeta | null;
  nextCursor: string | null;
  loadedAt: string;
  fromCache: boolean;
}

/**
 * Pages for one source. A new source keeps the earlier cards on screen while it loads (H-31
 * "Searching"); a stale answer is ignored. Offline with nothing loaded, a list (never a search)
 * falls back to its offline copy. While the screen is in front the pages follow the marketplace: when
 * it changes, the pages already loaded are read again and replaced in one step, with no spinner and
 * no error of their own.
 */
export function useResults(
  source: Source | null,
  /** `cache` keeps an offline copy of a list; `last` also remembers it as the last results. */
  opts: { screenId: string; cache?: boolean; last?: boolean },
): Results {
  const { screenId, cache = false, last = false } = opts;
  const key = sourceKey(source);
  const [attempt, setAttempt] = useState(0);
  const token = `${attempt}#${key}`;
  const [page, setPage] = useState<Page | null>(null);
  const [settled, setSettled] = useState<{ token: string; problem: Problem | null } | null>(null);
  const [moreState, setMoreState] = useState<{ token: string; state: 'loading' | 'failed' } | null>(
    null,
  );
  const [refreshToken, setRefreshToken] = useState<string | null>(null);
  const [limitedUntil, setLimitedUntil] = useState(0);
  const [now, setNow] = useState(0);
  const seq = useRef(0);
  /** The pages on screen, and whether an ordinary read or "load more" is running. */
  const loaded = useRef({ pages: 0, reading: false, more: 0 });

  const fetchPage = useCallback(
    (s: Source, cursor?: string, background?: boolean, limit?: number) =>
      s.text
        ? discoveryApi.search(s.text, s.filters, cursor, screenId, background, limit)
        : discoveryApi.list(s.filters, cursor, screenId, background, limit),
    [screenId],
  );

  const limited = useCallback((p: Problem) => {
    if (p.kind !== 'rate_limited') return;
    const t = Date.now();
    setLimitedUntil(t + p.seconds * 1000);
    setNow(t);
  }, []);

  const reread = useCallback(async () => {
    const s = sourceOf(key);
    const { pages, reading, more: moreBefore } = loaded.current;
    if (!s || reading) return false;
    const my = seq.current;
    // As many as are on screen, in the largest pages the server gives: two reads replace five.
    const want = Math.max(pages, 1) * DISCOVERY_PAGE.default;
    const size = (have: number) =>
      want === DISCOVERY_PAGE.default ? undefined : Math.min(want - have, DISCOVERY_PAGE.max);
    const first = await fetchPage(s, undefined, true, size(0));
    const items = [...first.data];
    let nextCursor = first.next_cursor;
    for (let have = DISCOVERY_PAGE.max; nextCursor && have < want; have += DISCOVERY_PAGE.max) {
      const next = await fetchPage(s, nextCursor, true, size(have));
      items.push(...next.data);
      nextCursor = next.next_cursor;
    }
    // A new source, a refresh or "load more" in the meantime wins; the next check tries again.
    if (my !== seq.current || loaded.current.more !== moreBefore) return false;
    loaded.current.pages = Math.max(pages, 1);
    setPage({
      items,
      meta: first.meta,
      nextCursor,
      loadedAt: new Date().toISOString(),
      fromCache: false,
    });
    setSettled({ token: `${attempt}#${key}`, problem: null });
    if (cache && !s.text) writeCache(cacheKey(s.filters), first);
    return true;
  }, [key, attempt, cache, fetchPage]);
  const markRead = useLiveReread(source !== null, reread);

  useEffect(() => {
    const s = sourceOf(key);
    if (!s) return;
    const my = ++seq.current;
    const here = `${attempt}#${key}`;
    const at = revisionNow();
    loaded.current.reading = true;
    fetchPage(s)
      .then((res) => {
        if (my !== seq.current) return;
        loaded.current = { pages: 1, reading: false, more: 0 };
        markRead(at);
        setPage({
          items: res.data,
          meta: res.meta,
          nextCursor: res.next_cursor,
          loadedAt: new Date().toISOString(),
          fromCache: false,
        });
        setSettled({ token: here, problem: null });
        if (res.meta?.ordering_explained) lastOrdering = res.meta.ordering_explained;
        if (cache && !s.text) {
          writeCache(cacheKey(s.filters), res);
          if (last) writeCache(LAST_RESULTS, directoryBody(null, s.filters));
        }
      })
      .catch(async (err: unknown) => {
        if (my !== seq.current) return;
        loaded.current.reading = false;
        const p = problemOf(err);
        limited(p);
        if (p.kind === 'offline' && cache && !s.text) {
          const copy = await readCache(cacheKey(s.filters), CachedList);
          if (my !== seq.current) return;
          if (copy)
            setPage(
              (prev) =>
                prev ?? {
                  items: copy.value.data,
                  meta: copy.value.meta,
                  nextCursor: null,
                  loadedAt: copy.savedAt,
                  fromCache: true,
                },
            );
        }
        setSettled({ token: here, problem: p });
      });
  }, [key, attempt, cache, last, fetchPage, limited, markRead]);

  // The rate-limit wait counts down once a second.
  useEffect(() => {
    if (limitedUntil <= now) return;
    const t = setTimeout(() => setNow(Date.now()), 1000);
    return () => clearTimeout(t);
  }, [limitedUntil, now]);
  const waitSeconds = Math.max(0, Math.ceil((limitedUntil - now) / 1000));

  const current = settled?.token === token ? settled : null;
  const searching = source !== null && current === null;
  const raw = current?.problem ?? null;
  const problem =
    raw?.kind === 'rate_limited' && waitSeconds === 0
      ? null
      : (raw ?? (waitSeconds > 0 ? { kind: 'rate_limited' as const, seconds: waitSeconds } : null));
  const status: Results['status'] = !source
    ? 'idle'
    : page
      ? 'ready'
      : current?.problem
        ? 'failed'
        : 'loading';
  const more = moreState?.token === token ? moreState.state : 'idle';

  const loadMore = useCallback(() => {
    const s = sourceOf(key);
    const cursor = page?.nextCursor;
    if (!s || !cursor || more === 'loading') return;
    const my = seq.current;
    loaded.current.more += 1;
    setMoreState({ token, state: 'loading' });
    fetchPage(s, cursor)
      .then((res) => {
        if (my !== seq.current) return;
        loaded.current.pages += 1;
        loaded.current.more += 1;
        setPage((prev) =>
          prev
            ? { ...prev, items: [...prev.items, ...res.data], nextCursor: res.next_cursor }
            : prev,
        );
        setMoreState(null);
      })
      .catch((err: unknown) => {
        if (my !== seq.current) return;
        limited(problemOf(err));
        setMoreState({ token, state: 'failed' });
      });
  }, [key, token, page, more, fetchPage, limited]);

  const retry = useCallback(() => setAttempt((a) => a + 1), []);
  const refresh = useCallback(() => {
    setRefreshToken(`${attempt + 1}#${key}`);
    setAttempt((a) => a + 1);
  }, [attempt, key]);

  return {
    items: page?.items ?? null,
    meta: page?.meta ?? null,
    nextCursor: page?.nextCursor ?? null,
    status,
    searching,
    refreshing: searching && refreshToken === token,
    problem,
    waitSeconds,
    loadedAt: page?.loadedAt ?? null,
    fromCache: page?.fromCache ?? false,
    more,
    loadMore,
    retry,
    refresh,
  };
}

// ---------------------------------------------------------------------------------------------
// Live count in the filter sheet (H-31, DISCOVERY-003)

export const COUNT_DEBOUNCE_MS = 300; // D-P8-16

export type LiveCount =
  | { state: 'counting' }
  | { state: 'ready'; total: number }
  | { state: 'failed' }
  | { state: 'offline' };

/** Debounced 300 ms; a newer draft replaces an answer still on its way. */
export function useLiveCount(
  open: boolean,
  draft: Filters,
  text: string | null,
  offline: boolean,
): LiveCount {
  const key = sourceKey({ text, filters: draft });
  const [result, setResult] = useState<{ key: string; count: LiveCount } | null>(null);
  useEffect(() => {
    if (!open || offline) return;
    const s = sourceOf(key)!;
    let active = true;
    const t = setTimeout(() => {
      discoveryApi
        .count(s.filters, s.text)
        .then((r) => active && setResult({ key, count: { state: 'ready', total: r.count } }))
        .catch(() => active && setResult({ key, count: { state: 'failed' } }));
    }, COUNT_DEBOUNCE_MS);
    return () => {
      active = false;
      clearTimeout(t);
    };
  }, [open, key, offline]);
  if (offline) return { state: 'offline' };
  return result?.key === key ? result.count : { state: 'counting' };
}

// ---------------------------------------------------------------------------------------------
// Trades, localities and the homeowner's saved area

let tradesCache: Category[] | null = null;
let localitiesCache: Locality[] | null = null;

function useLoaded<T>(
  load: () => Promise<T>,
  cached: () => T | null,
  keep: (v: T) => void,
  live = false,
) {
  const [value, setValue] = useState<T | null>(cached);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  /** Reads are numbered as they start: an answer older than the one shown is dropped. */
  const started = useRef(0);
  const shownRead = useRef(0);
  const markRead = useLiveReread(live, async () => {
    const my = ++started.current;
    const v = await load();
    if (my < shownRead.current) return false;
    shownRead.current = my;
    keep(v);
    setValue(v);
    setFailed(false);
    return true;
  });
  useEffect(() => {
    let active = true;
    const at = revisionNow();
    const my = ++started.current;
    load()
      .then((v) => {
        if (my < shownRead.current) return;
        shownRead.current = my;
        keep(v);
        if (active) {
          markRead(at);
          setValue(v);
          setFailed(false);
        }
      })
      .catch(() => active && my > shownRead.current && setFailed(true));
    return () => {
      active = false;
    };
    // load, cached and keep are module functions, stable for the app's life.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt]);
  const retry = useCallback(() => {
    setFailed(false);
    setAttempt((a) => a + 1);
  }, []);
  // Failed with nothing kept: read by itself when the connection returns.
  useOnReconnect(failed && value === null, retry);
  return { value, failed, retry };
}

/** Follows the marketplace: a trade appears with its first professional and leaves with the last. */
export function useListedTrades() {
  return useLoaded(
    discoveryApi.trades,
    () => tradesCache,
    (v) => (tradesCache = v),
    true,
  );
}

export function useLocalities() {
  return useLoaded(
    discoveryApi.localities,
    () => localitiesCache,
    (v) => (localitiesCache = v),
  );
}

// ---------------------------------------------------------------------------------------------
// Profile and project reads (H-32, H-34)

const peeks = new Map<string, ProfessionalCard>();
/** A card the person just tapped: H-32 shows its name and cover at once ("arriving from a card"). */
export function peekCard(card: ProfessionalCard): void {
  peeks.set(card.slug, card);
}
export function peekOf(slug: string): ProfessionalCard | null {
  return peeks.get(slug) ?? null;
}

export interface Read<T> {
  data: T | null;
  /** not_found is one state for every cause (PROFILE-017): never a reason. */
  status: 'loading' | 'ready' | 'not_found' | 'failed';
  problem: Problem | null;
  loadedAt: string | null;
  fromCache: boolean;
  retry: () => void;
}

/** The public reads that show professionals or their work (H-10, H-32, H-34, the Community list). */
const LIVE_READ = /^(home|community-projects|profile:.+|profile-extras:.+|project:.+)$/;

/**
 * One public read with its offline copy (D-P8-37): the copy shows when the device is offline and
 * nothing newer has loaded. A not-available answer drops the copy, so nothing about a removed
 * profile stays on the phone. Reads that show professionals follow the marketplace while the screen
 * is in front: a changed profile is replaced quietly, and one taken away becomes not available.
 */
export function usePublicRead<T>(
  key: string | null,
  load: () => Promise<T>,
  schema: ZodType<T>,
): Read<T> {
  const [attempt, setAttempt] = useState(0);
  const token = `${attempt}#${key ?? ''}`;
  const [state, setState] = useState<{
    token: string;
    data: T | null;
    status: Read<T>['status'];
    problem: Problem | null;
    loadedAt: string | null;
    fromCache: boolean;
  } | null>(null);
  const loader = useRef(load);
  useEffect(() => {
    loader.current = load;
  });
  /** The key whose ordinary read has settled; a silent read never races the first one. */
  const settledKey = useRef<string | null>(null);
  const reads = useRef(0);
  const reread = useCallback(async () => {
    if (!key || settledKey.current !== token) return false;
    const my = reads.current;
    const put = (data: T | null) => {
      if (my !== reads.current) return false;
      if (data === null) dropCache(key);
      else writeCache(key, data);
      setState({
        token,
        data,
        status: data === null ? 'not_found' : 'ready',
        problem: null,
        loadedAt: data === null ? null : new Date().toISOString(),
        fromCache: false,
      });
      return true;
    };
    try {
      return put(await loader.current());
    } catch (err) {
      if (err instanceof ApiError && err.code === 'NOT_FOUND') return put(null);
      throw err;
    }
  }, [key, token]);
  const markRead = useLiveReread(key !== null && LIVE_READ.test(key), reread);
  useEffect(() => {
    if (!key) return;
    let active = true;
    const here = `${attempt}#${key}`;
    const at = revisionNow();
    reads.current += 1;
    loader
      .current()
      .then((data) => {
        if (!active) return;
        settledKey.current = here;
        markRead(at);
        writeCache(key, data);
        setState({
          token: here,
          data,
          status: 'ready',
          problem: null,
          loadedAt: new Date().toISOString(),
          fromCache: false,
        });
      })
      .catch(async (err: unknown) => {
        if (!active) return;
        settledKey.current = here;
        if (err instanceof ApiError && err.code === 'NOT_FOUND') {
          markRead(at);
          dropCache(key);
          setState({
            token: here,
            data: null,
            status: 'not_found',
            problem: null,
            loadedAt: null,
            fromCache: false,
          });
          return;
        }
        const p = problemOf(err);
        const copy = p.kind === 'offline' ? await readCache(key, schema) : null;
        if (!active) return;
        setState((prev) => ({
          token: here,
          data: copy?.value ?? (prev?.status === 'ready' ? prev.data : null),
          status: copy || prev?.status === 'ready' ? 'ready' : 'failed',
          problem: p,
          loadedAt: copy?.savedAt ?? prev?.loadedAt ?? null,
          fromCache: !!copy,
        }));
      });
    return () => {
      active = false;
    };
  }, [key, attempt, schema, markRead]);
  const retry = useCallback(() => setAttempt((a) => a + 1), []);
  const current = state && state.token.endsWith(`#${key ?? ''}`) ? state : null;
  const settled = current?.token === token;
  return {
    data: current?.data ?? null,
    status: current
      ? settled || current.status === 'ready'
        ? current.status
        : 'loading'
      : 'loading',
    problem: settled ? (current?.problem ?? null) : null,
    loadedAt: current?.loadedAt ?? null,
    fromCache: current?.fromCache ?? false,
    retry,
  };
}

/** Tests only. */
export function resetDiscoveryCache(): void {
  tradesCache = null;
  localitiesCache = null;
  lastOrdering = null;
  peeks.clear();
}
