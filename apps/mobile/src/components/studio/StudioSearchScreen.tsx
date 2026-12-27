import type {
  Chip,
  ProfessionalCard,
  StudioCategory,
  StudioFacets,
  StudioFeedItem,
  StudioFindDesigns,
  StudioFindScope,
  StudioSuggestion,
} from '@tatva/contracts';
import { studioFindOf } from '@tatva/contracts';
import { chipSet } from '@tatva/core';
import { router } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { track } from '@/lib/analytics';
import { ApiError, NetworkError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { searchRefusal } from '@/lib/ideas';
import {
  loadPopular,
  studioApi,
  studioItemHref,
  SUGGEST_TEXT,
  useRealProjects,
  type StudioFindAsk,
} from '@/lib/studio';
import { color, size, space } from '@/theme';
import { Button } from '../Button';
import { Switch } from '../Choice';
import { FilterChips } from '../canvas/FilterChips';
import { MasonryGrid, type MasonryItem, type MasonryStatus } from '../canvas/MasonryGrid';
import { Tabs } from '../Display';
import { FieldMessage } from '../FieldMessage';
import { IDEAS } from '../ideas/copy';
import { IconButton } from '../IconButton';
import { SearchField } from '../SearchField';
import { Banner, useOffline } from '../States';
import { Text } from '../Text';
import { STUDIO } from './copy';
import { feedItem } from './DesignTile';
import { Relaxed } from '../search/Relaxed';
import { Understood, useUnderstanding, type Understanding } from '../search/Understood';
import { UNDERSTOOD } from '../search/understood-copy';
import { ChipRow } from './search/ChipRow';
import { PersonRow } from './search/PersonRow';
import { StudioFacetSheet, type FacetKind, type FacetPick } from './search/StudioFacetSheet';
import { SuggestionList, type SuggestState } from './search/SuggestionList';
import { onSafetyChange } from '@/lib/safety';

type Phase = 'idle' | 'searching' | 'results' | 'empty' | 'error' | 'feed';
type Ask = Omit<StudioFindAsk, 'chips'> & { chips: Chip[] };
interface Want {
  text: string;
  chips: Chip[];
  category: string | null;
  scope: StudioFindScope;
}

/** Suggestions wait this long after the last key (D-TC-72, PROPOSED). */
export const SUGGEST_DEBOUNCE_MS = 250;

const SCOPES: { key: StudioFindScope; label: string }[] = [
  { key: 'designs', label: STUDIO.scopes.designs },
  { key: 'people', label: STUDIO.scopes.people },
];
const FACET_CHIP: Record<FacetKind, Chip['kind']> = {
  material: 'material',
  colour: 'colour_family',
};

/** The last word being typed: what suggestions complete (letters only, else nothing). */
function lastWord(text: string): string {
  const words = text.trim().split(/\s+/);
  return words[words.length - 1] ?? '';
}
function withoutLastWord(text: string): string {
  const words = text.trim().split(/\s+/);
  return words.slice(0, -1).join(' ');
}
/** The text a search may send: two letters at least and no long numbers, else none. */
function usable(text: string): string | undefined {
  const t = text.trim();
  return t.length > 0 && searchRefusal(t) === null ? t : undefined;
}
const asChip = (kind: Chip['kind'], slug: string, label: string): Chip => ({
  kind,
  slug,
  label,
  source: 'exact',
});

/**
 * ST-03 Studio search, rebuilt for TC-4b (D-TC-60 to D-TC-72) on `POST /studio/find`. The field,
 * with the chips the search is using above it (core `chipSet`; after each answer the server's
 * interpreted chips replace the set and the field keeps the words left over, still editable).
 * Before typing: the Studio categories and the popular chips. While typing: up to 8 suggestions
 * from Tatva's word lists, asked 250 ms after the last key and never per key. Results come only on
 * submit or a change of chips, category, scope or facets, each from the first page: Designs (idea
 * and library designs, each opening its own ST-02) with the count line and related chips, or People
 * (verified professionals by business name, no Follow button). With no chips and under two letters
 * the screen shows the feed (the category's, if one is set). The text travels only in POST bodies
 * and suggest's letters-only query; it never enters a route, a log or an event. Offline:
 * "Connect to search.", no suggestions or popular chips, results kept.
 */
export function StudioSearchScreen() {
  const offline = useOffline();
  const [q, setQ] = useState('');
  const [tried, setTried] = useState(false);
  const [chips, setChips] = useState<Chip[]>([]);
  const [category, setCategory] = useState<string | null>(null);
  const [scope, setScope] = useState<StudioFindScope>('designs');
  const [categories, setCategories] = useState<StudioCategory[]>([]);
  const [popular, setPopular] = useState<Chip[]>([]);
  const [facets, setFacets] = useState<StudioFacets | null>(null);
  const [sheet, setSheet] = useState(false);
  const [asked, setAsked] = useState<Ask | null>(null);
  // TC-15 (D-EV-03): "Real projects only", shared with ST-01; read through a ref by the callbacks.
  const { state: authState } = useAuth();
  const real = useRealProjects(authState.kind === 'signed_in');
  const realRef = useRef(real.on);
  useEffect(() => {
    realRef.current = real.on;
  }, [real.on]);
  const [phase, setPhase] = useState<Phase>('idle');
  const [limited, setLimited] = useState(false);
  const [items, setItems] = useState<StudioFeedItem[]>([]);
  const [people, setPeople] = useState<ProfessionalCard[]>([]);
  const [meta, setMeta] = useState<StudioFindDesigns['meta'] | null>(null);
  const [related, setRelated] = useState<Chip[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [more, setMore] = useState<MasonryStatus>('end');
  const [typing, setTyping] = useState(false);
  const [suggest, setSuggest] = useState<SuggestState>({ kind: 'idle' });
  const sentence = useUnderstanding('studio');
  /** PT-06 FR-6: the word lists read the last sentence, not Tatva AI. */
  const [byWords, setByWords] = useState(false);
  const seq = useRef(0);
  const suggestSeq = useRef(0);
  /** What "Try again" repeats: the last search or feed asked for, or the sentence being read. */
  const last = useRef<{ ask: Ask } | { feed: string | null } | null>(null);

  useEffect(() => {
    void studioApi.categories().then(
      (c) => setCategories(c.data),
      () => setCategories([]),
    );
    // The row last seen here comes first; hidden when there is none and when empty (D-TC-66).
    void loadPopular(setPopular);
  }, []);

  // Facet groups for the category in use; any answer but 200 (404 while the switch is off) hides
  // them (D-TC-69).
  useEffect(() => {
    let live = true;
    studioApi.facets(category).then(
      (f) => {
        if (live) setFacets(f.groups.length > 0 ? f : null);
      },
      () => {
        if (live) setFacets(null);
      },
    );
    return () => {
      live = false;
    };
  }, [category]);

  // Suggestions 250 ms after the last key (D-TC-72); the loading state is set in the key event.
  useEffect(() => {
    if (!typing || offline) return;
    const word = lastWord(q);
    if (!SUGGEST_TEXT.test(word)) return;
    const mine = ++suggestSeq.current;
    const timer = setTimeout(() => {
      studioApi.suggest(word).then(
        (r) => {
          if (mine === suggestSeq.current) setSuggest({ kind: 'rows', rows: r.data });
        },
        () => {
          if (mine === suggestSeq.current) setSuggest({ kind: 'idle' });
        },
      );
    }, SUGGEST_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [q, typing, offline]);

  const stopSuggesting = () => {
    suggestSeq.current += 1;
    setTyping(false);
    setSuggest({ kind: 'idle' });
  };

  const fail = (err: unknown) => {
    // A rate limit gets its banner; anything else, a dropped connection too, "Try again". Once
    // the phone knows it is offline the field says why.
    setLimited(err instanceof ApiError && (err.status === 429 || err.code === 'RATE_LIMITED'));
    setPhase('error');
  };

  const run = useCallback(
    (ask: Ask) => {
      if (offline) return;
      const mine = ++seq.current;
      last.current = { ask };
      setAsked(ask);
      setPhase('searching');
      setRelated([]);
      setCursor(null);
      studioApi.find(ask).then(
        (r) => {
          if (mine !== seq.current) return;
          const chipCount = r.scope === 'designs' ? r.meta.interpreted.length : ask.chips.length;
          track(
            'studio_search_submitted',
            { chip_count: chipCount, text_length: ask.q?.length ?? 0, scope: ask.scope },
            'ST-03',
          );
          setCursor(r.next_cursor);
          setMore(r.next_cursor ? 'loaded' : 'end');
          setPhase(r.data.length === 0 ? 'empty' : 'results');
          if (r.scope === 'people') {
            setPeople(r.data);
            return;
          }
          setItems(r.data);
          setMeta(r.meta);
          // The server is the truth: its chips replace the set, and the field keeps the rest.
          const next = chipSet<Chip>([], { type: 'from_interpreted', chips: r.meta.interpreted });
          setChips(next);
          if (ask.q !== undefined) setQ(r.meta.residual);
          if (next.length > 0) {
            studioApi.related(next).then(
              (rel) => {
                if (mine === seq.current) setRelated(rel.data);
              },
              // Any answer but 200 hides the row (TC4.3: a retired chip answers 400).
              () => undefined,
            );
          }
        },
        (err: unknown) => {
          if (mine === seq.current) fail(err);
        },
      );
    },
    [offline],
  );

  /** The ST-01 feed in place (D-TC-72 edge case): the category's, or All. */
  const showFeed = useCallback(
    (cat: string | null) => {
      if (offline) return;
      const mine = ++seq.current;
      last.current = { feed: cat };
      setAsked(null);
      setMeta(null);
      setRelated([]);
      setItems([]);
      setCursor(null);
      setPhase('feed');
      setMore('loading');
      studioApi.feed({ category: cat, ...(realRef.current ? { realOnly: true } : {}) }).then(
        (page) => {
          if (mine !== seq.current) return;
          setItems(page.data);
          setCursor(page.next_cursor);
          setMore(page.data.length === 0 ? 'empty' : page.next_cursor ? 'loaded' : 'end');
        },
        (err: unknown) => {
          if (mine !== seq.current) return;
          if (err instanceof NetworkError) {
            setLimited(false);
            setPhase('error');
          } else setMore('error');
        },
      );
    },
    [offline],
  );

  /** Every search goes through here, from the first page. */
  const search = (want: Want, matchedByWords = false) => {
    stopSuggesting();
    sentence.clear();
    setByWords(matchedByWords);
    const text = usable(want.text);
    if (want.scope === 'people') {
      if (!text) {
        // Business names are words: with none, the People empty state, with no call.
        seq.current += 1;
        setAsked({ chips: want.chips, category: want.category, scope: 'people' });
        setPeople([]);
        setCursor(null);
        setPhase('empty');
        return;
      }
    } else if (!text && want.chips.length === 0) {
      showFeed(want.category);
      return;
    }
    run({
      q: text,
      chips: want.chips,
      category: want.category,
      scope: want.scope,
      ...(want.scope === 'designs' && realRef.current ? { realOnly: true } : {}),
    });
  };
  const want = (over: Partial<Want> = {}): Want => ({ text: q, chips, category, scope, ...over });

  const refusal = q.trim().length === 0 ? null : searchRefusal(q);

  const submit = () => {
    setTried(true);
    if (q.trim().length > 0 && refusal !== null) return;
    if (q.trim().length === 0 && chips.length === 0) return;
    const text = usable(q);
    // People search matches business names, so a sentence is read for designs only (SMC-10).
    if (sentence.on && text && scope === 'designs' && !offline) {
      stopSuggesting();
      last.current = null;
      sentence.read(text, { plain: () => search(want(), true), failed: fail });
      return;
    }
    search(want());
  };

  const retry = () => {
    const again = last.current;
    if (!again) submit();
    else if ('ask' in again) run(again.ask);
    else showFeed(again.feed);
  };
  // PT-10 FR-3: a report or block on a design opened from here asks the same search again.
  const again = useRef(retry);
  useEffect(() => {
    again.current = retry;
  });
  useEffect(() => onSafetyChange(() => last.current && again.current()), []);

  /** "Show results": the kept filters join the chips in use, and the sentence has done its work. */
  const show = ({ text, chips: kept, result }: Understanding) => {
    const { q: words = '' } = studioFindOf(kept, text);
    let set = chips;
    for (const c of kept)
      if (c.kind !== 'budget' && c.kind !== 'city')
        set = chipSet(set, { type: 'add', chip: asChip(c.kind, c.slug, c.label) });
    setChips(set);
    setQ(words);
    search(want({ chips: set, text: words }), result.reason !== undefined);
  };

  const onType = (v: string) => {
    sentence.clear();
    setQ(v);
    setTried(false);
    const word = lastWord(v);
    const on = v.trim().length > 0 && !offline && SUGGEST_TEXT.test(word);
    setTyping(on);
    if (on) setSuggest({ kind: 'loading' });
    else stopSuggesting();
  };

  const busy = phase !== 'idle';
  const pickCategory = (slug: string) => {
    const next = slug === category ? null : slug;
    setCategory(next);
    if (usable(q) || chips.length > 0 || busy) search(want({ category: next }));
  };

  const addChip = (chip: Chip, text: string) => {
    const next = chipSet(chips, { type: 'add', chip });
    setChips(next);
    setQ(text);
    search(want({ chips: next, text }));
  };

  const pickSuggestion = (row: StudioSuggestion, position: number) => {
    track('studio_suggest_used', { position }, 'ST-03');
    const text = withoutLastWord(q);
    if (row.kind === 'studio_category') {
      setCategory(row.slug);
      setQ(text);
      search(want({ category: row.slug, text }));
      return;
    }
    addChip(asChip(row.kind, row.slug, row.label), text);
  };

  const removeChip = (chip: Chip) => {
    const next = chipSet(chips, { type: 'remove', chip });
    setChips(next);
    search(want({ chips: next }));
  };

  const clear = () => {
    seq.current += 1;
    sentence.clear();
    stopSuggesting();
    setQ('');
    setTried(false);
    setChips([]);
    setCategory(null);
    setAsked(null);
    setItems([]);
    setPeople([]);
    setMeta(null);
    setRelated([]);
    setCursor(null);
    setPhase('idle');
  };

  /** "Clear all" empties the chip row; the words, if any, search on their own. */
  const clearAll = () => {
    sentence.clear();
    setChips([]);
    if (usable(q)) {
      search(want({ chips: [] }));
      return;
    }
    seq.current += 1;
    stopSuggesting();
    setAsked(null);
    setItems([]);
    setPeople([]);
    setMeta(null);
    setRelated([]);
    setCursor(null);
    setPhase('idle');
  };

  const pickScope = (next: StudioFindScope) => {
    if (next === scope) return;
    setScope(next);
    if (asked || phase === 'feed') search(want({ scope: next }));
  };

  const picked: FacetPick = useMemo(
    () => ({
      material: chips.filter((c) => c.kind === 'material').map((c) => c.slug),
      colour: chips.filter((c) => c.kind === 'colour_family').map((c) => c.slug),
    }),
    [chips],
  );
  const applyFacets = (next: FacetPick) => {
    setSheet(false);
    if (!facets) return;
    let set: Chip[] = chips.filter((c) => c.kind !== 'material' && c.kind !== 'colour_family');
    for (const g of facets.groups) {
      const slugs = next[g.kind];
      if (slugs.length > 0) track('studio_facet_applied', { kind: g.kind }, 'ST-03');
      for (const o of g.options)
        if (slugs.includes(o.slug))
          set = chipSet(set, { type: 'add', chip: asChip(FACET_CHIP[g.kind], o.slug, o.label) });
    }
    setChips(set);
    search(want({ chips: set }));
  };

  const next = () => {
    if (!cursor || more !== 'loaded') return;
    const mine = seq.current;
    setMore('loading');
    if (phase === 'feed' || !asked) {
      studioApi.feed({ category, ...(realRef.current ? { realOnly: true } : {}) }, cursor).then(
        (page) => {
          if (mine !== seq.current) return;
          setItems((shown) => {
            const seen = new Set(shown.map((d) => d.design.id));
            return [...shown, ...page.data.filter((d) => !seen.has(d.design.id))];
          });
          setCursor(page.next_cursor);
          setMore(page.next_cursor ? 'loaded' : 'end');
        },
        () => {
          if (mine === seq.current) setMore('error');
        },
      );
      return;
    }
    studioApi.find(asked, cursor).then(
      (r) => {
        if (mine !== seq.current) return;
        if (r.scope === 'people') {
          setPeople((shown) => {
            const seen = new Set(shown.map((p) => p.id));
            return [...shown, ...r.data.filter((p) => !seen.has(p.id))];
          });
        } else {
          setItems((shown) => {
            const seen = new Set(shown.map((d) => d.design.id));
            return [...shown, ...r.data.filter((d) => !seen.has(d.design.id))];
          });
        }
        setCursor(r.next_cursor);
        setMore(r.next_cursor ? 'loaded' : 'end');
      },
      () => {
        if (mine === seq.current) setMore('error');
      },
    );
  };

  const grid: MasonryItem[] = useMemo(
    () =>
      items.map((item) =>
        feedItem(item, {
          onPress: () => {
            track('studio_design_opened', { design_id: item.design.id, from: 'search' }, 'ST-03');
            router.push(studioItemHref(item));
          },
          saved: false,
        }),
      ),
    [items],
  );

  const pickPopular = (key: string) => {
    const position = popular.findIndex((c) => `${c.kind}:${c.slug}` === key);
    const chip = popular[position];
    if (!chip) return;
    track('studio_popular_used', { position }, 'ST-03');
    addChip(chip, q);
  };
  const pickRelated = (key: string) => {
    const position = related.findIndex((c) => `${c.kind}:${c.slug}` === key);
    const chip = related[position];
    if (!chip) return;
    track('studio_related_used', { position }, 'ST-03');
    addChip(chip, q);
  };

  const message =
    !tried || !refusal
      ? undefined
      : refusal === 'too_short'
        ? IDEAS.tooShort
        : refusal === 'too_long'
          ? IDEAS.tooLong
          : undefined;

  const categoryChips =
    categories.length > 0 ? (
      <FilterChips
        variant="room"
        wrap={phase === 'idle' || phase === 'searching'}
        group={STUDIO.searchCategories}
        chips={categories.map((c) => ({ id: c.slug, label: c.name }))}
        selected={category ? [category] : []}
        disabled={offline}
        onToggle={pickCategory}
      />
    ) : null;

  const askedWords = asked
    ? [asked.q, ...asked.chips.map((c) => c.label)].filter((w): w is string => Boolean(w))
    : [];
  const words = STUDIO.chipsFor(askedWords);
  const count = meta && !meta.truncated ? meta.result_count : null;
  const categoryName = categories.find((c) => c.slug === category)?.name;
  const tabs =
    asked || phase === 'feed' ? (
      <View style={s.tabs}>
        <Tabs tabs={SCOPES} value={scope} onChange={pickScope} />
      </View>
    ) : null;

  const resultsHeader = (
    <View style={s.resultsHead}>
      {categoryChips}
      {tabs}
      {scope === 'designs' && (asked || phase === 'feed') ? (
        <View style={s.inset}>
          <Switch
            label={STUDIO.realOnly}
            value={real.on}
            disabled={offline}
            disabledReason={offline ? STUDIO.realOnlyOffline : undefined}
            onChange={(next) => {
              real.set(next, 'search');
              realRef.current = next;
              if (phase === 'feed' || !asked) showFeed(category);
              else {
                const { realOnly: _was, ...rest } = asked;
                run(next ? { ...rest, realOnly: true } : rest);
              }
            }}
          />
        </View>
      ) : null}
      {phase === 'feed' || !asked ? null : scope === 'people' ? (
        <Text
          variant="small"
          accessibilityLiveRegion="polite"
          style={s.inset}
          testID="studio-count-line"
        >
          {STUDIO.peopleFor(words)}
        </Text>
      ) : (
        <Text
          variant="small"
          accessibilityLiveRegion="polite"
          style={s.inset}
          testID="studio-count-line"
        >
          {count === null ? STUDIO.resultsFor(words) : STUDIO.resultCount(count, words)}
        </Text>
      )}
      {byWords && scope === 'designs' && (phase === 'results' || phase === 'empty') ? (
        <Text variant="small" tone="secondary" style={s.inset} testID="studio-by-words">
          {UNDERSTOOD.simple}
        </Text>
      ) : null}
      {scope === 'designs' && related.length > 0 && phase === 'results' ? (
        <View style={s.rowBlock}>
          <Text variant="caption" tone="tertiary" style={s.inset}>
            {STUDIO.related}
          </Text>
          <FilterChips
            variant="search"
            group={STUDIO.related}
            chips={related.map((c) => ({ id: `${c.kind}:${c.slug}`, label: c.label }))}
            selected={[]}
            disabled={offline}
            onToggle={pickRelated}
          />
        </View>
      ) : null}
    </View>
  );

  const suggesting = typing && !offline && suggest.kind !== 'idle';
  const showPopular = !offline && popular.length > 0 && chips.length === 0 && q.trim().length === 0;

  let body;
  if (sentence.reading || sentence.understanding) {
    body = (
      <Understood
        understanding={sentence.understanding}
        busy={phase === 'searching'}
        disabled={offline}
        onRemove={sentence.remove}
        onClear={sentence.clear}
        onShow={show}
      />
    );
  } else if (suggesting) {
    body = (
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={s.suggest}>
        {/* The category chips stay in reach above the suggestions. */}
        <View style={phase === 'idle' || phase === 'searching' ? s.inset : undefined}>
          {categoryChips}
        </View>
        <SuggestionList state={suggest} onPick={pickSuggestion} />
      </ScrollView>
    );
  } else if ((phase === 'results' || phase === 'feed') && scope === 'designs') {
    body = (
      <MasonryGrid
        items={grid}
        status={more}
        listLabel={
          phase === 'feed'
            ? categoryName
              ? STUDIO.listFor(categoryName)
              : STUDIO.feedAll
            : STUDIO.resultsFor(words)
        }
        header={resultsHeader}
        offline={offline}
        onEndReached={next}
        onRetry={next}
        emptyVariant="empty"
        emptyReason="no_results"
      />
    );
  } else if (phase === 'results' && scope === 'people') {
    body = (
      <FlatList
        data={people}
        keyExtractor={(p) => p.id}
        accessibilityLabel={STUDIO.peopleFor(words)}
        ListHeaderComponent={resultsHeader}
        keyboardShouldPersistTaps="handled"
        onEndReached={next}
        onEndReachedThreshold={0.5}
        renderItem={({ item, index }) => (
          <PersonRow
            card={item}
            onPress={() => {
              track('studio_people_opened', { position: index }, 'ST-03');
              router.push({ pathname: '/professionals/[slug]', params: { slug: item.slug } });
            }}
          />
        )}
      />
    );
  } else {
    body = (
      <ScrollView contentContainerStyle={s.body} keyboardShouldPersistTaps="handled">
        {phase === 'empty' || phase === 'error' ? (
          <View style={s.flush}>{resultsHeader}</View>
        ) : (
          categoryChips
        )}
        {showPopular && (phase === 'idle' || phase === 'searching') ? (
          <View style={s.rowBlock} testID="studio-popular">
            <Text variant="caption" tone="tertiary">
              {STUDIO.popular}
            </Text>
            <FilterChips
              variant="search"
              wrap
              group={STUDIO.popular}
              chips={popular.map((c) => ({ id: `${c.kind}:${c.slug}`, label: c.label }))}
              selected={[]}
              onToggle={pickPopular}
            />
          </View>
        ) : null}
        {phase === 'idle' || phase === 'searching' ? (
          <Text variant="body" tone="secondary">
            {STUDIO.searchHint}
          </Text>
        ) : null}
        {phase === 'empty' && scope === 'people' ? (
          <View style={s.state}>
            <Text variant="title2" accessibilityLiveRegion="polite">
              {usable(asked?.q ?? '') ? STUDIO.peopleNone(words) : STUDIO.peopleEmpty}
            </Text>
            <Text variant="body" tone="secondary">
              {STUDIO.peopleEmptyBody}
            </Text>
          </View>
        ) : null}
        {phase === 'empty' && scope === 'designs' ? (
          <View style={s.state}>
            <Text variant="title2" accessibilityLiveRegion="polite">
              {STUDIO.noResults(words)}
            </Text>
            <Text variant="body" tone="secondary">
              {STUDIO.noResultsBody}
            </Text>
            {/* Only for the words that were searched: new ones being typed are not counted. */}
            <Relaxed
              options={
                asked && q.trim() === (meta?.residual ?? '')
                  ? chips.flatMap((c) => {
                      const { q: _typed, ...rest } = asked;
                      const text = usable(q);
                      const left = chipSet(chips, { type: 'remove', chip: c });
                      return text || left.length > 0
                        ? [
                            {
                              id: `${c.kind}:${c.slug}`,
                              label: c.label,
                              search: { ...rest, ...(text ? { q: text } : {}), chips: left },
                            },
                          ]
                        : [];
                    })
                  : []
              }
              count={studioApi.findCounts}
              disabled={offline}
              onPick={(o) => {
                const chip = chips.find((c) => `${c.kind}:${c.slug}` === o.id);
                if (chip) removeChip(chip);
              }}
            />
            <View style={s.start}>
              <Button label={STUDIO.clear} variant="secondary" fullWidth={false} onPress={clear} />
            </View>
          </View>
        ) : null}
        {phase === 'error' ? (
          <View style={s.state}>
            {limited ? (
              <Banner
                tone="warning"
                title={STUDIO.rateLimitedTitle}
                message={STUDIO.rateLimitedBody}
              />
            ) : (
              <Text variant="title2" accessibilityLiveRegion="polite">
                {IDEAS.searchFailedTitle}
              </Text>
            )}
            <View style={s.start}>
              <Button
                label={STUDIO.tryAgain}
                variant="secondary"
                fullWidth={false}
                disabled={offline}
                onPress={retry}
              />
            </View>
          </View>
        ) : null}
      </ScrollView>
    );
  }

  return (
    <SafeAreaView style={s.safe} edges={['top', 'bottom']}>
      <View style={s.top}>
        <ChipRow chips={chips} onRemove={removeChip} onClearAll={clearAll} disabled={offline} />
        <View style={s.head}>
          <IconButton icon="back" label="Back" onPress={() => router.back()} />
          <View style={s.field}>
            <SearchField
              value={q}
              onChangeText={onType}
              label={chips.length > 0 ? STUDIO.searchWithChips(chips.length) : STUDIO.search}
              placeholder={STUDIO.searchPlaceholder}
              autoFocus
              maxLength={100}
              searching={phase === 'searching' || sentence.reading}
              disabled={offline}
              disabledReason={offline ? STUDIO.searchOffline : undefined}
              caption={message}
              onSubmit={submit}
              onFilters={facets ? () => setSheet(true) : undefined}
              filterCount={picked.material.length + picked.colour.length}
            />
            {refusal === 'digits' && !offline ? (
              <View style={s.error}>
                <FieldMessage message={IDEAS.refusedDigits} />
              </View>
            ) : null}
          </View>
        </View>
      </View>
      {body}
      {facets ? (
        <StudioFacetSheet
          visible={sheet}
          facets={facets}
          picked={picked}
          onApply={applyFacets}
          onClose={() => setSheet(false)}
        />
      ) : null}
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: color.bgPage },
  top: { gap: space[8], paddingTop: space[8] },
  head: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[4],
    // The arrow's own 44 target supplies the rest of the margin, as in the page bar.
    paddingLeft: space[8],
    paddingRight: size.gutter,
  },
  field: { flex: 1 },
  error: { marginTop: space[8] },
  body: {
    paddingHorizontal: size.gutter,
    paddingTop: space[16],
    paddingBottom: space[24],
    gap: space[20],
  },
  flush: { marginHorizontal: -size.gutter },
  suggest: { paddingTop: space[16], paddingBottom: space[24], gap: space[12] },
  resultsHead: { gap: space[12], paddingBottom: space[16] },
  inset: { paddingHorizontal: size.gutter },
  tabs: { paddingHorizontal: size.gutter },
  rowBlock: { gap: space[8] },
  state: { gap: space[12] },
  start: { alignItems: 'flex-start' },
});
