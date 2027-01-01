import type { Chip, SearchScope, StudioSuggestion } from '@tatva/contracts';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useFeatures } from '@/lib/features';
import { searchV2On } from '@/lib/search-scope';
import { loadPopular, studioApi, SUGGEST_TEXT } from '@/lib/studio';
import { size, space } from '@/theme';
import { FilterChips } from '../canvas/FilterChips';
import { STUDIO } from '../studio/copy';
import { SUGGEST_ROWS, SuggestionRow, SuggestionSkeleton } from '../studio/search/SuggestionList';
import { Text } from '../Text';
import { SEARCH_SCOPE as C } from './search-scope-copy';

/** A suggested word of ours, or a city. */
export interface SuggestPick {
  kind: StudioSuggestion['kind'] | 'city';
  slug: string;
  label: string;
}

/** FR-2: suggestions start at the second letter, this long after the last key. */
export const SEARCH_SUGGEST_MS = 200;
const MIN_LETTERS = 2;

const GROUPS = [
  { key: 'rooms', kinds: ['room'] },
  { key: 'styles', kinds: ['style'] },
  { key: 'professionals', kinds: ['trade'] },
  { key: 'places', kinds: ['city', 'area'] },
  {
    key: 'details',
    kinds: ['colour_family', 'material', 'furniture', 'lighting', 'feature', 'theme'],
  },
] as const;
/** What each scope can act on: the directory filters by trade, style and area only. */
const USABLE: Record<SearchScope, ReadonlySet<string>> = {
  ideas: new Set(GROUPS.flatMap((g) => g.kinds)),
  professionals: new Set(['trade', 'style', 'area']),
  boards: new Set(['room', 'style', 'colour_family', 'material']),
};

/** The word being typed, which suggestions complete, and the words before it. */
export function splitLastWord(text: string): { before: string; word: string } {
  const words = text.trim().split(/\s+/);
  return { before: words.slice(0, -1).join(' '), word: words.at(-1) ?? '' };
}

/** At most eight rows, with room kept for a matching city, in the order of the groups. */
export function suggestionRows(
  scope: SearchScope,
  rows: readonly StudioSuggestion[],
  cities: readonly { slug: string; label: string }[] = [],
): SuggestPick[] {
  const usable = USABLE[scope];
  const places = usable.has('city')
    ? cities.slice(0, 3).map((c) => ({ kind: 'city' as const, ...c }))
    : [];
  return [
    ...rows.filter((r) => usable.has(r.kind)).slice(0, SUGGEST_ROWS - places.length),
    ...places,
  ];
}

type State =
  { kind: 'idle' } | { kind: 'loading' } | { kind: 'rows'; rows: readonly SuggestPick[] };

/** The popular words a scope can act on: the row this phone last showed, then the server's. */
export function usePopularSearches(scope: SearchScope, on: boolean): readonly Chip[] {
  const [popular, setPopular] = useState<readonly Chip[]>([]);
  useEffect(() => {
    if (!on) return;
    let live = true;
    void loadPopular((chips) => {
      if (live) setPopular(chips.filter((c) => USABLE[scope].has(c.kind)));
    });
    return () => {
      live = false;
    };
  }, [on, scope]);
  return popular;
}

/**
 * PT-06 FR-2: Tatva's own words for what is being typed, never another member's search, and the
 * popular ones for an empty box. It asks nothing while `mvx_search_v2` is off, offline, or for a
 * word with a digit in it; a failure shows nothing, so typing and Search always still work.
 */
export function useSearchSuggestions(q: string, scope: SearchScope, offline: boolean) {
  const on = searchV2On(useFeatures());
  const { word } = splitLastWord(q);
  const asks = on && !offline && word.length >= MIN_LETTERS && SUGGEST_TEXT.test(word);
  const [answer, setAnswer] = useState<{ word: string; rows: readonly SuggestPick[] } | null>(null);
  const popular = usePopularSearches(scope, on);

  useEffect(() => {
    if (!asks) return;
    let live = true;
    const timer = setTimeout(() => {
      studioApi.suggest(word, scope).then(
        (r) => live && setAnswer({ word, rows: suggestionRows(scope, r.data, r.cities) }),
        () => live && setAnswer({ word, rows: [] }),
      );
    }, SEARCH_SUGGEST_MS);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [asks, word, scope]);

  const state: State = !asks
    ? { kind: 'idle' }
    : answer?.word === word
      ? { kind: 'rows', rows: answer.rows }
      : { kind: 'loading' };
  return { state, popular: on && !offline && q.trim() === '' ? popular : [] };
}

/** The suggestions under their group names, each row a word that acts at once. */
export function SearchSuggestions({
  state,
  onPick,
}: {
  state: State;
  onPick: (pick: SuggestPick) => void;
}) {
  if (state.kind === 'idle') return null;
  if (state.kind === 'loading') return <SuggestionSkeleton />;
  return (
    <>
      {GROUPS.map(({ key, kinds }) => {
        const rows = state.rows.filter((r) => (kinds as readonly string[]).includes(r.kind));
        if (rows.length === 0) return null;
        return (
          <View key={key} style={s.group} testID={`suggest-${key}`}>
            <Text variant="eyebrow" tone="secondary" accessibilityRole="header" style={s.inset}>
              {C.groups[key]}
            </Text>
            <View accessibilityRole="list" accessibilityLabel={C.groups[key]} style={s.inset}>
              {rows.map((r) => (
                <SuggestionRow
                  key={`${r.kind}:${r.slug}`}
                  label={r.label}
                  kind={r.kind === 'city' ? C.city : STUDIO.chipKind[r.kind]}
                  showKind={kinds.length > 1}
                  onPress={() => onPick(r)}
                />
              ))}
            </View>
          </View>
        );
      })}
    </>
  );
}

/** "Popular searches" under an empty box; nothing when there are none. */
export function PopularSearches({
  chips,
  onPick,
}: {
  chips: readonly Chip[];
  onPick: (pick: SuggestPick) => void;
}) {
  if (chips.length === 0) return null;
  return (
    <View style={s.group} testID="search-popular">
      <Text variant="eyebrow" tone="secondary">
        {C.popular}
      </Text>
      <FilterChips
        variant="search"
        wrap
        group={C.popular}
        chips={chips.map((c) => ({ id: `${c.kind}:${c.slug}`, label: c.label }))}
        selected={[]}
        onToggle={(id) => {
          const chip = chips.find((c) => `${c.kind}:${c.slug}` === id);
          if (chip) onPick(chip);
        }}
      />
    </View>
  );
}

const s = StyleSheet.create({
  group: { gap: space[12] },
  inset: { paddingHorizontal: size.gutter },
});
