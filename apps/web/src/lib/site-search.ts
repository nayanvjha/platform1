import {
  CatalogueBrowseResult,
  ProfessionalList,
  StudioChipList,
  StudioSearchResult,
} from '@tatva/contracts';
import { itemPath } from '@/components/products/paths';
import { publicRead } from './public-api';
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
  kind: 'designs' | 'products' | 'professionals';
  hits: SearchHit[];
  seeAll: string | null;
}
/** PT-06 FR-5: a search that found nothing, without one of the filters its words became. */
export interface RelaxedSearch {
  label: string;
  q: string;
  count: number;
}
export type SearchOutcome =
  | { kind: 'empty_query' }
  | { kind: 'results'; groups: SearchGroup[]; failed: boolean; relaxed: RelaxedSearch[] };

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

/** The query from the address: trimmed, one line, at most 100 characters; empty means none. */
export function queryFrom(raw: string | string[] | undefined): string {
  const q = typeof raw === 'string' ? raw : '';
  return q.replace(/\s+/g, ' ').trim().slice(0, QUERY_MAX);
}

export async function siteSearch(
  q: string,
  f: SiteFeatures,
  scope: Exclude<SiteScope, 'boards'> = 'all',
): Promise<SearchOutcome> {
  if (!q) return { kind: 'empty_query' };
  const all = scope === 'all';
  const limit = all ? PER_GROUP : PER_SCOPE;
  const [designs, products, pros] = await Promise.all([
    f.ideas && (all || scope === 'ideas')
      ? visitorPost('/studio/search', { q, limit }, StudioSearchResult)
      : Promise.resolve(null),
    f.productSearch && all
      ? publicRead(browsePath({ q }), CatalogueBrowseResult)
      : Promise.resolve(null),
    all || scope === 'professionals'
      ? visitorPost('/professionals/search', { q, limit }, ProfessionalList)
      : Promise.resolve(null),
  ]);
  let failed = false;
  const groups: SearchGroup[] = [];
  if (designs?.kind === 'ok')
    groups.push({
      kind: 'designs',
      hits: designs.data.data.slice(0, limit).map((d) => ({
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
      seeAll: null,
    });
  else if (pros && pros.kind === 'failed') failed = true;
  const none = groups.every((g) => g.hits.length === 0);
  const relaxed =
    f.searchV2 && none && designs?.kind === 'ok' ? await relaxedFrom(designs.data.meta) : [];
  return { kind: 'results', groups, failed, relaxed };
}

/** J-37 popular searches as suggestions (labels only, never counts); none when unreadable. */
export async function popularSearches(f: SiteFeatures): Promise<string[]> {
  if (!f.ideas) return [];
  const res = await publicRead('/studio/search/popular', StudioChipList);
  return res.kind === 'ok' ? res.data.data.slice(0, 3).map((c) => c.label) : [];
}
