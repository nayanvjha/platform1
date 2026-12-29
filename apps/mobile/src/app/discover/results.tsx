import {
  DIRECTORY_BUDGET_LABEL,
  DIRECTORY_LANGUAGE_LABEL,
  normaliseSearchText,
  type CategoryRef,
} from '@tatva/contracts';
import { cityInSearch, cityName, citySlug, nobodyInCityLine } from '@tatva/core';
import { useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AppBar } from '@/components/AppBar';
import { Button } from '@/components/Button';
import { DISCOVER, RESULTS } from '@/components/discovery/copy';
import { FilterSheet } from '@/components/discovery/FilterSheet';
import { OrderingSheet } from '@/components/discovery/OrderingSheet';
import {
  CardList,
  CardSkeletons,
  OrderingFooter,
  RelatedTrades,
} from '@/components/discovery/ResultParts';
import { FilterChip, RemovableChip } from '@/components/Display';
import { Bone } from '@/components/pro/parts';
import { ProjectChip } from '@/components/projects/ProjectChip';
import { ScopeSwitch } from '@/components/search/ScopeSwitch';
import {
  PopularSearches,
  SearchSuggestions,
  splitLastWord,
  useSearchSuggestions,
  type SuggestPick,
} from '@/components/search/SearchSuggestions';
import { UNDERSTOOD } from '@/components/search/understood-copy';
import { STYLE_LIMIT } from '@/components/discovery/DirectoryFilters';
import { SearchField } from '@/components/SearchField';
import { Banner, ErrorState, useOffline } from '@/components/States';
import { Text } from '@/components/Text';
import { track } from '@/lib/analytics';
import { useAuth } from '@/lib/auth';
import { recheckConnection } from '@/lib/connection';
import { ideasApi } from '@/lib/ideas';
import { formatTime } from '@/lib/dates';
import { projectContextOn, useProjectContext } from '@/lib/project-context';
import { featureOn, useFeatures } from '@/lib/features';
import {
  applySentence,
  isSentence,
  readDirectorySentence,
  useTurns,
} from '@/lib/directory-sentence';
import { searchV2On, takeHandedSearch } from '@/lib/search-scope';
import {
  directoryExtras,
  directoryOn,
  fieldState,
  FILTER_WORDS,
  filterGroups,
  lastResultsFilters,
  takeHandedFilters,
  withoutFilter,
  NO_FILTERS,
  SEARCH_MAX,
  useListedTrades,
  useLiveCount,
  useLocalities,
  useResults,
  withoutInvalid,
  type Experience,
  type Filters,
} from '@/lib/discovery';
import { color, size, space } from '@/theme';

const SCREEN = 'H-31';
/** The trades offered under an empty, focused field (field state 2): the first six listed. */
const TRADE_SUGGESTIONS = 6;
/** The most areas one search takes. */
const AREA_LIMIT = 5;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** A city typed in the words is where to look, so an area or city chosen before it steps aside. */
const forWords = (f: Filters, words: string): Filters =>
  cityInSearch(words) ? { ...f, localityIds: [], city: null } : f;

/** Ids from H-30 (trade and area). The search text never travels in a route (MVP-D-077). */
function filtersFrom(params: { category?: string; locality?: string; years?: string }): Filters {
  const category = params.category && UUID.test(params.category) ? params.category : null;
  const localities = (params.locality ?? '')
    .split(',')
    .filter((id) => UUID.test(id))
    .slice(0, 5);
  const years = [3, 5, 10].find((n) => String(n) === params.years) as Experience | undefined;
  return { ...NO_FILTERS, categoryId: category, localityIds: localities, minYears: years ?? null };
}

/**
 * INT-01 FR-6: hands the project's city over once, as the directory's own filter, so a search opened
 * from a project starts where the home is. Draws nothing, and does nothing while the project
 * context or the directory is off, or when the project holds no city.
 */
function ProjectCity({ projectId, onCity }: { projectId: string; onCity: (slug: string) => void }) {
  const on = projectContextOn(useFeatures()) && directoryOn();
  const load = useProjectContext(on ? projectId : null);
  const place = load.status === 'ready' ? load.context.place?.city : undefined;
  const city = place ? citySlug(place) : null;
  const told = useRef(false);
  useEffect(() => {
    if (!city || told.current) return;
    told.current = true;
    onCity(city);
  }, [city, onCity]);
  return null;
}

/**
 * H-31 results and filters (DISCOVERY-002, 003, 008; P8 phase 3.6). Text search runs on the
 * search key through `POST /professionals/search`; there is no type-ahead. The text lives only in
 * this screen's state: never in the route, a chip, a heading or the offline cache. A list without
 * text is kept on the phone: opened again with no connection, the last one shows as "Saved results",
 * without verification marks, which may no longer stand (D-P9-71). Filters apply
 * from the sheet with the live count; each applied filter is a removable chip.
 */
export default function ResultsScreen() {
  const params = useLocalSearchParams<{
    focus?: string;
    category?: string;
    locality?: string;
    years?: string;
    run?: string;
    /** INT-01: the project this was opened from. Its name shows, and its city is chosen first. */
    project?: string;
  }>();
  const offline = useOffline();
  const trades = useListedTrades();
  const localities = useLocalities();
  const features = useFeatures();
  // PT-06 FR-4: a sentence is read into filters before it is searched for.
  const reads = directoryOn() && searchV2On(features) && featureOn(features, 'smc_nl_search');
  // PT-06: words brought by the scope switch run at once, as they did where they were typed.
  const [handed] = useState(() => {
    const words = takeHandedSearch('professionals')?.text ?? '';
    return { words, run: fieldState(words).sendable ? normaliseSearchText(words) : null };
  });
  const [text, setText] = useState(handed.words);
  const [first] = useState(() =>
    reads && handed.run && isSentence(handed.run) ? handed.run : null,
  );
  const [submitted, setSubmitted] = useState<string | null>(first ? null : handed.run);
  const [reading, setReading] = useState(false);
  /** The words the budget filter came from, and what was understood but cannot narrow this list. */
  const [said, setSaid] = useState<{ budget: string | null; notUsed: string[] } | null>(null);
  const [typing, setTyping] = useState(false);
  const suggestions = useSearchSuggestions(text, 'professionals', offline);
  const signedIn = useAuth().state.kind === 'signed_in';
  const [filters, setFilters] = useState<Filters>(
    () => (params.run === '1' ? takeHandedFilters() : null) ?? filtersFrom(params),
  );
  // Style names for the chips, read only once a style filter is in use.
  const [styleNames, setStyleNames] = useState<Record<string, string>>({});
  const styled = (filters.styleIds?.length ?? 0) > 0;
  useEffect(() => {
    if (!styled) return;
    let live = true;
    void (async () => {
      try {
        const r = await ideasApi.styles();
        if (live) setStyleNames(Object.fromEntries(r.data.map((s) => [s.id, s.name])));
      } catch {
        // The chip then says "Style".
      }
    })();
    return () => {
      live = false;
    };
  }, [styled]);
  // `run=1`: the H-30 filter sheet already chose, so the list runs at once (D-NG-01).
  const [ran, setRan] = useState(params.run === '1' || (handed.run !== null && first === null));
  const [sheet, setSheet] = useState<'filters' | 'ordering' | null>(null);
  const [draft, setDraft] = useState<Filters>(NO_FILTERS);
  const [cleared, setCleared] = useState(false);
  const r = useResults(ran ? { text: submitted, filters } : null, {
    screenId: SCREEN,
    cache: true,
    last: true,
  });
  // Nothing asked for yet and no connection: the last results come back, if the phone kept any.
  const asked = ran || text !== '';
  useEffect(() => {
    if (!offline || asked) return;
    let live = true;
    void lastResultsFilters().then((kept) => {
      if (!live || !kept) return;
      setFilters(kept);
      setRan(true);
    });
    return () => {
      live = false;
    };
  }, [offline, asked]);
  const count = useLiveCount(sheet === 'filters', draft, submitted, offline);
  const field = fieldState(text);

  if (r.problem?.kind === 'invalid_filter') {
    const next = withoutInvalid(filters, r.problem.fields);
    if (
      next.categoryId !== filters.categoryId ||
      next.localityIds.length !== filters.localityIds.length
    ) {
      setFilters(next);
      setCleared(true);
    }
  }

  // filter_applied after the sheet applies, with the count of the list it produced (13 §2.2).
  const pendingEvent = useRef<Filters | null>(null);
  const settled = r.status === 'ready' && !r.searching && r.meta !== null;
  useEffect(() => {
    const f = pendingEvent.current;
    if (!f || !settled || !r.meta) return;
    pendingEvent.current = null;
    track(
      'filter_applied',
      {
        filter_keys: [
          ...(f.categoryId ? ['category'] : []),
          ...(f.localityIds.length ? ['locality'] : []),
          ...(f.minYears ? ['years_min'] : []),
        ],
        category_id: f.categoryId,
        locality_id: f.localityIds[0] ?? null,
        years_min: f.minYears,
        result_count: r.meta.result_count,
      },
      SCREEN,
    );
  }, [settled, r.meta]);

  const limited = r.waitSeconds > 0;
  const locked = offline || limited;
  const takeTurn = useTurns();
  const run = (next: Filters, withText: string | null) => {
    // A later choice wins over a sentence still being read.
    takeTurn();
    setReading(false);
    // What was said about a sentence stands until the words or the budget are something else.
    if (withText !== submitted || next.budgetBand !== filters.budgetBand) setSaid(null);
    setCleared(false);
    setTyping(false);
    setFilters(next);
    setSubmitted(withText);
    setRan(true);
  };
  const currentText = () => (field.sendable ? normaliseSearchText(text) : null);
  /** Typed and ready, but not what the list below shows (or nothing has run yet). */
  const toRun = currentText() === submitted ? null : currentText();
  const readAndRun = async (words: string) => {
    const stillMine = takeTurn();
    setSaid(null);
    setTyping(false);
    setReading(true);
    const sentence = await readDirectorySentence(words);
    const styles = sentence?.styles.length
      ? await ideasApi.styles().then(
          (list) => list.data,
          () => [],
        )
      : [];
    if (!stillMine()) return;
    const base = forWords(filters, words);
    if (!sentence) return run(base, words);
    const { filters: next, rest } = applySentence(
      sentence,
      base,
      { trades: trades.value ?? [], areas: localities.value ?? [], styles },
      { areas: AREA_LIMIT, styles: STYLE_LIMIT },
    );
    const left = fieldState(rest).sendable ? normaliseSearchText(rest) : null;
    setText(left ?? '');
    run(next, left);
    setSaid({ budget: sentence.budget?.words ?? null, notUsed: sentence.notUsed });
  };
  const submit = () => {
    if (!field.sendable || locked) return;
    const words = normaliseSearchText(text);
    if (reads && isSentence(words)) void readAndRun(words);
    else run(forWords(filters, words), words);
  };
  // A sentence brought by the scope switch waits for the lists its filters are chosen from.
  const listsReady =
    (trades.value !== null || trades.failed) && (localities.value !== null || localities.failed);
  const firstRead = useRef(false);
  useEffect(() => {
    if (!first || !listsReady || locked || firstRead.current) return;
    firstRead.current = true;
    void readAndRun(first);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, with what the lists then hold
  }, [first, listsReady, locked]);
  const pickTrade = (t: CategoryRef) => {
    setText('');
    run({ ...filters, categoryId: t.id }, null);
  };
  /**
   * PT-06: a suggested trade, area or style becomes its filter, and the words before it stay typed.
   * Past the most areas or styles a search takes, the oldest one makes room for it.
   * One this screen has no filter for (a trade nobody is listed in) is searched for as a word.
   */
  const pickSuggestion = async (p: SuggestPick) => {
    const { before } = splitLastWord(text);
    const rest = fieldState(before).sendable ? normaliseSearchText(before) : null;
    const trade = p.kind === 'trade' ? trades.value?.find((t) => t.slug === p.slug) : undefined;
    const area = p.kind === 'area' ? localities.value?.find((l) => l.slug === p.slug) : undefined;
    const style =
      p.kind === 'style' && directoryOn()
        ? await ideasApi.styles().then(
            (r) => r.data.find((s) => s.slug === p.slug),
            () => undefined,
          )
        : undefined;
    const next: Filters | null = trade
      ? { ...filters, categoryId: trade.id }
      : area
        ? {
            ...filters,
            localityIds: [...new Set([...filters.localityIds, area.id])].slice(-AREA_LIMIT),
          }
        : style
          ? {
              ...filters,
              styleIds: [...new Set([...(filters.styleIds ?? []), style.id])].slice(-STYLE_LIMIT),
            }
          : null;
    if (next) {
      setText(rest ?? '');
      run(next, rest);
      return;
    }
    const words = normaliseSearchText([rest, p.label].filter(Boolean).join(' '));
    setText(words);
    run(filters, words);
  };
  const suggesting =
    typing &&
    !locked &&
    (suggestions.state.kind === 'loading' ||
      (suggestions.state.kind === 'rows' && suggestions.state.rows.length > 0));
  // The project's city runs the list at once. With no connection the kept results stay as they are.
  const project = signedIn && params.project && UUID.test(params.project) ? params.project : null;
  const chooseCity = useCallback(
    (city: string) => {
      if (offline) return;
      setFilters((f) => ({ ...f, city }));
      setRan(true);
    },
    [offline],
  );
  const changeFilters = (next: Filters) => (ran ? run(next, submitted) : setFilters(next));

  const tradeName = (id: string) => trades.value?.find((t) => t.id === id)?.name ?? null;
  const areaName = (id: string) => localities.value?.find((l) => l.id === id)?.name ?? null;
  const chips: { key: string; label: string; remove: () => void }[] = [];
  if (filters.categoryId && tradeName(filters.categoryId))
    chips.push({
      key: 'trade',
      label: tradeName(filters.categoryId)!,
      remove: () => changeFilters({ ...filters, categoryId: null }),
    });
  // Second, so the band and the words it came from are in sight before the row is scrolled (FR-7).
  if (filters.budgetBand)
    chips.push({
      key: 'budget',
      label: said?.budget
        ? RESULTS.budgetFrom(DIRECTORY_BUDGET_LABEL[filters.budgetBand], said.budget)
        : DIRECTORY_BUDGET_LABEL[filters.budgetBand],
      remove: () => changeFilters({ ...filters, budgetBand: null }),
    });
  for (const id of filters.localityIds) {
    const name = areaName(id);
    if (name)
      chips.push({
        key: id,
        label: name,
        remove: () =>
          changeFilters({ ...filters, localityIds: filters.localityIds.filter((x) => x !== id) }),
      });
  }
  if (filters.city)
    chips.push({
      key: 'city',
      label: cityName(filters.city),
      remove: () => changeFilters({ ...filters, city: null }),
    });
  if (filters.minYears)
    chips.push({
      key: 'years',
      label: RESULTS.years(filters.minYears),
      remove: () => changeFilters({ ...filters, minYears: null }),
    });
  // HZ-06 directory v2 filters, each removable on its own.
  for (const l of filters.languages ?? [])
    chips.push({
      key: `lang-${l}`,
      label: DIRECTORY_LANGUAGE_LABEL[l],
      remove: () =>
        changeFilters({ ...filters, languages: (filters.languages ?? []).filter((x) => x !== l) }),
    });
  if (filters.respondsWithin)
    chips.push({
      key: 'replies',
      label: `Replies within ${filters.respondsWithin} hours`,
      remove: () => changeFilters({ ...filters, respondsWithin: null }),
    });
  if (filters.pincode)
    chips.push({
      key: 'pincode',
      label: `Pincode ${filters.pincode}`,
      remove: () => changeFilters({ ...filters, pincode: null }),
    });
  for (const id of filters.styleIds ?? [])
    chips.push({
      key: `style-${id}`,
      label: styleNames[id] ?? 'Style',
      remove: () =>
        changeFilters({ ...filters, styleIds: (filters.styleIds ?? []).filter((x) => x !== id) }),
    });
  if (filters.minRating)
    chips.push({
      key: 'rating',
      label: `Rated ${filters.minRating} or more`,
      remove: () => changeFilters({ ...filters, minRating: null, includeNew: false }),
    });
  if (filters.matchSaved)
    chips.push({
      key: 'saved',
      label: 'Matching my saved ideas',
      remove: () => changeFilters({ ...filters, matchSaved: false }),
    });

  const caption =
    field.note === 'short'
      ? RESULTS.short
      : field.note === 'too_long'
        ? RESULTS.tooLong
        : field.note === 'digits'
          ? RESULTS.digits
          : undefined;
  const items = r.items ?? [];
  const samples = items.some((c) => c.is_sample);
  const meta = r.meta;
  const total = meta?.result_count ?? items.length;
  const elsewhere = nobodyInCityLine(meta?.ordering_explained?.split('\n') ?? []);
  // Words that are no filter ("Noida") can be what empties the list: say what is there without them.
  const wordsHide =
    ran &&
    settled &&
    !r.fromCache &&
    !locked &&
    !!submitted &&
    filterGroups(filters) > 0 &&
    !items.length;
  const withoutWords = useLiveCount(wordsHide, filters, null, offline);
  // What each filter hides (HZ-06 FR-7), beside the chips that clear them and when nothing matches.
  const relax =
    r.searching || r.fromCache || locked
      ? []
      : (directoryExtras(meta)?.relax ?? []).map((x) => (
          <Button
            key={x.filter}
            label={RESULTS.relax(FILTER_WORDS[x.filter], x.count - total)}
            variant={items.length === 0 ? 'secondary' : 'tertiary'}
            size={items.length === 0 ? undefined : 'sm'}
            fullWidth={items.length === 0}
            onPress={() => run(withoutFilter(filters, x.filter), submitted)}
          />
        ));

  let body: React.ReactNode = null;
  if ((reading || (first && !listsReady && !offline)) && !ran) {
    body = <CardSkeletons label={RESULTS.loading} />;
  } else if (!ran) {
    body =
      text.length === 0 && trades.value && trades.value.length > 0 ? (
        <View style={styles.suggest}>
          <Text variant="eyebrow" tone="tertiary">
            {RESULTS.byTrade}
          </Text>
          <View style={styles.chips}>
            {trades.value.slice(0, TRADE_SUGGESTIONS).map((t) => (
              <FilterChip key={t.id} label={t.name} selected={false} onPress={() => pickTrade(t)} />
            ))}
          </View>
          <PopularSearches chips={suggestions.popular} onPick={(p) => void pickSuggestion(p)} />
        </View>
      ) : text.length === 0 && trades.value && trades.value.length === 0 ? (
        // No trade is listed, so no professional is public yet (HZ-02 gate or a new city): say so
        // instead of an empty page (RMX3782 walk, 20 Dec 2026).
        <View style={styles.zero} testID="results-none-listed">
          <Text variant="body">{DISCOVER.emptyArea('Gurugram')}</Text>
          <Text variant="small" tone="secondary">
            {DISCOVER.emptyAreaBody}
          </Text>
        </View>
      ) : null;
  } else if (r.status === 'loading') {
    body = <CardSkeletons label={RESULTS.loading} />;
  } else if (r.status === 'failed') {
    body = (
      <ErrorState
        variant="region"
        title={RESULTS.failed}
        message={RESULTS.failedBody}
        onRetry={limited ? undefined : r.retry}
      />
    );
  } else if (items.length === 0) {
    const related = meta?.suggestions?.related_categories ?? [];
    const all = meta?.suggestions?.all_gurugram ?? null;
    body =
      submitted && filterGroups(filters) === 0 ? (
        <View style={styles.zero}>
          <Text variant="body">{RESULTS.noText(submitted)}</Text>
          <Text variant="small" tone="secondary">
            {RESULTS.noTextHelp}
          </Text>
          <RelatedTrades trades={related} onPick={pickTrade} label="" />
        </View>
      ) : (
        <View style={styles.zero}>
          <Text variant="body">{RESULTS.noFilters}</Text>
          {wordsHide && withoutWords.state === 'ready' && withoutWords.total > 0 ? (
            <Button
              label={RESULTS.relax(`"${submitted}"`, withoutWords.total)}
              variant="secondary"
              onPress={() => {
                setText('');
                run(filters, null);
              }}
            />
          ) : null}
          {relax}
          <RelatedTrades trades={related} onPick={pickTrade} />
          {filters.localityIds.length > 0 && all && all.count > 0 ? (
            <Button
              label={DISCOVER.searchAll(all.count)}
              onPress={() => run({ ...filters, localityIds: [] }, submitted)}
            />
          ) : null}
          <Button
            label={RESULTS.clearAllFilters}
            variant="tertiary"
            onPress={() => run(NO_FILTERS, submitted)}
          />
        </View>
      );
  } else {
    body = (
      <View style={styles.results}>
        {r.problem?.kind === 'failed' ? (
          <Banner
            tone="warning"
            title={RESULTS.keptFailed}
            action={
              <Button
                label={DISCOVER.retry}
                variant="secondary"
                size="sm"
                fullWidth={false}
                onPress={r.retry}
              />
            }
          />
        ) : null}
        <CardList
          shortlist={signedIn}
          items={items}
          saved={r.fromCache}
          more={r.more}
          hasMore={!!r.nextCursor}
          onLoadMore={r.loadMore}
          disabled={locked}
          from={SCREEN}
        />
        {!r.nextCursor && !r.fromCache ? (
          <OrderingFooter
            line={total === 1 ? RESULTS.seenOne(samples) : RESULTS.seenAll(total, samples)}
            onOrdering={() => setSheet('ordering')}
          />
        ) : null}
      </View>
    );
  }

  // The words as typed can always be searched for, suggestions or not.
  const runTyped =
    toRun !== null && !locked ? (
      <Button label={RESULTS.searchFor(text.trim())} variant="secondary" onPress={submit} />
    ) : null;
  const showCount = ran && r.status === 'ready' && items.length > 0;
  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
      <AppBar variant="back" />
      <View style={styles.header}>
        {project ? (
          <>
            <ProjectChip projectId={project} />
            <ProjectCity key={project} projectId={project} onCity={chooseCity} />
          </>
        ) : null}
        <SearchField
          value={text}
          onChangeText={(v) => {
            setText(v);
            setTyping(true);
          }}
          label={RESULTS.label}
          placeholder={RESULTS.placeholder}
          searching={reading || (r.searching && ran)}
          onSubmit={submit}
          autoFocus={params.focus === '1'}
          maxLength={SEARCH_MAX}
          caption={caption}
          disabled={locked}
          disabledReason={offline ? DISCOVER.offline : undefined}
          onFilters={() => {
            setDraft(filters);
            setSheet('filters');
          }}
          filterCount={filterGroups(filters)}
        />
        <ScopeSwitch value="professionals" text={text} inset={false} />
        {r.searching && ran && items.length > 0 ? (
          <Bone width="45%" height={space[16]} />
        ) : showCount ? (
          <Text variant="label" accessibilityLiveRegion="polite" numberOfLines={1}>
            {r.fromCache ? RESULTS.saved : RESULTS.count(total)}
          </Text>
        ) : null}
        {chips.length > 0 ? (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.chipRow}
          >
            {chips.map((c) => (
              <RemovableChip
                key={c.key}
                label={c.label}
                onRemove={locked ? () => undefined : c.remove}
              />
            ))}
            <Button
              label={RESULTS.clearAll}
              variant="tertiary"
              size="sm"
              fullWidth={false}
              disabled={locked}
              onPress={() => changeFilters(NO_FILTERS)}
            />
          </ScrollView>
        ) : null}
        {said && said.notUsed.length > 0 ? (
          <Text variant="small" tone="secondary" testID="results-not-used">
            {`${UNDERSTOOD.notHere}: ${said.notUsed.join(', ')}`}
          </Text>
        ) : null}
        {elsewhere && items.length > 0 && !r.searching ? (
          <Text variant="small" tone="secondary" testID="results-elsewhere">
            {elsewhere}
          </Text>
        ) : null}
        {relax.length > 0 && items.length > 0 ? (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.chipRow}
            testID="results-relax"
          >
            {relax}
          </ScrollView>
        ) : null}
      </View>
      <ScrollView
        contentContainerStyle={suggesting ? styles.suggesting : styles.scroll}
        keyboardShouldPersistTaps="handled"
      >
        {suggesting ? (
          <>
            {runTyped ? <View style={styles.typed}>{runTyped}</View> : null}
            <SearchSuggestions state={suggestions.state} onPick={(p) => void pickSuggestion(p)} />
          </>
        ) : null}
        <View style={suggesting ? styles.hidden : styles.column}>
          {limited ? <Banner tone="warning" title={DISCOVER.waitBanner(r.waitSeconds)} /> : null}
          {cleared ? <Banner tone="info" title={DISCOVER.invalid} /> : null}
          {offline && r.loadedAt ? (
            <Text variant="caption" tone="tertiary">
              {DISCOVER.lastUpdated(formatTime(r.loadedAt))}
            </Text>
          ) : null}
          {suggesting ? null : runTyped}
          {offline && r.status === 'idle' ? (
            <Button label={DISCOVER.retry} variant="secondary" onPress={recheckConnection} />
          ) : null}
          {body}
        </View>
      </ScrollView>
      <FilterSheet
        signedIn={signedIn}
        ratingFilter={directoryExtras(meta)?.rating_filter}
        visible={sheet === 'filters'}
        onClose={() => setSheet(null)}
        trades={trades.value ?? []}
        areas={localities.value ?? []}
        draft={draft}
        onChange={setDraft}
        count={count}
        onApply={() => {
          pendingEvent.current = draft;
          setSheet(null);
          run(draft, currentText());
        }}
      />
      <OrderingSheet
        visible={sheet === 'ordering'}
        onClose={() => setSheet(null)}
        text={meta?.ordering_explained ?? null}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: color.bgPage },
  header: {
    gap: space[8],
    paddingHorizontal: size.gutter,
    paddingBottom: space[12],
    borderBottomWidth: size.hairline,
    borderBottomColor: color.borderSubtle,
    width: '100%',
    maxWidth: size.readingMax,
    alignSelf: 'center',
  },
  chipRow: { gap: space[8], alignItems: 'center' },
  scroll: { paddingHorizontal: size.gutter, paddingTop: space[16], paddingBottom: space[48] },
  suggesting: { paddingTop: space[16], paddingBottom: space[48], gap: space[24] },
  typed: { paddingHorizontal: size.gutter },
  hidden: { display: 'none' },
  column: { width: '100%', maxWidth: size.readingMax, alignSelf: 'center', gap: space[16] },
  suggest: { gap: space[12] },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space[8] },
  results: { gap: space[16] },
  zero: { gap: space[12] },
});
