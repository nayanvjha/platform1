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
import {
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
 * Universal search (design parity 038-040): one search box over Projects, Ideas, Professionals and
 * Collections (boards). Each group loads, empties and fails on its own, see
 * `apps/mobile/src/lib/universal-search.ts` for the fan-out and why no new backend search
 * infrastructure was needed. Before a search it lists what was opened from here in this session.
 * Offline there are no groups at all, only the reason and "Try again"; the words typed stay, and
 * the search runs by itself once the phone is connected. Products are not searched here yet, so
 * the box does not say they are.
 */
export const SEARCH_COPY = {
  label: 'Search Tatva',
  placeholder: 'Search projects, ideas, people, boards',
  back: 'Back',
  tooShort: 'Type at least 2 characters.',
  offlineTitle: "You're offline.",
  offlineBody: 'Search needs a connection. Try again when connected.',
  retry: 'Try again',
  prompt: 'Search your projects, saved ideas, professionals and boards.',
  recent: 'Recent',
  empty: (kind: SearchEntityKind) => `No ${SECTION_EMPTY_NOUN[kind]} matched your search.`,
  failedTitle: "That didn't load",
  failedOffline: 'You are offline. Reconnect to see this.',
  failedGeneric: 'Something went wrong on our side.',
};

const SECTION_EMPTY_NOUN: Record<SearchEntityKind, string> = {
  projects: 'projects',
  ideas: 'ideas',
  people: 'professionals',
  collections: 'boards',
};

/** In "Recent" the groups are mixed, so each line says what the row is (038). */
const RECENT_LINE: Record<SearchEntityKind, (hit: RecentHit) => string | null> = {
  projects: () => 'Project',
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
      <Text variant="title3" accessibilityRole="header">
        {section.title}
      </Text>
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

function Recent() {
  const [items, setItems] = useState(recentHits.list());
  useEffect(() => recentHits.subscribe(setItems), []);
  if (items.length === 0)
    return (
      <Text variant="body" tone="secondary">
        {SEARCH_COPY.prompt}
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
            placeholder={SEARCH_COPY.placeholder}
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
          <Recent />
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
  offline: { alignItems: 'center', gap: space[16], paddingTop: space[40] },
  offlineTile: {
    width: size.target,
    height: size.target,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: size.hairline,
    borderColor: color.borderSubtle,
    borderRadius: radius.ctl,
  },
});
