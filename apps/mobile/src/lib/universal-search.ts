import {
  AI_PICTURE_LEVEL,
  BoardList,
  BoardsSearchResult,
  HomeProjectList,
  OUTPUT_LEVEL_LABELS,
  type ProjectAsset,
} from '@tatva/contracts';
import { istMonth } from '@tatva/core';
import { useCallback, useEffect, useRef, useState } from 'react';
import { PRODUCTS_APP } from '@/components/products/copy';
import { api } from './api';
import { imageUri } from './collections';
import { isTodayIst } from './dates';
import { discoveryApi, NO_FILTERS, problemOf, type Problem } from './discovery';
import { featureOn, useFeatures, type Features } from './features';
import { ideasApi, tileUri } from './ideas';
import { shortDate } from './me-home';
import { productsApi } from './products';
import {
  assetRoute,
  KIND_ONE,
  pictureOfAsset,
  ROLE_LABEL,
  spineApi,
  spineOn,
} from './project-spine';
import { sessionRecents } from './session-recents';
import { projectHref } from '@/lib/project-routes';

/**
 * Universal search (design parity 038-040, `.wt-dp-search`): one query fanned out, client-side,
 * across the search reads Tatva already has, `POST /ideas/search` (MB-5), `POST
 * /professionals/search` (DISCOVERY-002) and, now that they take an optional `q`, `GET
 * /home-projects` and `GET /boards`, the same pattern the website's `siteSearch` (`apps/web/src/
 * lib/site-search.ts`) already uses for designs, products and professionals. No new endpoint, no
 * new index: `q` on the two list routes is a plain escaped `ILIKE` on a small per-owner table
 * (`apps/api/src/common/database/like.ts`), not a search engine.
 *
 * Design 039 adds two groups behind their own switches: "In your projects" (the items in every
 * project the member can view, `GET /me/library/search`) and "Products" (the catalogue's own
 * browse). With the project spine on, "Your projects" also finds projects shared with the member.
 *
 * Each group is its own request with its own loading/ready/failed state, so one group failing (an
 * API error, a feature switched off, offline) never blanks the others.
 */

const enc = encodeURIComponent;
export const SEARCH_PER_GROUP = 8;
export const SEARCH_DEBOUNCE_MS = 300; // matches the discovery live-count debounce (DISCOVERY-003)
export const SEARCH_SCREEN = 'C-05';
export const SEARCH_MIN_LENGTH = 2;
/** The catalogue's own limit on a search; the box allows more. */
const PRODUCT_QUERY_MAX = 80;

/** Products are searchable when the catalogue and its search are both on (as on the website). */
export const productsSearchable = (f: Features) =>
  featureOn(f, 'catalogue') && featureOn(f, 'product_search');

export type SearchEntityKind =
  'projects' | 'items' | 'ideas' | 'collections' | 'people' | 'products';

export const SEARCH_KINDS: readonly SearchEntityKind[] = [
  'projects',
  'items',
  'ideas',
  'collections',
  'people',
  'products',
];

export const SEARCH_SECTION_TITLE: Record<SearchEntityKind, string> = {
  projects: 'Your projects',
  items: 'In your projects',
  ideas: 'Ideas',
  collections: 'Collections',
  people: 'Professionals',
  products: 'Products',
};

/** One tappable result, already shaped for navigation (expo-router accepts either form). */
export interface SearchHit {
  id: string;
  title: string;
  meta: string | null;
  href: string | { pathname: string; params: Record<string, string> };
  /** The row's picture; null draws the group's icon (a person: their initials). */
  image: string | null;
  /** A private picture, read through the project it belongs to. */
  member?: { fileId: string; via: string };
  /** 039 V4: the output level of a Tatva AI picture. */
  level?: string;
  /** A second, quieter line (a product's price line). */
  note?: string;
  verified?: boolean;
  /** QA-04 FR-6: the month Tatva verified them, "Aug 2026". */
  verifiedSince?: string;
  sample?: boolean;
}

/** What "Recent" keeps of an opened result: the hit and its group. */
export type RecentHit = SearchHit & { kind: SearchEntityKind };

/** 038: the last results opened from search, newest first (this session and account only). */
export const recentHits = sessionRecents<RecentHit>(6, (h) => `${h.kind}:${h.id}`);

export interface SearchSection {
  kind: SearchEntityKind;
  title: string;
  /** idle: no query yet. loading: a request for the current query is in flight. */
  status: 'idle' | 'loading' | 'ready' | 'failed';
  problem: Problem | null;
  hits: SearchHit[];
  retry: () => void;
}

async function projectHits(q: string): Promise<SearchHit[]> {
  const res = await api.request(
    `/home-projects?archived=false&limit=${SEARCH_PER_GROUP}&q=${enc(q)}`,
    { schema: HomeProjectList, screenId: SEARCH_SCREEN },
  );
  return res.items.map((p) => ({
    id: p.id,
    title: p.name,
    meta: p.plan_count === 1 ? '1 plan' : `${p.plan_count} plans`,
    href: projectHref(p.id),
    image: null,
  }));
}

/** "active today", else "active 14 Dec 2026". */
const activeOn = (at: string) => (isTodayIst(at) ? 'active today' : `active ${shortDate(at)}`);

/**
 * 039 V3 with the project spine: the member's own projects and the ones shared with them, by name.
 * An invitation not yet accepted is left out: its project's name is not theirs to see.
 */
async function sharedProjectHits(q: string): Promise<SearchHit[]> {
  const needle = q.toLowerCase();
  const res = await spineApi.projects();
  return res.data
    .filter((p) => p.invite_id === null && p.name.toLowerCase().includes(needle))
    .slice(0, SEARCH_PER_GROUP)
    .map((p) => ({
      id: p.id,
      title: p.name,
      meta: [
        ROLE_LABEL[p.role],
        p.asset_count === 1 ? '1 item' : `${p.asset_count} items`,
        activeOn(p.last_activity_at),
      ].join(', '),
      href: projectHref(p.id),
      image: null,
    }));
}

/** 039 V4. Every row opens: an item with no page of its own opens the project it is in. */
function itemHit(a: ProjectAsset, projectName: string): SearchHit {
  const picture = pictureOfAsset(a);
  const concept = a.made_with_ai && picture !== null;
  return {
    id: a.id,
    title: a.title,
    meta: `${concept ? 'Tatva AI concept' : KIND_ONE[a.kind]}, ${projectName}`,
    href: assetRoute(a) ?? projectHref(a.project_id),
    image: picture === 'public' ? imageUri(a.file_id!) : null,
    ...(picture === 'member'
      ? {
          member: {
            fileId: a.file_id!,
            via: `/home-projects/${a.project_id}/assets/${a.id}/link`,
          },
        }
      : {}),
    ...(concept ? { level: OUTPUT_LEVEL_LABELS[AI_PICTURE_LEVEL.output_level] } : {}),
  };
}

async function itemHits(q: string): Promise<SearchHit[]> {
  const res = await spineApi.searchLibrary(q, SEARCH_PER_GROUP);
  return res.items.map((i) => itemHit(i.asset, i.project_name));
}

/** 039 V8. No price exists to show (D-EC-0601), so the row says so in the product pages' words. */
async function productHits(q: string): Promise<SearchHit[]> {
  const res = await productsApi.browse({ q: q.slice(0, PRODUCT_QUERY_MAX) });
  return res.data.slice(0, SEARCH_PER_GROUP).map((p) => ({
    id: p.id,
    title: p.name,
    meta: p.brand,
    note: PRODUCTS_APP.price,
    href: `/products/${p.id}`,
    image: p.cover?.image.url ?? null,
  }));
}

async function ideaHits(q: string): Promise<SearchHit[]> {
  const res = await ideasApi.search(q, {}, undefined, SEARCH_PER_GROUP);
  return res.data.slice(0, SEARCH_PER_GROUP).map((idea) => ({
    id: idea.id,
    title: idea.project_title,
    meta: `Idea by ${idea.professional.display_name}`,
    href: `/ideas/${idea.id}`,
    image: tileUri(idea.image),
    sample: idea.is_sample,
  }));
}

async function peopleHits(q: string): Promise<SearchHit[]> {
  const res = await discoveryApi.search(q, NO_FILTERS, undefined, SEARCH_SCREEN);
  return res.data.slice(0, SEARCH_PER_GROUP).map((p) => ({
    id: p.id,
    // The person, as 038 and Discover lead with them; someone searching a name must see that name.
    title: p.display_name,
    meta: [p.primary_category.name, p.localities[0]?.name].filter(Boolean).join(', '),
    href: { pathname: '/professionals/[slug]', params: { slug: p.slug } },
    image: p.cover?.url ?? null,
    // The list only ever holds verified professionals (DISCOVERY-007). A sample person is not a real
    // one, so it carries "Sample" as in Discover and never the verified mark.
    verified: !p.is_sample,
    ...(p.is_sample ? {} : { verifiedSince: istMonth(p.verified_at) }),
    sample: p.is_sample,
  }));
}

async function collectionHits(q: string): Promise<SearchHit[]> {
  const res = await api.request(`/boards?limit=${SEARCH_PER_GROUP}&q=${enc(q)}`, {
    schema: BoardList,
    screenId: SEARCH_SCREEN,
  });
  return res.data.map((b) => ({
    id: b.id,
    title: b.name,
    meta: b.item_count === 1 ? '1 saved' : `${b.item_count} saved`,
    href: `/boards/${b.id}`,
    image: b.cover?.url ?? b.thumbs[0]?.url ?? null,
  }));
}

const FETCHERS: Record<SearchEntityKind, (q: string, spine: boolean) => Promise<SearchHit[]>> = {
  projects: (q, spine) => (spine ? sharedProjectHits(q) : projectHits(q)),
  items: itemHits,
  products: productHits,
  ideas: ideaHits,
  people: peopleHits,
  collections: collectionHits,
};

/** The member is still typing the same words, so what was found stays while the next answer loads. */
const related = (before: string, now: string) => {
  const [a, b] = [before.toLowerCase(), now.toLowerCase()];
  return a !== '' && (b.startsWith(a) || a.startsWith(b));
};

/**
 * PT-06 FR-8: every board the member may open, by what is on it: a note, a section, a title or what
 * they liked. The words travel in the body.
 */
export const searchBoards = (q: string) =>
  api.request('/boards/search', {
    method: 'POST',
    body: { q },
    schema: BoardsSearchResult,
    screenId: SEARCH_SCREEN,
  });

export const boardHref = (b: { board_id: string; shared: boolean }) =>
  b.shared ? `/boards/member/${b.board_id}` : `/boards/${b.board_id}`;

export type FoundBoard = BoardsSearchResult['data'][number];
export interface BoardsFound {
  status: 'idle' | 'loading' | 'ready' | 'failed';
  problem: Problem | null;
  boards: readonly FoundBoard[];
  retry: () => void;
}

/** The My boards scope: asked as the groups below are, after a pause and never while `on` is false. */
export function useBoardsSearch(q: string, on: boolean, offline: boolean): BoardsFound {
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<{
    token: string;
    text: string;
    problem: Problem | null;
    boards: readonly FoundBoard[];
  } | null>(null);
  const text = q.trim();
  const token = `${attempt}#${text}`;
  const idle = !on || text.length < SEARCH_MIN_LENGTH;
  useEffect(() => {
    if (idle || offline) return;
    let live = true;
    const t = setTimeout(() => {
      searchBoards(text).then(
        (r) => live && setState({ token, text, problem: null, boards: r.data }),
        (err: unknown) => live && setState({ token, text, problem: problemOf(err), boards: [] }),
      );
    }, SEARCH_DEBOUNCE_MS);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [idle, offline, text, token]);
  const retry = useCallback(() => setAttempt((a) => a + 1), []);
  if (idle) return { status: 'idle', problem: null, boards: [], retry };
  if (state?.token !== token)
    return {
      status: 'loading',
      problem: null,
      boards: state && related(state.text, text) ? state.boards : [],
      retry,
    };
  return {
    status: state.problem ? 'failed' : 'ready',
    problem: state.problem,
    boards: state.boards,
    retry,
  };
}

/** One group's state, fetched and retried independently of the others. Off asks nothing. */
function useSearchSection(
  kind: SearchEntityKind,
  q: string,
  offline: boolean,
  { on = true, spine = false }: { on?: boolean; spine?: boolean } = {},
): SearchSection {
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<{
    token: string;
    /** The words these hits answer. */
    text: string;
    status: SearchSection['status'];
    problem: Problem | null;
    hits: SearchHit[];
  }>({ token: '', text: '', status: 'idle', problem: null, hits: [] });
  const seq = useRef(0);

  const text = q.trim();
  const token = `${attempt}#${spine}#${text}`;
  const idle = !on || text.length < SEARCH_MIN_LENGTH;

  // Only the fetch lives in the effect; idle, offline and loading are read from the inputs below,
  // so no state is set synchronously during the effect.
  useEffect(() => {
    if (idle || offline) return;
    const my = ++seq.current;
    const t = setTimeout(() => {
      FETCHERS[kind](text, spine)
        .then((hits) => {
          if (my !== seq.current) return;
          setState({ token, text, status: 'ready', problem: null, hits });
        })
        .catch((err: unknown) => {
          if (my !== seq.current) return;
          setState({ token, text, status: 'failed', problem: problemOf(err), hits: [] });
        });
    }, SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(t);
  }, [kind, text, token, idle, offline, spine]);

  const view: Pick<typeof state, 'status' | 'problem' | 'hits'> = idle
    ? { status: 'idle', problem: null, hits: [] }
    : offline
      ? { status: 'failed', problem: { kind: 'offline' }, hits: [] }
      : state.token === token
        ? state
        : {
            status: 'loading',
            problem: state.problem,
            hits: related(state.text, text) ? state.hits : [],
          };

  const retry = useCallback(() => setAttempt((a) => a + 1), []);
  return {
    kind,
    title: SEARCH_SECTION_TITLE[kind],
    status: view.status,
    problem: view.problem,
    hits: view.hits,
    retry,
  };
}

/** The groups for one query, in the design's order, without the ones whose switch is off. */
export function useUniversalSearch(words: string, offline: boolean, on = true): SearchSection[] {
  // Another scope is chosen: nothing is asked here.
  const q = on ? words : '';
  const features = useFeatures();
  const spine = spineOn(features);
  const shop = productsSearchable(features);
  // Hooks are called unconditionally, once per fixed kind, never inside a loop over a changing
  // list, so this is as stable as six separate `useSearchSection` call sites.
  const projects = useSearchSection('projects', q, offline, { spine });
  const items = useSearchSection('items', q, offline, { on: spine });
  const ideas = useSearchSection('ideas', q, offline);
  const collections = useSearchSection('collections', q, offline);
  const people = useSearchSection('people', q, offline);
  const products = useSearchSection('products', q, offline, { on: shop });
  return [
    projects,
    ...(spine ? [items] : []),
    ideas,
    collections,
    people,
    ...(shop ? [products] : []),
  ];
}
