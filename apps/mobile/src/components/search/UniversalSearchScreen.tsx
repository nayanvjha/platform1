import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Icon } from '@tatva/icons/native';
import { Banner, ErrorState, Skeleton } from '@/components/States';
import { Button } from '@/components/Button';
import { IconButton } from '@/components/IconButton';
import { SearchField } from '@/components/SearchField';
import { Text } from '@/components/Text';
import { recheckConnection } from '@/lib/connection';
import { useScreenOffline } from '@/lib/screen-offline';
import { useFeatures } from '@/lib/features';
import {
  productsSearchable,
  recentHits,
  SEARCH_MIN_LENGTH,
  useUniversalSearch,
  type RecentHit,
  type SearchEntityKind,
  type SearchSection,
} from '@/lib/universal-search';
import { color, radius, size, space } from '@/theme';
import { SearchResultRow } from './SearchResultRow';

/**
 * Universal search (design parity 038-040): one search box over projects, the items in them, ideas,
 * collections (boards), professionals and products. Each group loads, empties and fails on its own, see
 * `apps/mobile/src/lib/universal-search.ts` for the fan-out and why no new backend search
 * infrastructure was needed. Before a search it lists what was opened from here in this session.
 * Offline there are no groups at all, only the reason and "Try again"; the words typed stay, and
 * the search runs by itself once the phone is connected. Project items and products each need
 * their own switch; the box names products only when they are searched.
 */
export const SEARCH_COPY = {
  label: 'Search Tatva',
  placeholder: 'Search projects, ideas, people, boards',
  placeholderShop: 'Search projects, ideas, people, products',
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
  empty: (kind: SearchEntityKind) => `No ${SECTION_EMPTY_NOUN[kind]} matched your search.`,
  failedTitle: "That didn't load",
  failedOffline: "You're offline. Reconnect to see this.",
  failedGeneric: 'Something went wrong on our side.',
};

const SECTION_EMPTY_NOUN: Record<SearchEntityKind, string> = {
  projects: 'projects',
  items: 'items in your projects',
  products: 'products',
  ideas: 'ideas',
  people: 'professionals',
  collections: 'boards',
};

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

function Section({ section }: { section: SearchSection }) {
  if (section.status === 'idle') return null;
  return (
    <View style={s.group} testID={`search-section-${section.kind}`}>
      <View style={s.groupHead}>
        <Text variant="title3" accessibilityRole="header" style={s.field}>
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
      {section.status === 'loading' ? (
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
      ) : section.hits.length === 0 ? (
        <Text variant="body" tone="secondary">
          {SEARCH_COPY.empty(section.kind)}
        </Text>
      ) : (
        <View>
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
        </View>
      )}
    </View>
  );
}

function Recent({ shop }: { shop: boolean }) {
  const [items, setItems] = useState(recentHits.list());
  useEffect(() => recentHits.subscribe(setItems), []);
  if (items.length === 0)
    return (
      <Text variant="body" tone="secondary">
        {shop ? SEARCH_COPY.promptShop : SEARCH_COPY.prompt}
      </Text>
    );
  return (
    <View style={s.group} testID="search-recent">
      <Text variant="title3" accessibilityRole="header">
        {SEARCH_COPY.recent}
      </Text>
      <View>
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
      </View>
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
        <View
          style={s.offlineTile}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        >
          <Icon name="offline" size={size.iconLg} color={color.textSecondary} />
        </View>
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
  // This page says why itself (design 040), so the app's own strip stays off it.
  const offline = useScreenOffline();
  const shop = productsSearchable(useFeatures());
  const [q, setQ] = useState('');
  const sections = useUniversalSearch(q, offline);
  const tooShort = q.trim().length > 0 && q.trim().length < SEARCH_MIN_LENGTH;
  const started = sections.some((x) => x.status !== 'idle');

  return (
    <SafeAreaView style={s.safe} edges={['top', 'bottom']}>
      <View style={s.head}>
        <IconButton
          icon="back"
          label={SEARCH_COPY.back}
          onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))}
        />
        <View style={s.field}>
          <SearchField
            value={q}
            onChangeText={setQ}
            label={SEARCH_COPY.label}
            placeholder={shop ? SEARCH_COPY.placeholderShop : SEARCH_COPY.placeholder}
            autoFocus
            maxLength={100}
            disabled={offline}
            caption={tooShort ? SEARCH_COPY.tooShort : undefined}
          />
        </View>
      </View>
      <ScrollView contentContainerStyle={s.body} keyboardShouldPersistTaps="handled">
        {offline ? (
          <Offline />
        ) : started ? (
          sections.map((section) => <Section key={section.kind} section={section} />)
        ) : (
          <Recent shop={shop} />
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
    paddingRight: space[16],
    paddingTop: space[8],
  },
  field: { flex: 1 },
  body: {
    paddingHorizontal: space[16],
    paddingTop: space[16],
    paddingBottom: space[24],
    gap: space[24],
  },
  group: { gap: space[8] },
  groupHead: { flexDirection: 'row', alignItems: 'center', gap: space[8] },
  offline: { alignItems: 'center', gap: space[16], paddingTop: space[40] },
  offlineTile: {
    width: size.target,
    height: size.target,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: size.hairline,
    borderColor: color.borderSubtle,
    borderRadius: radius.round,
  },
});
