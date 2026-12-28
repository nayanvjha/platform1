import {
  ideasSearchOf,
  type IdeasSearchFilters,
  type RoomType,
  type Style,
} from '@tatva/contracts';
import { ROOM_LABEL } from '@tatva/core';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ApiError, NetworkError } from '@/lib/api';
import {
  ideasApi,
  ideasSearchSession,
  needsPost,
  recentSearches,
  searchRefusal,
} from '@/lib/ideas';
import { takeHandedSearch } from '@/lib/search-scope';
import { color, size, space } from '@/theme';
import { Button } from '../Button';
import { FilterChips } from '../canvas/FilterChips';
import { ListRow } from '../Display';
import { FieldMessage } from '../FieldMessage';
import { IconButton } from '../IconButton';
import { SearchField } from '../SearchField';
import { useOffline } from '../States';
import { Text } from '../Text';
import { ScopeSwitch } from '../search/ScopeSwitch';
import {
  PopularSearches,
  SearchSuggestions,
  splitLastWord,
  useSearchSuggestions,
  type SuggestPick,
} from '../search/SearchSuggestions';
import { Understood, useUnderstanding, type Understanding } from '../search/Understood';
import { useSearchHint } from './search-hint';
import { IDEAS } from './copy';
import { track } from '@/lib/analytics';

/** What a suggested word filters by, or null for one that is only searched for. */
function filterOf({ kind, slug }: SuggestPick): IdeasSearchFilters | null {
  switch (kind) {
    case 'room':
      return { room: [slug as RoomType] };
    case 'style':
      return { style: [slug] };
    case 'trade':
      return { category: slug };
    case 'area':
      return { locality: [slug] };
    case 'city':
      return { city: slug };
    case 'colour_family':
      return { colour_family: [slug] };
    case 'material':
      return { material: [slug] };
    default:
      return null;
  }
}

const ROOMS = Object.keys(ROOM_LABEL) as RoomType[];

/**
 * C-03 focus page (MB-5, prompt 06 section 9; tatva-canvas `fpage()`): the search field with
 * Cancel, "Recent searches" (this session, six at most, each removable) and Rooms and Styles
 * suggestion chips. The keyboard search key submits; no bronze button is drawn here. The text
 * travels only in a POST body; the search is kept for the session and C-01 shows the results with
 * what the server understood as removable chips. A suggestion chip applies at once: with valid
 * text it narrows that search, without text it is a filters-only search C-01 reads from the feed.
 * Filters live in the "Filter ideas" sheet on C-01. Offline: field, recents and chips disabled
 * with "Connect to search." The answer to the submit is handed to C-01 with the search, so the
 * results page shows it without asking again (A2 T-E12). A long number is refused as an error
 * with an icon (T-E10); a 429 says to wait a minute (T-E06). SMC-10, while `smc_nl_search` is on:
 * a submit first shows the filters read in the words, and "Show results" searches with those kept.
 * PT-06, while `mvx_search_v2` is on: the scope switch under the field, Tatva's own words suggested
 * from the second letter and the popular ones before it. Reached by the switch, a search goes on to
 * the Ideas feed, which is not the screen behind this one.
 */
export function SearchScreen() {
  const searchHint = useSearchHint(true);
  const start = ideasSearchSession.get();
  const offline = useOffline();
  const [handed] = useState(() => takeHandedSearch('ideas'));
  const [q, setQ] = useState(handed?.text || (start?.q ?? ''));
  // Words brought by the scope switch are being typed too, so their suggestions show at once.
  const [typing, setTyping] = useState(Boolean(handed?.text));
  const suggestions = useSearchSuggestions(q, 'ideas', offline);
  const toResults = () => (handed ? router.navigate('/canvas') : router.back());
  const [submitting, setSubmitting] = useState(false);
  const [failed, setFailed] = useState<'failed' | 'rate_limited' | null>(null);
  const [styles, setStyles] = useState<Style[]>([]);
  const [recent, setRecent] = useState<readonly string[]>(recentSearches.list());

  useEffect(() => recentSearches.subscribe(setRecent), []);
  useEffect(() => {
    ideasApi.styles().then(
      (r) => setStyles(r.data),
      () => setStyles([]),
    );
  }, []);

  const refusal = q.trim().length === 0 ? null : searchRefusal(q);
  const valid = q.trim().length > 0 && refusal === null;

  /** Sends the text (with any filters) and returns to C-01 with the search kept. */
  const submit = (
    text: string,
    filters: IdeasSearchFilters,
    labels = start?.labels,
    typed = text,
    byWords = false,
  ) => {
    if (submitting || offline) return;
    setSubmitting(true);
    setFailed(null);
    void ideasApi.search(text, filters).then(
      (r) => {
        // MB-7 (21/12 M-02): counts only, never the text.
        track(
          'ideas_search_submitted',
          { chip_count: r.meta.interpreted.length, text_length: text.trim().length },
          'C-03',
        );
        recentSearches.add(typed);
        ideasSearchSession.set(
          {
            q: text,
            filters,
            chips: r.meta.interpreted,
            residual: r.meta.residual,
            labels,
            ...(byWords ? { byWords } : {}),
          },
          r,
        );
        setSubmitting(false);
        toResults();
      },
      (err: unknown) => {
        setSubmitting(false);
        if (err instanceof NetworkError) return;
        setFailed(
          err instanceof ApiError && err.code === 'RATE_LIMITED' ? 'rate_limited' : 'failed',
        );
      },
    );
  };

  const sentence = useUnderstanding('ideas');
  /** Reads the words into filters first (SMC-10), or searches at once while that is off. */
  const ask = (text: string) => {
    if (offline) return;
    if (!sentence.on) {
      submit(text, start?.filters ?? {});
      return;
    }
    // The sentence could not be read, so the words are matched as they stand, and the results say so.
    const plain = () => submit(text, start?.filters ?? {}, start?.labels, text, true);
    setFailed(null);
    sentence.read(text, {
      plain,
      failed: (err) => {
        if (err instanceof ApiError) setFailed('rate_limited');
      },
    });
  };

  const show = ({ text, chips, result }: Understanding) => {
    const byWords = result.reason !== undefined;
    const { q: words = '', filters: read } = ideasSearchOf(chips, text);
    const filters = { ...start?.filters, ...read };
    const names = Object.fromEntries(chips.map((c) => [`${c.kind}:${c.slug}`, c.label]));
    const labels = { ...start?.labels, ...names };
    if (words || needsPost(filters)) {
      submit(words, filters, labels, text, byWords);
      return;
    }
    // Filters the feed knows: C-01 reads it, as for a suggestion chip.
    recentSearches.add(text);
    ideasSearchSession.set({
      q: '',
      filters,
      chips: [],
      residual: '',
      labels,
      ...(byWords ? { byWords } : {}),
    });
    toResults();
  };

  const onSubmit = () => {
    if (valid) ask(q);
  };

  /** A Rooms or Styles suggestion: narrows valid text, else applies as a filters-only search. */
  const suggest = (
    picked: IdeasSearchFilters,
    names: Record<string, string>,
    text = valid ? q : '',
  ) => {
    // The chip joins the filters already chosen in the sheet (a room or style replaces its kind).
    const filters = { ...start?.filters, ...picked };
    const labels = { ...start?.labels, ...names };
    if (text || needsPost(filters)) {
      submit(text, filters, labels);
      return;
    }
    ideasSearchSession.set({ q: '', filters, chips: [], residual: '', labels });
    toResults();
  };

  /** PT-06: a suggested or popular word takes the place of the one being typed. */
  const pick = (p: SuggestPick) => {
    const { before } = splitLastWord(q);
    const rest = searchRefusal(before) === null ? before.trim() : '';
    const filter = filterOf(p);
    if (filter) suggest(filter, { [`${p.kind}:${p.slug}`]: p.label }, rest);
    else submit([rest, p.label].filter(Boolean).join(' '), start?.filters ?? {});
  };
  const suggesting =
    typing &&
    (suggestions.state.kind === 'loading' ||
      (suggestions.state.kind === 'rows' && suggestions.state.rows.length > 0));

  const message =
    refusal === 'too_short'
      ? IDEAS.tooShort
      : refusal === 'too_long'
        ? IDEAS.tooLong
        : failed === 'rate_limited'
          ? IDEAS.rateLimited
          : failed === 'failed'
            ? IDEAS.searchFailed
            : undefined;

  return (
    <SafeAreaView style={s.safe} edges={['top', 'bottom']}>
      <View style={s.head}>
        <View style={s.field}>
          <SearchField
            value={q}
            onChangeText={(v) => {
              setQ(v);
              setTyping(true);
              setFailed(null);
              // Filters read from other words would mislead.
              sentence.clear();
            }}
            label={IDEAS.searchLabel}
            placeholder={searchHint}
            autoFocus
            maxLength={100}
            searching={submitting || sentence.reading}
            disabled={offline}
            disabledReason={offline ? IDEAS.searchOfflineShort : undefined}
            caption={refusal === 'digits' ? undefined : message}
            onSubmit={onSubmit}
          />
          {refusal === 'digits' && !offline ? (
            <View style={s.error}>
              <FieldMessage message={IDEAS.refusedDigits} />
            </View>
          ) : null}
        </View>
        <Button
          label={IDEAS.cancel}
          variant="tertiary"
          fullWidth={false}
          onPress={() => router.back()}
        />
      </View>
      <ScopeSwitch value="ideas" text={q} />
      {sentence.reading || sentence.understanding ? (
        <Understood
          understanding={sentence.understanding}
          busy={submitting}
          disabled={offline}
          onRemove={sentence.remove}
          onClear={sentence.clear}
          onShow={show}
        />
      ) : suggesting ? (
        <ScrollView contentContainerStyle={s.suggest} keyboardShouldPersistTaps="handled">
          <SearchSuggestions state={suggestions.state} onPick={pick} />
        </ScrollView>
      ) : (
        <ScrollView contentContainerStyle={s.body} keyboardShouldPersistTaps="handled">
          {recent.length > 0 ? (
            <View style={s.group}>
              <Text variant="eyebrow" tone="secondary">
                {IDEAS.recentTitle}
              </Text>
              <View>
                {recent.map((r) => (
                  <ListRow
                    key={r}
                    icon="status-pending"
                    title={r}
                    dense
                    disabled={offline}
                    onPress={() => {
                      setQ(r);
                      ask(r);
                    }}
                    trailing={
                      <IconButton
                        icon="close"
                        label={IDEAS.removeRecent(r)}
                        iconSize={size.iconMd}
                        disabled={offline}
                        onPress={() => recentSearches.remove(r)}
                      />
                    }
                  />
                ))}
              </View>
              <View style={s.start}>
                <Button
                  label={IDEAS.clearRecent}
                  variant="tertiary"
                  size="sm"
                  fullWidth={false}
                  disabled={offline}
                  onPress={() => recentSearches.clear()}
                />
              </View>
            </View>
          ) : null}
          <PopularSearches chips={suggestions.popular} onPick={pick} />
          <View style={s.group}>
            <Text variant="eyebrow" tone="secondary">
              {IDEAS.focusRooms}
            </Text>
            <FilterChips
              variant="room"
              wrap
              disabled={offline}
              chips={ROOMS.map((r) => ({ id: r, label: ROOM_LABEL[r] }))}
              selected={[]}
              onToggle={(id) => suggest({ room: [id as RoomType] }, {})}
            />
          </View>
          {styles.length > 0 ? (
            <View style={s.group}>
              <Text variant="eyebrow" tone="secondary">
                {IDEAS.focusStyles}
              </Text>
              <FilterChips
                variant="style"
                wrap
                disabled={offline}
                chips={styles.map((st) => ({ id: st.slug, label: st.name }))}
                selected={[]}
                onToggle={(id) => {
                  const name = styles.find((st) => st.slug === id)?.name ?? id;
                  suggest({ style: [id] }, { [`style:${id}`]: name });
                }}
              />
            </View>
          ) : null}
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: color.bgPage },
  head: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[4],
    paddingHorizontal: size.gutter,
    paddingTop: space[8],
  },
  field: { flex: 1 },
  error: { marginTop: space[8] },
  body: {
    paddingHorizontal: size.gutter,
    paddingTop: space[16],
    paddingBottom: space[24],
    gap: space[24],
  },
  suggest: { paddingTop: space[16], paddingBottom: space[24], gap: space[24] },
  group: { gap: space[12] },
  start: { alignItems: 'flex-start' },
});
