import { HomesPage, type HomeStory, type RoomType, type StyleList } from '@tatva/contracts';
import { ROOM_LABEL } from '@tatva/core';
import { router } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Button } from '@/components/Button';
import { Radio } from '@/components/Choice';
import { DISCOVER } from '@/components/discovery/copy';
import { FilterChip, ListRow } from '@/components/Display';
import { EmptyState } from '@/components/EmptyState';
import { BottomSheet } from '@/components/Overlays';
import { ErrorState, useOffline } from '@/components/States';
import { Text } from '@/components/Text';
import { communityFollowsApi, NO_HOME_FILTERS, type HomeFilters } from '@/lib/community-follows';
import { formatTime } from '@/lib/dates';
import { discoveryApi, usePublicRead } from '@/lib/discovery';
import { ideasApi } from '@/lib/ideas';
import { space } from '@/theme';
import { cityWords, HomeStoryBones, HomeStoryCard, MoreButton } from './HomeStoryCard';
import { HOMES } from './homes-copy';
import { useMorePages } from './use-more-pages';
import { onSafetyChange } from '@/lib/safety';

type Group = keyof HomeFilters;
interface Option {
  value: string;
  label: string;
}

const ROOMS: Option[] = Object.entries(ROOM_LABEL).map(([value, label]) => ({ value, label }));
const idOf = (s: HomeStory) => s.project_id;

/**
 * PT-09 FR-2 Homes: published homes of verified professionals, newest first, by city, room and
 * style. Offline the last page this phone read shows, and the filters wait for a connection.
 */
export function HomesList() {
  const offline = useOffline();
  const [filters, setFilters] = useState<HomeFilters>(NO_HOME_FILTERS);
  const filtered = Boolean(filters.city || filters.room || filters.style);
  const read = usePublicRead(
    `community-homes:${filters.city ?? ''}:${filters.room ?? ''}:${filters.style ?? ''}`,
    () => communityFollowsApi.homes(filters),
    HomesPage,
  );
  const load = useCallback(
    (cursor: string) => communityFollowsApi.homes(filters, cursor),
    [filters],
  );
  const pages = useMorePages(read.data, load, idOf);
  // PT-10 FR-3: a report or block anywhere reads the homes again.
  const retry = read.retry;
  useEffect(() => onSafetyChange(retry), [retry]);
  return (
    <View style={styles.list}>
      <ListRow
        title={HOMES.findProfessional}
        supporting={HOMES.findProfessionalBody}
        icon="search"
        onPress={() => router.setParams({ segment: 'professionals' })}
      />
      <HomeFilterBar
        filters={filters}
        onChange={setFilters}
        disabled={offline}
        seen={pages.items.flatMap((s) => (s.city_slug ? [s.city_slug] : []))}
      />
      {!read.data ? (
        read.status === 'failed' || read.status === 'not_found' ? (
          <ErrorState title={HOMES.failedTitle} message={HOMES.failedBody} onRetry={read.retry} />
        ) : (
          <HomeStoryBones label={HOMES.loading} />
        )
      ) : pages.items.length === 0 ? (
        <EmptyState
          icon="gallery"
          title={filtered ? HOMES.noMatchTitle : HOMES.emptyTitle}
          body={filtered ? HOMES.noMatchBody : HOMES.emptyBody}
          action={
            filtered ? (
              <Button
                label={HOMES.clear}
                variant="secondary"
                onPress={() => setFilters(NO_HOME_FILTERS)}
              />
            ) : undefined
          }
        />
      ) : (
        <>
          {read.fromCache && read.loadedAt ? (
            <Text variant="caption" tone="tertiary">
              {DISCOVER.lastUpdated(formatTime(read.loadedAt))}
            </Text>
          ) : null}
          {pages.items.map((s) => (
            <HomeStoryCard key={s.project_id} story={s} />
          ))}
          <MoreButton pages={pages} disabled={offline} />
        </>
      )}
    </View>
  );
}

/**
 * City, Room and Style, one choice each. The city chip shows once there are two cities to choose
 * between (as in Ideas): the listed cities, or the ones the homes themselves are in.
 */
function HomeFilterBar({
  filters,
  onChange,
  disabled,
  seen,
}: {
  filters: HomeFilters;
  onChange: (f: HomeFilters) => void;
  disabled: boolean;
  seen: string[];
}) {
  const [named, setNamed] = useState<Option[]>([]);
  const [met, setMet] = useState<string[]>([]);
  const [looks, setLooks] = useState<Option[]>([]);
  const [open, setOpen] = useState<Group | null>(null);
  // Cities met so far stay on offer after a filter narrows the homes.
  const fresh = [...new Set(seen)].filter((c) => !met.includes(c));
  if (fresh.length > 0) setMet([...met, ...fresh]);

  useEffect(() => {
    let live = true;
    discoveryApi.cities().then(
      (c) => live && setNamed(c.map((x) => ({ value: x.slug, label: x.name }))),
      () => undefined,
    );
    ideasApi.styles().then(
      (r: StyleList) => live && setLooks(r.data.map((s) => ({ value: s.slug, label: s.name }))),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, []);

  const cities = [
    ...named,
    ...met
      .filter((c) => !named.some((n) => n.value === c))
      .map((c) => ({ value: c, label: cityWords(c) })),
  ].sort((a, b) => a.label.localeCompare(b.label));
  const groups: { id: Group; title: string; all: string; options: Option[] }[] = [
    ...(cities.length > 1 || filters.city
      ? [{ id: 'city' as const, title: HOMES.city, all: HOMES.allCities, options: cities }]
      : []),
    { id: 'room', title: HOMES.room, all: HOMES.allRooms, options: ROOMS },
    ...(looks.length > 0
      ? [{ id: 'style' as const, title: HOMES.style, all: HOMES.allStyles, options: looks }]
      : []),
  ];
  const group = groups.find((g) => g.id === open) ?? null;
  const pick = (value: string | null) => {
    if (!group) return;
    onChange({ ...filters, [group.id]: value as RoomType | null });
    setOpen(null);
  };
  return (
    <>
      <View style={styles.chips}>
        {groups.map((g) => {
          const chosen = g.options.find((o) => o.value === filters[g.id]);
          return (
            <FilterChip
              key={g.id}
              testID={`homes-filter-${g.id}`}
              label={chosen ? HOMES.filterName(g.title, chosen.label) : g.title}
              selected={Boolean(filters[g.id])}
              disabled={disabled}
              onPress={() => setOpen(g.id)}
            />
          );
        })}
      </View>
      <BottomSheet
        visible={group !== null}
        onClose={() => setOpen(null)}
        title={group?.title ?? ''}
      >
        {group ? (
          <View accessibilityRole="radiogroup" accessibilityLabel={group.title}>
            <Radio
              label={group.all}
              selected={filters[group.id] === null}
              onSelect={() => pick(null)}
            />
            {group.options.map((o) => (
              <Radio
                key={o.value}
                label={o.label}
                selected={filters[group.id] === o.value}
                onSelect={() => pick(o.value)}
              />
            ))}
          </View>
        ) : null}
      </BottomSheet>
    </>
  );
}

const styles = StyleSheet.create({
  list: { gap: space[24] },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space[8] },
});
