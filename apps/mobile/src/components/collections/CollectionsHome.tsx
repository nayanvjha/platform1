import type { CollectionsHome as Home, TaxonomyKind, TaxonomyNode } from '@tatva/contracts';
import { router } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { track } from '@/lib/analytics';
import {
  ALL_DESIGNS_PATH,
  designHref,
  FAMILY_TITLES,
  loadCovers,
  loadHome,
  loadTree,
} from '@/lib/collections';
import { size, space } from '@/theme';
import { Button } from '../Button';
import { FilterChip } from '../Display';
import { MasonryGrid } from '../canvas/MasonryGrid';
import { SearchField } from '../SearchField';
import { ErrorState, Skeleton } from '../States';
import { Text } from '../Text';
import { collectionItem } from './CollectionTile';
import { COLLECTIONS } from './copy';
import { CoverGrid } from './CoverGrid';

/**
 * G-08 tasks 1 and 2: the collections home, as the Ideas tab segment and as `/collections`. The whole
 * library first, then rooms as covers, the other families as chips (only families with a live node),
 * then the sections the server returns, each already at its minimum (07 section 4): nothing is
 * padded, and an empty home says so plainly.
 */
export function CollectionsHomeView({ header }: { header?: React.ReactNode }) {
  const [home, setHome] = useState<Home | null>(null);
  const [nodes, setNodes] = useState<TaxonomyNode[]>([]);
  const [covers, setCovers] = useState<ReadonlyMap<string, string>>(new Map());
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const load = useCallback(
    () =>
      Promise.all([loadHome(), loadTree()]).then(
        ([h, t]) => {
          setHome(h);
          setNodes(t.data);
          setState('ready');
          track('collection_viewed', { kind: 'home' }, 'COL-01');
        },
        () => setState('error'),
      ),
    [],
  );
  useEffect(() => {
    void load();
    void loadCovers().then(setCovers);
  }, [load]);
  const sections = useMemo(
    () =>
      (home?.sections ?? []).map((s) => ({
        ...s,
        // The whole library has its own button at the top.
        tiles: s.tiles.filter((t) => t.path !== ALL_DESIGNS_PATH),
        grid: s.items.map((c) =>
          collectionItem(c, { onPress: () => router.push(designHref(c.id)), saved: false }),
        ),
      })),
    [home],
  );
  const live = new Set(nodes.map((n) => n.kind));
  // In the titles' own order: rooms first, never the alphabet's.
  const families = (Object.keys(FAMILY_TITLES) as TaxonomyKind[]).filter((k) => live.has(k));
  const rooms = nodes.filter((n) => n.kind === 'rooms');
  const whole = (home?.sections ?? []).some((s) =>
    s.tiles.some((t) => t.path === ALL_DESIGNS_PATH),
  );
  if (state === 'loading') return <Skeleton preset="card" />;
  if (state === 'error')
    return (
      <ErrorState
        title="Something went wrong"
        message="We couldn't load collections."
        onRetry={() => {
          setState('loading');
          void load();
        }}
      />
    );
  return (
    <View style={styles.body}>
      {header}
      {whole ? (
        <>
          <SearchField
            value=""
            onChangeText={() => undefined}
            label={COLLECTIONS.search}
            placeholder={COLLECTIONS.searchHint}
            onPressLink={() => router.push(`/collections/${ALL_DESIGNS_PATH}?find=1`)}
          />
          <Button
            label={COLLECTIONS.allDesigns}
            onPress={() => router.push(`/collections/${ALL_DESIGNS_PATH}`)}
          />
        </>
      ) : null}
      {rooms.length ? (
        <View style={styles.section} testID="section-rooms">
          <Text variant="title2" accessibilityRole="header">
            {COLLECTIONS.rooms}
          </Text>
          <CoverGrid
            entries={rooms.map((n) => ({ path: n.path, title: n.title }))}
            covers={covers}
          />
        </View>
      ) : null}
      {families.length ? (
        <View style={styles.section}>
          <Text variant="title2" accessibilityRole="header">
            {COLLECTIONS.browse}
          </Text>
          <View style={styles.families}>
            {families.map((k) => (
              <FilterChip
                key={k}
                label={FAMILY_TITLES[k]}
                selected={false}
                onPress={() => router.push(`/collections/${k}`)}
              />
            ))}
          </View>
        </View>
      ) : null}
      {sections.map((s) => (
        <View key={s.key} style={styles.section} testID={`section-${s.key}`}>
          <Text variant="title2" accessibilityRole="header">
            {s.title}
          </Text>
          {s.grid.length ? (
            <View style={styles.grid}>
              <MasonryGrid items={s.grid} status="end" listLabel={s.title} nested />
            </View>
          ) : null}
          {s.tiles.length ? (
            <CoverGrid
              entries={s.tiles.map((t) => ({ path: t.path, title: t.title, count: t.item_count }))}
              covers={covers}
            />
          ) : null}
        </View>
      ))}
      {families.length === 0 && sections.length === 0 ? (
        <Text tone="secondary" testID="collections-empty">
          {COLLECTIONS.emptyHome}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  // A nested grid measures the whole window and has its own outer margin, so it leaves the page's.
  grid: { marginHorizontal: -size.gutter },
  body: { gap: space[12] },
  section: { gap: space[8], marginTop: space[12] },
  families: { flexDirection: 'row', flexWrap: 'wrap', gap: space[8] },
});
