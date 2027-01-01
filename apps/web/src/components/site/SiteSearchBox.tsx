'use client';

import { StudioSuggestList, StudioSuggestQuery, type StudioSuggestion } from '@tatva/contracts';
import { Combobox, type ComboboxOption } from '@tatva/ui-web';
import { useRouter } from 'next/navigation';
import { SEARCH_COPY as C } from '@/content/site/search';

/**
 * SMC-07: Tatva's own word lists for what is typed (`GET /studio/search/suggest`, the route the
 * phone uses). Only letters, spaces and hyphens are ever sent, so a phone number never is; any
 * refusal or failure reads as no suggestions, because the box works without them.
 */
export async function suggestFor(
  text: string,
  signal: AbortSignal,
): Promise<readonly ComboboxOption[]> {
  const list = await ask(text, signal);
  return list ? list.data.map((s) => ({ id: `${s.kind}:${s.slug}`, label: s.label })) : [];
}

async function ask(
  text: string,
  signal: AbortSignal,
  scope?: 'ideas' | 'professionals',
): Promise<StudioSuggestList | null> {
  const q = StudioSuggestQuery.safeParse({ q: text });
  if (!q.success) return null;
  const path = `/api/v1/studio/search/suggest?q=${encodeURIComponent(q.data.q)}`;
  const res = await fetch(scope ? `${path}&scope=${scope}` : path, {
    headers: { accept: 'application/json' },
    credentials: 'same-origin',
    signal,
  });
  if (!res.ok) return null;
  const list = StudioSuggestList.safeParse(await res.json());
  return list.success ? list.data : null;
}

const G = C.suggest.groups;
type Kind = StudioSuggestion['kind'];
/** The groups in the order they are drawn, each with the words it holds. */
const GROUPS: readonly (readonly [string, readonly Kind[]])[] = [
  [G.rooms, ['room', 'studio_category']],
  [G.styles, ['style']],
  [G.professionals, ['trade']],
  [G.details, ['colour_family', 'material', 'furniture', 'lighting', 'feature', 'theme']],
];
const MOST = 8;
const CITY = 'city:';

/**
 * PT-06 FR-2: the same words under their group names, and the cities that have ideas. A city opens
 * its own ideas, since a search by words does not know where a home is. Professionals are found by
 * trade and style, so only those are offered there.
 */
export function groupedSuggestions(scope: 'ideas' | 'professionals') {
  return async (text: string, signal: AbortSignal): Promise<readonly ComboboxOption[]> => {
    const list = await ask(text, signal, scope);
    if (!list) return [];
    const cities = (scope === 'ideas' ? (list.cities ?? []) : [])
      .slice(0, 3)
      .map((c) => ({ id: `${CITY}${c.slug}`, label: c.label, group: G.cities }));
    const groups =
      scope === 'ideas' ? GROUPS : GROUPS.filter(([g]) => g === G.styles || g === G.professionals);
    const words = groups.flatMap(([group, kinds]) =>
      list.data
        .filter((s) => kinds.includes(s.kind))
        .map((s) => ({ id: `${s.kind}:${s.slug}`, label: s.label, group })),
    );
    return [...words.slice(0, MOST - cities.length), ...cities];
  };
}
const LOAD = {
  ideas: groupedSuggestions('ideas'),
  professionals: groupedSuggestions('professionals'),
};

/** The search page's box with suggestions; its form and field name stay the page's own. */
export function SiteSearchBox({
  id,
  defaultValue,
  maxLength,
  className,
  scope,
}: {
  id: string;
  defaultValue: string;
  maxLength: number;
  className?: string;
  /** PT-06: the page's scope, while the search has one. */
  scope?: 'ideas' | 'professionals';
}) {
  const router = useRouter();
  /** A city opens its own ideas; any other option fills the box and searches. */
  const openCity = (o: ComboboxOption) => {
    if (!o.id.startsWith(CITY)) return false;
    router.push(`/ideas?city=${encodeURIComponent(o.id.slice(CITY.length))}`);
    return true;
  };
  return (
    <Combobox
      id={id}
      name="q"
      defaultValue={defaultValue}
      maxLength={maxLength}
      placeholder={C.placeholderSuggest}
      className={className}
      listLabel={C.suggest.title}
      countLabel={C.suggest.count}
      load={scope ? LOAD[scope] : suggestFor}
      onTake={openCity}
    />
  );
}
