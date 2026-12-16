import { BoardList, HomeProjectList } from '@tatva/contracts';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from './api';
import { discoveryApi, NO_FILTERS, problemOf, type Problem } from './discovery';
import { ideasApi, tileUri } from './ideas';
import { sessionRecents } from './session-recents';

/**
 * Universal search (design parity 038-040, `.wt-dp-search`): one query fanned out, client-side,
 * across the search reads Tatva already has, `POST /ideas/search` (MB-5), `POST
 * /professionals/search` (DISCOVERY-002) and, now that they take an optional `q`, `GET
 * /home-projects` and `GET /boards`, the same pattern the website's `siteSearch` (`apps/web/src/
 * lib/site-search.ts`) already uses for designs, products and professionals. No new endpoint, no
 * new index: `q` on the two list routes is a plain escaped `ILIKE` on a small per-owner table
 * (`apps/api/src/common/database/like.ts`), not a search engine.
 *
 * Each of the four groups is its own request with its own loading/ready/failed state, so one
 * group failing (an API error, a feature switched off, offline) never blanks the other three.
 */

const enc = encodeURIComponent;
export const SEARCH_PER_GROUP = 8;
export const SEARCH_DEBOUNCE_MS = 300; // matches the discovery live-count debounce (DISCOVERY-003)
export const SEARCH_SCREEN = 'C-05';
export const SEARCH_MIN_LENGTH = 2;

export type SearchEntityKind = 'projects' | 'ideas' | 'people' | 'collections';

export const SEARCH_KINDS: readonly SearchEntityKind[] = [
  'projects',
  'ideas',
  'people',
  'collections',
];

export const SEARCH_SECTION_TITLE: Record<SearchEntityKind, string> = {
  projects: 'Your projects',
  ideas: 'Ideas',
  people: 'Professionals',
  collections: 'Collections',
};

/** One tappable result, already shaped for navigation (expo-router accepts either form). */
export interface SearchHit {
  id: string;
  title: string;
  meta: string | null;
  href: string | { pathname: string; params: Record<string, string> };
  /** The row's picture; null draws the group's icon (a person: their initials). */
  image: string | null;
  verified?: boolean;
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
    href: `/home-projects/${p.id}`,
    image: null,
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

const FETCHERS: Record<SearchEntityKind, (q: string) => Promise<SearchHit[]>> = {
  projects: projectHits,
  ideas: ideaHits,
  people: peopleHits,
  collections: collectionHits,
};

/** One group's state, fetched and retried independently of the other three. */
function useSearchSection(kind: SearchEntityKind, q: string, offline: boolean): SearchSection {
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<{
    token: string;
    status: SearchSection['status'];
    problem: Problem | null;
    hits: SearchHit[];
  }>({ token: '', status: 'idle', problem: null, hits: [] });
  const seq = useRef(0);

  const text = q.trim();
  const token = `${attempt}#${text}`;
  const idle = text.length < SEARCH_MIN_LENGTH;

  // Only the fetch lives in the effect; idle, offline and loading are read from the inputs below,
  // so no state is set synchronously during the effect.
  useEffect(() => {
    if (idle || offline) return;
    const my = ++seq.current;
    const t = setTimeout(() => {
      FETCHERS[kind](text)
        .then((hits) => {
          if (my !== seq.current) return;
          setState({ token, status: 'ready', problem: null, hits });
        })
        .catch((err: unknown) => {
          if (my !== seq.current) return;
          setState({ token, status: 'failed', problem: problemOf(err), hits: [] });
        });
    }, SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(t);
  }, [kind, text, token, idle, offline]);

  const view: Pick<typeof state, 'status' | 'problem' | 'hits'> = idle
    ? { status: 'idle', problem: null, hits: [] }
    : offline
      ? { status: 'failed', problem: { kind: 'offline' }, hits: [] }
      : state.token === token
        ? state
        : { status: 'loading', problem: null, hits: state.hits };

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

/** The four groups for one query, each independent (one offline/failed group never blocks the rest). */
export function useUniversalSearch(q: string, offline: boolean): SearchSection[] {
  // Hooks are called unconditionally, once per fixed kind, never inside a loop over a changing
  // list, so this is as stable as four separate `useSearchSection` call sites.
  const projects = useSearchSection('projects', q, offline);
  const ideas = useSearchSection('ideas', q, offline);
  const people = useSearchSection('people', q, offline);
  const collections = useSearchSection('collections', q, offline);
  return [projects, ideas, people, collections];
}
