import {
  CatalogueBrowseResult,
  DIRECTORY_BUDGET_LABEL,
  DIRECTORY_LANGUAGE_LABEL,
  DirectoryList,
  IdeasSearchResult,
  ProfessionalList,
  SearchParseResult,
  StudioChipList,
  StudioSearchResult,
  StyleList,
} from '@tatva/contracts';
import { cityName, directorySentence } from '@tatva/core';
import { itemPath } from '@/components/products/paths';
import {
  directoryParams,
  directoryQuery,
  directoryRequest,
  FILTER_WORDS,
  withoutQuery,
  type DirectoryParams,
} from './directory-filters';
import { publicPost, publicRead, type PublicRead } from './public-api';
import { visitorPost } from './signed-in';
import type { SiteScope } from './search-scope';
import { profilePath } from './seo';
import type { SiteFeatures } from './site-features';
import { browsePath } from './web-products';

/**
 * G-04 task 6 (05_WEBSITE 4.5): one box over designs, products and professionals, on the existing
 * search routes only. Six per group with "See all" where a fuller page exists. No photo search.
 */
export const PER_GROUP = 6;
/** PT-06: a scope of its own shows more of the one thing asked for. */
export const PER_SCOPE = 18;
export const QUERY_MAX = 100;

export interface SearchHit {
  id: string;
  title: string;
  meta: string;
  href: string;
  /** Null when it has no picture yet; `credit` is the line its permission asks for. */
  picture?: { src: string; alt: string; credit: string | null } | null;
  /** A labelled staging sample, said on the card as it is in Ideas. */
  sample?: boolean;
}
export interface SearchGroup {
  kind: 'ideas' | 'designs' | 'products' | 'professionals';
  hits: SearchHit[];
  seeAll: string | null;
}
/** PT-06 FR-5: a search that found nothing, without one of the filters its words became. */
export interface RelaxedSearch {
  label: string;
  q: string;
  count: number;
  /** A list of professionals opens by its filters, not by words. */
  href?: string;
}
export type SearchOutcome =
  | { kind: 'empty_query' }
  | {
      kind: 'results';
      groups: SearchGroup[];
      failed: boolean;
      relaxed: RelaxedSearch[];
      /** PT-06 FR-4: what a sentence about a professional was read as; null for a plain search. */
      read?: ReadSentence | null;
    };

/** The directory filters a sentence became, as a person reads them, and the words left over. */
export interface ReadSentence {
  filters: string[];
  rest: string;
  notUsed: string[];
}

/** At most this many looser searches are counted, one question each. */
const RELAX_MAX = 3;

/** What the designs search would find with one of its chips gone; only those that find something. */
async function relaxedFrom(meta: StudioSearchResult['meta']): Promise<RelaxedSearch[]> {
  const options = meta.interpreted
    .map((chip) => ({
      label: chip.label,
      q: [meta.residual, ...meta.interpreted.filter((c) => c !== chip).map((c) => c.label)]
        .join(' ')
        .trim(),
    }))
    .filter((o) => o.q.length >= 2)
    .slice(0, RELAX_MAX);
  const counts = await Promise.all(
    options.map((o) =>
      visitorPost('/studio/search', { q: o.q, count_only: true }, StudioSearchResult),
    ),
  );
  return options
    .map((o, i) => {
      const res = counts[i]!;
      return { ...o, count: res.kind === 'ok' ? res.data.meta.result_count : 0 };
    })
    .filter((o) => o.count > 0)
    .sort((a, b) => b.count - a.count);
}

/**
 * The same for professionals. Words left over are the first thing to drop: the list's own counts
 * hold them too, and a link to it cannot carry them.
 */
async function relaxedDirectory(
  params: DirectoryParams,
  rest: string,
  res: PublicRead<DirectoryList>,
): Promise<RelaxedSearch[]> {
  if (rest.length > 1) {
    const all = await visitorPost(
      '/professionals/directory',
      directoryRequest(params, 1),
      DirectoryList,
    );
    const count = all.kind === 'ok' ? (all.data.meta?.result_count ?? 0) : 0;
    const href = `/professionals?${directoryQuery(params, null)}`;
    return count > 0 ? [{ label: rest, q: rest, count, href }] : [];
  }
  const relax = res.kind === 'ok' ? (res.data.meta?.relax ?? []) : [];
  return [...relax]
    .sort((a, b) => b.count - a.count)
    .slice(0, RELAX_MAX)
    .map((x) => ({
      label: FILTER_WORDS[x.filter],
      q: x.filter,
      count: x.count,
      href: `/professionals?${withoutQuery(params, x.filter)}`,
    }));
}

/** The query from the address: trimmed, one line, at most 100 characters; empty means none. */
export function queryFrom(raw: string | string[] | undefined): string {
  const q = typeof raw === 'string' ? raw : '';
  return q.replace(/\s+/g, ' ').trim().slice(0, QUERY_MAX);
}

/**
 * PT-06 FR-4: "carpenter who speaks Hindi" on the directory's own filters, by the word lists alone.
 * Null when the sentence names no filter or cannot be read: it is then searched for as typed.
 */
async function readForDirectory(q: string, limit: number) {
  if (!q.includes(' ')) return null;
  // Reading words needs nobody's account, so this one goes without the member's cookie.
  const parsed = await publicPost(
    '/search/parse',
    { q, surface: 'ideas', scope: 'professionals' },
    SearchParseResult,
  );
  const s = parsed.kind === 'ok' ? directorySentence(parsed.data) : null;
  if (!s) return null;
  const styles = s.styles.length > 0 ? await publicRead('/taxonomy/styles', StyleList) : null;
  const styleIds = (styles?.kind === 'ok' ? styles.data.data : [])
    .filter((x) => s.styles.some((y) => y.slug === x.slug))
    .map((x) => x.id);
  // Through the page's own reader of an address, so the link below opens exactly this list.
  const params = directoryParams({
    trade: s.trade?.slug,
    area: s.areas[0]?.slug,
    city: s.city ?? undefined,
    budget: s.budget?.band,
    lang: s.languages,
    style: styleIds,
  });
  const res = await visitorPost(
    '/professionals/directory',
    { ...directoryRequest(params, limit), ...(s.rest.length > 1 ? { q: s.rest } : {}) },
    DirectoryList,
  );
  const found = res.kind === 'ok' ? res.data.data.length : null;
  return {
    res,
    relaxed: found === 0 ? await relaxedDirectory(params, s.rest, res) : [],
    href: `/professionals?${directoryQuery(params, null)}`,
    read: {
      filters: [
        ...(s.trade ? [s.trade.label] : []),
        ...s.areas.slice(0, 1).map((a) => a.label),
        ...(params.city ? [cityName(params.city)] : []),
        ...(params.budget
          ? [
              s.budget?.words
                ? `${DIRECTORY_BUDGET_LABEL[params.budget]}, from "${s.budget.words}"`
                : DIRECTORY_BUDGET_LABEL[params.budget],
            ]
          : []),
        ...params.languages.map((l) => DIRECTORY_LANGUAGE_LABEL[l]),
        ...(styleIds.length > 0 ? s.styles.map((x) => x.label) : []),
      ],
      rest: s.rest.length > 1 ? s.rest : '',
      notUsed: [
        ...s.areas.slice(1).map((a) => a.label),
        ...(styleIds.length === 0 ? s.styles.map((x) => x.label) : []),
        ...s.notUsed,
      ],
    } satisfies ReadSentence,
  };
}

export async function siteSearch(
  q: string,
  f: SiteFeatures,
  scope: Exclude<SiteScope, 'boards'> = 'all',
): Promise<SearchOutcome> {
  if (!q) return { kind: 'empty_query' };
  const all = scope === 'all';
  const limit = all ? PER_GROUP : PER_SCOPE;
  const asked =
    scope === 'professionals' && f.searchV2 && f.searchPros && f.describeSearch
      ? await readForDirectory(q, limit)
      : null;
  const [designs, products, pros, ideas] = await Promise.all([
    f.ideas && (all || scope === 'ideas')
      ? visitorPost('/studio/search', { q, limit }, StudioSearchResult)
      : Promise.resolve(null),
    f.productSearch && all
      ? publicRead(browsePath({ q }), CatalogueBrowseResult)
      : Promise.resolve(null),
    asked
      ? Promise.resolve(asked.res)
      : all || scope === 'professionals'
        ? visitorPost('/professionals/search', { q, limit }, ProfessionalList)
        : Promise.resolve(null),
    // PT-06: the photos on the Ideas page, as the phone's search has them, read as a
    // guest (everything in it is public). Its text starts at 2 letters.
    f.searchV2 && f.ideas && (all || scope === 'ideas') && q.length >= 2
      ? publicPost('/ideas/search', { q, limit }, IdeasSearchResult)
      : Promise.resolve(null),
  ]);
  let failed = false;
  const groups: SearchGroup[] = [];
  const shown = new Set<string>();
  if (ideas?.kind === 'ok')
    groups.push({
      kind: 'ideas',
      hits: ideas.data.data.slice(0, limit).map((i) => {
        shown.add(i.id);
        return {
          id: i.id,
          title: i.project_title,
          meta: i.professional.display_name,
          href: `/ideas/${i.id}`,
          picture: { src: i.image.w400 ?? i.image.display, alt: i.image.alt, credit: null },
          sample: i.is_sample,
        };
      }),
      seeAll: null,
    });
  else if (ideas && ideas.kind === 'failed') failed = true;
  if (designs?.kind === 'ok')
    groups.push({
      kind: 'designs',
      // A Studio design stands on an idea's photo: one already listed above is not shown twice.
      hits: designs.data.data
        .filter((d) => !shown.has(d.idea.id))
        .slice(0, limit)
        .map((d) => ({
          id: d.id,
          title: d.title,
          meta: d.category.name,
          href: `/ideas/${d.idea.id}`,
          picture: {
            src: d.idea.image.w400 ?? d.idea.image.display,
            alt: d.idea.image.alt,
            credit: null,
          },
          sample: d.is_seed || d.idea.is_sample,
        })),
      seeAll: null,
    });
  else if (designs && designs.kind === 'failed') failed = true;
  if (products?.kind === 'ok')
    groups.push({
      kind: 'products',
      hits: products.data.data.slice(0, PER_GROUP).map((p) => ({
        id: p.id,
        title: p.name,
        meta: p.brand,
        href: itemPath(p.id),
        picture: p.cover
          ? { src: p.cover.image.url, alt: p.cover.image.alt, credit: p.cover.credit }
          : null,
      })),
      seeAll: `/products/search?q=${encodeURIComponent(q)}`,
    });
  else if (products && products.kind === 'failed') failed = true;
  if (pros?.kind === 'ok')
    groups.push({
      kind: 'professionals',
      // Samples too, marked as one: the directory lists them, so "No results" would be untrue.
      hits: pros.data.data.slice(0, limit).map((p) => ({
        id: p.id,
        title: p.business_name ?? p.display_name,
        meta: p.primary_category.name,
        href: profilePath(p.slug),
        sample: p.is_sample,
      })),
      // The address of the directory holds filters only, so words left over cannot go with it.
      seeAll: asked && !asked.read.rest ? asked.href : null,
    });
  else if (pros && pros.kind === 'failed') failed = true;
  const none = groups.every((g) => g.hits.length === 0);
  const relaxed = asked
    ? asked.relaxed
    : f.searchV2 && none && designs?.kind === 'ok'
      ? await relaxedFrom(designs.data.meta)
      : [];
  return { kind: 'results', groups, failed, relaxed, read: asked?.read ?? null };
}

/** J-37 popular searches as suggestions (labels only, never counts); none when unreadable. */
export async function popularSearches(f: SiteFeatures): Promise<string[]> {
  if (!f.ideas) return [];
  const res = await publicRead('/studio/search/popular', StudioChipList);
  return res.kind === 'ok' ? res.data.data.slice(0, 3).map((c) => c.label) : [];
}
