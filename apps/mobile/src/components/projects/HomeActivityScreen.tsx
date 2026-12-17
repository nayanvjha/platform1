import type { HomeProjectActivityGroup, HomeProjectActivityItem } from '@tatva/contracts';
import { Icon } from '@tatva/icons/native';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { ApiError } from '@/lib/api';
import { dayLabel, formatTime } from '@/lib/dates';
import { useLoad } from '@/lib/design';
import { homeActivityApi } from '@/lib/home-activity';
import { useLocale } from '@/lib/i18n';
import { color, size, space } from '@/theme';
import { Button } from '../Button';
import { Avatar, Tabs } from '../Display';
import { EmptyState } from '../EmptyState';
import { PushedScreen } from '../PushedScreen';
import { Banner, ErrorState, Skeleton, useOffline } from '../States';
import { Text } from '../Text';
import { ACTIVITY_COPY, ACTIVITY_ICONS, activityActor, activityLine } from './home-activity-copy';

type Tab = 'all' | HomeProjectActivityGroup;
const TABS: Tab[] = ['all', 'changes', 'comments', 'approvals', 'people'];

/** Rows under "Today", "Yesterday", then the date, in the order they came (newest first). */
function byDay(items: readonly HomeProjectActivityItem[]) {
  const days: { label: string; items: HomeProjectActivityItem[] }[] = [];
  for (const item of items) {
    const label = dayLabel(item.at);
    const last = days[days.length - 1];
    if (last && last.label === label) last.items.push(item);
    else days.push({ label, items: [item] });
  }
  return days;
}

/**
 * 026: a home project's activity. The tabs are the server's own groups, so "Show more" under a tab
 * brings more of that kind. Rows are a log, not links. (A job's own log is `ActivityScreen`.)
 */
export function HomeActivityScreen({ id, name }: { id: string; name?: string }) {
  useLocale();
  const C = ACTIVITY_COPY;
  const offline = useOffline();
  const [tab, setTab] = useState<Tab>('all');
  const [more, setMore] = useState<'idle' | 'loading' | 'failed'>('idle');
  const load = useLoad(
    () =>
      homeActivityApi
        .read(id, tab === 'all' ? {} : { group: tab })
        .then((page) => ({ tab, ...page })),
    `hp-activity:${id}:${tab}`,
  );
  // The last tab's rows are not this tab's while this one loads.
  const page = load.data?.tab === tab ? load.data : null;

  const loadMore = async () => {
    if (!page?.next_cursor) return;
    setMore('loading');
    try {
      const next = await homeActivityApi.read(id, {
        ...(tab === 'all' ? {} : { group: tab }),
        cursor: page.next_cursor,
      });
      load.setData((now) =>
        now?.tab === tab
          ? { tab, data: [...now.data, ...next.data], next_cursor: next.next_cursor }
          : now,
      );
      setMore('idle');
    } catch {
      setMore('failed');
    }
  };

  const gone = load.error instanceof ApiError && load.error.status === 404;
  return (
    <PushedScreen
      title={C.title}
      subtitle={name}
      banner={
        gone ? undefined : (
          <View style={styles.strip} testID="activity-tabs">
            <Tabs
              tabs={TABS.map((key) => ({ key, label: C.tabs[key] }))}
              value={tab}
              onChange={(next) => {
                setTab(next);
                setMore('idle');
              }}
              testID="activity-tab"
            />
          </View>
        )
      }
    >
      {page ? (
        <>
          {page.data.length === 0 ? (
            <EmptyState
              icon="history"
              title={tab === 'all' ? C.empty : C.emptyTab}
              body={C.emptyBody}
            />
          ) : (
            byDay(page.data).map((day) => (
              <View key={day.label}>
                <Text
                  variant="eyebrow"
                  tone="secondary"
                  accessibilityRole="header"
                  style={styles.day}
                >
                  {day.label.toUpperCase()}
                </Text>
                {day.items.map((item, i) => (
                  <ActivityRow key={item.id} item={item} first={i === 0} />
                ))}
              </View>
            ))
          )}
          {more === 'failed' ? <Banner tone="neutral" title={C.moreFailed} /> : null}
          {page.next_cursor ? (
            <Button
              label={C.showMore}
              icon="chevron-down"
              variant="secondary"
              loading={more === 'loading'}
              loadingLabel={C.loading}
              disabled={offline}
              reason={offline ? C.offline : undefined}
              onPress={() => void loadMore()}
              testID="activity-more"
            />
          ) : null}
        </>
      ) : gone ? (
        <ErrorState variant="not-available" title={C.notFound} message={C.notFoundBody} />
      ) : load.error ? (
        <View style={styles.failed}>
          <Banner tone="neutral" title={offline ? C.offline : C.failed} />
          <Button label={C.tryAgain} variant="secondary" onPress={load.reload} />
        </View>
      ) : (
        <Skeleton preset="lines" lines={8} />
      )}
    </PushedScreen>
  );
}

/** One line of the log: who, what, when, and the kind's icon. */
export function ActivityRow({
  item,
  first,
  when = formatTime(item.at),
}: {
  item: HomeProjectActivityItem;
  first: boolean;
  when?: string;
}) {
  const line = activityLine(item);
  return (
    <View
      style={[styles.row, !first && styles.rowEdge]}
      accessible
      accessibilityLabel={`${line}${ACTIVITY_COPY.sep}${when}`}
      testID={`activity-${item.kind}`}
    >
      <Avatar name={item.actor.first_name ?? activityActor(item)} size="md" />
      <View style={styles.words}>
        <Text variant="body">{line}</Text>
        <Text variant="caption" tone="tertiary">
          {when}
        </Text>
      </View>
      <Icon name={ACTIVITY_ICONS[item.kind]} size={size.iconMd} color={color.textSecondary} />
    </View>
  );
}

const styles = StyleSheet.create({
  strip: { paddingHorizontal: size.gutter },
  day: { paddingTop: space[8], paddingBottom: space[4] },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[12],
    minHeight: size.target,
    paddingVertical: space[12],
  },
  rowEdge: { borderTopWidth: size.hairline, borderTopColor: color.borderSubtle },
  words: { flex: 1, gap: space[2] },
  failed: { gap: space[8] },
});
