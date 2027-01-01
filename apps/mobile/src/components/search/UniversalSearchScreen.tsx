import { router } from 'expo-router';
import { useEffect, useState, type ReactNode } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useLargeText } from '@/components/ideas/search-hint';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Banner, ErrorState, Skeleton } from '@/components/States';
import { Button } from '@/components/Button';
import { IconButton } from '@/components/IconButton';
import { SearchField } from '@/components/SearchField';
import { Text } from '@/components/Text';
import { recheckConnection } from '@/lib/connection';
import { useScreenOffline } from '@/lib/screen-offline';
import { featureOn, useFeatures } from '@/lib/features';
import { FindLookEntry } from '@/components/visual-search/FindLookEntry';
import {
  productsSearchable,
  recentHits,
  SEARCH_MIN_LENGTH,
  useUniversalSearch,
  type RecentHit,
  type SearchEntityKind,
  type SearchSection,
} from '@/lib/universal-search';
import { searchV2On, takeHandedSearch } from '@/lib/search-scope';
import { color, size, space } from '@/theme';
import { BoardsResults } from './BoardsResults';
import { ScopeSwitch } from './ScopeSwitch';
import { PopularSearches, usePopularSearches } from './SearchSuggestions';
import { SEARCH_SCOPE } from './search-scope-copy';
import { SearchResultRow } from './SearchResultRow';

/**
 * Universal search (design parity 038-040): one search box over projects, the items in them, ideas,
 * collections (boards), professionals and products. Each group loads, empties and fails on its own, see
 * `apps/mobile/src/lib/universal-search.ts` for the fan-out and why no new backend search
 * infrastructure was needed. Before a search it lists what was opened from here in this session.
 * Offline there are no groups at all, only the reason and "Try again"; the words typed stay, and
 * the search runs by itself once the phone is connected. Project items and products each need
 * their own switch; the box names products only when they are searched.
 *
 * Atelier Refined: serif group names, rows ruled by hairlines, one page gutter. A group with no
 * match takes no room of its own; once every group has answered, one line at the end names them all.
 * While the member types, what was found stays and one placeholder at the end says more is coming.
 */
export const SEARCH_COPY = {
  label: 'Search Tatva',
  placeholder: 'Search projects, ideas, people, boards',
  placeholderShop: 'Search projects, ideas, people, products',
  /** Large text: the long ones would be cut short. */
  placeholderShort: 'Search',
  back: 'Back',
  tooShort: 'Type at least 2 characters.',
  offlineTitle: "You're offline.",
  offlineBody: 'Search needs a connection. Try again when connected.',
  retry: 'Try again',
  prompt: 'Search your projects, saved ideas, professionals and boards.',
  promptShop: 'Search your projects, saved ideas, professionals, boards and products.',
  recent: 'Recent',
  seeAll: 'See all',
  seeAllItems: 'See all items in your projects',
  /** The groups with no match, in one sentence: "No matches in ideas, boards or products." */
  empty: (kinds: SearchEntityKind[]) => `No matches in ${orList(kinds)}.`,
  nothing: (q: string) => `Nothing matched “${q}”`,
  nothingHint: 'Check the spelling, or try fewer words.',
  failedTitle: "That didn't load",
  failedOffline: "You're offline. Reconnect to see this.",
  failedGeneric: 'Something went wrong on our side.',
};

const SECTION_EMPTY_NOUN: Record<SearchEntityKind, string> = {
  projects: 'your projects',
  items: 'project items',
  products: 'products',
  ideas: 'ideas',
  people: 'professionals',
  collections: 'boards',
};

function orList(kinds: SearchEntityKind[]) {
  const nouns = kinds.map((k) => SECTION_EMPTY_NOUN[k]);
  const last = nouns.pop();
  return nouns.length > 0 ? `${nouns.join(', ')} or ${last}` : `${last}`;
}

/** In "Recent" the groups are mixed, so each line says what the row is (038). */
const RECENT_LINE: Record<SearchEntityKind, (hit: RecentHit) => string | null> = {
  projects: () => 'Project',
  items: (hit) => hit.meta,
  products: (hit) => hit.meta,
  ideas: (hit) => hit.meta,
  people: (hit) => hit.meta,
  collections: () => 'Board',
};

function open(kind: SearchEntityKind, hit: RecentHit | SearchSection['hits'][number]) {
  recentHits.add({ ...hit, kind });
  router.push(hit.href);
}

const isEmpty = (x: SearchSection) => x.status === 'ready' && x.hits.length === 0;

/** Result rows with a hairline above, between and below, as on Account. */
function Rows({ children }: { children: ReactNode[] }) {
  return (
    <View style={s.rows}>
      {children.map((row, i) => (
        <View key={i} style={s.row}>
          {row}
        </View>
      ))}
    </View>
  );
}

/** The end of the page: a placeholder while any group loads, then what found nothing, said once. */
function Tail({ sections, q }: { sections: SearchSection[]; q: string }) {
  const asked = sections.filter((x) => x.status !== 'idle');
  const empty = asked.filter(isEmpty);
  if (asked.some((x) => x.status === 'loading'))
    return (
      <View testID="search-loading">
        <Skeleton preset="row" lines={2} />
      </View>
    );
  if (empty.length === 0) return null;
  const all = empty.length === asked.length;
  return (
    <View style={s.group} accessibilityLiveRegion="polite" testID="search-no-matches">
      {all ? (
        <Text variant="title2" accessibilityRole="header">
          {SEARCH_COPY.nothing(q)}
        </Text>
      ) : null}
      <Text variant="small" tone="tertiary">
        {all ? SEARCH_COPY.nothingHint : SEARCH_COPY.empty(empty.map((x) => x.kind))}
      </Text>
    </View>
  );
}

function Section({ section }: { section: SearchSection }) {
  // While loading, a group shows what it had: the page must not jump at every letter.
  const loading = section.status === 'loading';
  if (section.status === 'idle' || isEmpty(section)) return null;
  if (loading && section.hits.length === 0 && !section.problem) return null;
  return (
    <View style={s.group} testID={`search-section-${section.kind}`}>
      <View style={s.groupHead}>
        <Text variant="title2" accessibilityRole="header" style={s.field}>
          {section.title}
        </Text>
        {section.kind === 'items' && section.hits.length > 0 ? (
          <Button
            label={SEARCH_COPY.seeAll}
            accessibilityLabel={SEARCH_COPY.seeAllItems}
            variant="tertiary"
            fullWidth={false}
            onPress={() => router.push('/library')}
          />
        ) : null}
      </View>
      {loading && section.hits.length === 0 ? (
        <Skeleton preset="row" lines={2} />
      ) : section.status === 'failed' ? (
        <ErrorState
          variant="region"
          title={SEARCH_COPY.failedTitle}
          message={
            section.problem?.kind === 'offline'
              ? SEARCH_COPY.failedOffline
              : SEARCH_COPY.failedGeneric
          }
          error={section.problem}
          onRetry={section.retry}
        />
      ) : (
        <Rows>
          {section.hits.map((hit) => (
            <SearchResultRow
              key={hit.id}
              kind={section.kind}
              hit={hit}
              line={hit.meta}
              onPress={() => open(section.kind, hit)}
              testID={`search-hit-${section.kind}-${hit.id}`}
            />
          ))}
        </Rows>
      )}
    </View>
  );
}

function Recent({ shop }: { shop: boolean }) {
  const [items, setItems] = useState(recentHits.list());
  useEffect(() => recentHits.subscribe(setItems), []);
  if (items.length === 0)
    return (
      <Text variant="title2" tone="secondary">
        {shop ? SEARCH_COPY.promptShop : SEARCH_COPY.prompt}
      </Text>
    );
  return (
    <View style={s.group} testID="search-recent">
      <Text variant="title2" accessibilityRole="header">
        {SEARCH_COPY.recent}
      </Text>
      <Rows>
        {items.map((hit) => (
          <SearchResultRow
            key={`${hit.kind}:${hit.id}`}
            kind={hit.kind}
            hit={hit}
            line={RECENT_LINE[hit.kind](hit)}
            onPress={() => open(hit.kind, hit)}
            testID={`search-recent-${hit.kind}-${hit.id}`}
          />
        ))}
      </Rows>
    </View>
  );
}

function Offline() {
  return (
    <>
      <Banner
        tone="neutral"
        icon="offline"
        title={SEARCH_COPY.offlineTitle}
        message={SEARCH_COPY.offlineBody}
      />
      <View style={s.offline}>
        <Button
          label={SEARCH_COPY.retry}
          variant="secondary"
          icon="refresh"
          fullWidth={false}
          onPress={recheckConnection}
        />
      </View>
    </>
  );
}

export function UniversalSearchScreen() {
  const large = useLargeText();
  // This page says why itself (design 040), so the app's own strip stays off it.
  const offline = useScreenOffline();
  const features = useFeatures();
  const shop = productsSearchable(features);
  // PT-06: "All" and "My boards" live here; the scope switch brings the words from the other two.
  const [handed] = useState(() => takeHandedSearch('all', 'boards'));
  const [picked, setPicked] = useState(handed?.place === 'boards');
  const inBoards = picked && searchV2On(features);
  const [q, setQ] = useState(handed?.text ?? '');
  // PT-06 step 1: an empty box offers the popular words in "All" too, where Search opens.
  const popular = usePopularSearches('ideas', searchV2On(features) && !offline && !inBoards);
  const sections = useUniversalSearch(q, offline, !inBoards);
  const tooShort = q.trim().length > 0 && q.trim().length < SEARCH_MIN_LENGTH;
  const started = sections.some((x) => x.status !== 'idle');

  return (
    <SafeAreaView style={s.safe} edges={['top', 'bottom']}>
      <View style={s.head}>
        <View style={s.back}>
          <IconButton
            icon="back"
            label={SEARCH_COPY.back}
            onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))}
          />
        </View>
        <View style={s.field}>
          <SearchField
            value={q}
            onChangeText={setQ}
            label={SEARCH_COPY.label}
            placeholder={
              large
                ? SEARCH_COPY.placeholderShort
                : inBoards
                  ? SEARCH_SCOPE.boardsPlaceholder
                  : shop
                    ? SEARCH_COPY.placeholderShop
                    : SEARCH_COPY.placeholder
            }
            autoFocus
            maxLength={100}
            disabled={offline}
            caption={tooShort ? SEARCH_COPY.tooShort : undefined}
          />
        </View>
        {featureOn(features, 'mvx_visual_search') ? <FindLookEntry disabled={offline} /> : null}
      </View>
      <ScopeSwitch
        value={inBoards ? 'boards' : 'all'}
        text={q}
        here={(place) => {
          if (place !== 'all' && place !== 'boards') return false;
          setPicked(place === 'boards');
          return true;
        }}
      />
      <ScrollView contentContainerStyle={s.body} keyboardShouldPersistTaps="handled">
        {offline ? (
          <Offline />
        ) : inBoards ? (
          <BoardsResults q={q} />
        ) : started ? (
          <>
            {sections.map((section) => (
              <Section key={section.kind} section={section} />
            ))}
            <Tail sections={sections} q={q.trim()} />
          </>
        ) : (
          <>
            <Recent shop={shop} />
            {q.trim() === '' ? (
              <PopularSearches chips={popular} onPick={(p) => setQ(p.label)} />
            ) : null}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: color.bgPage },
  head: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: space[4],
    paddingLeft: space[4],
    paddingRight: size.gutter,
    paddingTop: space[8],
  },
  // Centred on the box, which grows downwards when it has a caption.
  back: { height: size.search, justifyContent: 'center' },
  field: { flex: 1 },
  body: {
    paddingHorizontal: size.gutter,
    paddingTop: space[24],
    paddingBottom: space[40],
    gap: space[32],
  },
  group: { gap: space[8] },
  groupHead: { flexDirection: 'row', alignItems: 'center', gap: space[8] },
  rows: { borderBottomWidth: size.hairline, borderColor: color.borderSubtle },
  row: { borderTopWidth: size.hairline, borderColor: color.borderSubtle },
  offline: { alignItems: 'flex-start' },
});
