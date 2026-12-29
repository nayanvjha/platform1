import { wrongSideTitle, HOME_SCREEN } from './copy';
import { WrongSide } from '@/components/WrongSide';
import type { ProjectActivityGroup, ProjectActivityItem } from '@tatva/contracts';
import { Icon } from '@tatva/icons/native';
import { router } from 'expo-router';
import { useCallback, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AppBar } from '@/components/AppBar';
import { Button } from '@/components/Button';
import { Avatar, Tabs } from '@/components/Display';
import { EmptyState } from '@/components/EmptyState';
import { Banner, ErrorState, Skeleton } from '@/components/States';
import { Text } from '@/components/Text';
import { useIsOffline } from '@/lib/connection';
import { dayLabel, formatTime } from '@/lib/dates';
import { useLoad } from '@/lib/design';
import {
  ACTIVITY_PAGE,
  loadActivity,
  projectRecordApi,
  recordProblemOf,
} from '@/lib/project-record';
import { OwnsOfflineNotice } from '@/lib/screen-offline';
import { color, size, space } from '@/theme';
import { ACTIVITY, ACTIVITY_ICON, activityText } from './activity-copy';
import { useRecordCopy } from './job-words-copy';
import { jobHref } from '@/lib/project-routes';

type Filter = 'all' | ProjectActivityGroup;
const FILTERS: Filter[] = ['all', 'estimate', 'milestone', 'issue', 'handover', 'project'];

/** Rows grouped under "Today", "Yesterday", then the date, in the order they came (newest first). */
function byDay(items: readonly ProjectActivityItem[]) {
  const days: { label: string; items: ProjectActivityItem[] }[] = [];
  for (const item of items) {
    const label = dayLabel(item.created_at);
    const last = days[days.length - 1];
    if (last && last.label === label) last.items.push(item);
    else days.push({ label, items: [item] });
  }
  return days;
}

/**
 * Design parity P2.4, screens 026 (Activity) and 028 (Activity, offline): the job's event log from
 * P0.2 (`GET /projects/{id}/activity`), newest first, grouped by day, one row per event with who did
 * it, what happened and when, and a kind icon. "Show more" follows the signed cursor. Filters narrow
 * what has loaded by area (the endpoint takes no filter). Offline, the last loaded first page shows
 * with "Last updated {time}"; with no copy, "Nothing has loaded yet" and the way back to the job.
 * The reference's Comments and People filters are not drawn: plan versions, comments and people
 * joining belong to the home project and have no events on a job (ACTIVITY.md, "Not covered yet").
 */
export function ActivityScreen({ id }: { id: string }) {
  const copy = useRecordCopy();
  const offline = useIsOffline();
  // Coming back online reads again; going offline falls back to the saved copy.
  const { data, error, reload, setData } = useLoad(
    () => loadActivity(id),
    `${id}:${offline ? 'off' : 'on'}`,
  );
  const [filter, setFilter] = useState<Filter>('all');
  const [more, setMore] = useState<'idle' | 'loading' | 'failed'>('idle');
  const back = () => (router.canGoBack() ? router.back() : router.replace(jobHref(id)));

  const cursor = data?.value.page.next_cursor ?? null;
  const loadMore = useCallback(async () => {
    if (!cursor) return;
    setMore('loading');
    try {
      const next = await projectRecordApi.activity(id, { limit: ACTIVITY_PAGE, cursor });
      setData((prev) =>
        prev
          ? {
              ...prev,
              value: {
                ...prev.value,
                page: {
                  data: [...prev.value.page.data, ...next.data],
                  next_cursor: next.next_cursor,
                },
              },
            }
          : prev,
      );
      setMore('idle');
    } catch {
      setMore('failed');
    }
  }, [cursor, id, setData]);

  if (!data) {
    const problem = error ? recordProblemOf(error) : null;
    return (
      <SafeAreaView style={styles.safe}>
        <AppBar variant="back" title={ACTIVITY.title} onBack={back} />
        {problem?.kind === 'offline' ? (
          <View style={styles.pad}>
            <Banner
              tone="warning"
              icon="offline"
              title={ACTIVITY.offlineTitle}
              message={ACTIVITY.offlineEmptyBanner}
            />
          </View>
        ) : null}
        <View style={problem ? styles.center : styles.pad}>
          {!problem ? (
            <Skeleton preset="lines" lines={8} />
          ) : problem.kind === 'offline' ? (
            <View testID="activity-offline-empty">
              <EmptyState
                icon="offline"
                title={ACTIVITY.nothingLoaded}
                body={ACTIVITY.nothingLoadedBody}
                action={
                  <Button
                    label={copy.ACTIVITY.backToProject}
                    variant="secondary"
                    fullWidth={false}
                    onPress={back}
                  />
                }
              />
            </View>
          ) : problem.kind === 'wrong_side' ? (
            <WrongSide to={problem.to} title={wrongSideTitle(problem.to)} onSwitched={reload} />
          ) : problem.kind === 'not_found' ? (
            <ErrorState
              variant="not-available"
              title={ACTIVITY.notFoundTitle}
              message={HOME_SCREEN.notFoundBody}
              action={
                <Button
                  label={HOME_SCREEN.goToMessages}
                  variant="secondary"
                  fullWidth={false}
                  onPress={() => router.replace('/messages')}
                />
              }
            />
          ) : (
            <ErrorState
              title={ACTIVITY.failedTitle}
              message={ACTIVITY.failedBody}
              onRetry={reload}
            />
          )}
        </View>
      </SafeAreaView>
    );
  }

  const { title, page } = data.value;
  const stale = offline || data.fromCache;
  const rows = filter === 'all' ? page.data : page.data.filter((r) => r.group === filter);

  return (
    <SafeAreaView style={styles.safe}>
      <AppBar variant="back" title={ACTIVITY.title} onBack={back} />
      <Text variant="small" tone="secondary" style={styles.subtitle} numberOfLines={1}>
        {title}
      </Text>
      {stale ? (
        <View style={styles.banner} testID="activity-stale">
          <OwnsOfflineNotice />
          <Banner
            tone="warning"
            icon="offline"
            title={offline ? ACTIVITY.offlineTitle : ACTIVITY.cachedTitle}
            message={ACTIVITY.lastUpdated(formatTime(data.loadedAt))}
            action={
              offline ? undefined : (
                <Button
                  label={ACTIVITY.tryAgain}
                  variant="secondary"
                  size="sm"
                  fullWidth={false}
                  onPress={reload}
                  testID="activity-retry"
                />
              )
            }
          />
        </View>
      ) : null}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.tabsRow}>
        <View style={styles.tabs}>
          <Tabs
            tabs={FILTERS.map((key) => ({
              key,
              label: key === 'all' ? ACTIVITY.filterAll : copy.ACTIVITY.filters[key],
            }))}
            value={filter}
            onChange={setFilter}
          />
        </View>
      </ScrollView>
      <ScrollView contentContainerStyle={styles.scroll}>
        {page.data.length === 0 ? (
          <EmptyState icon="history" title={ACTIVITY.empty} body={ACTIVITY.emptyBody} />
        ) : rows.length === 0 ? (
          <Text variant="small" tone="secondary" style={styles.note}>
            {ACTIVITY.emptyFilter}
          </Text>
        ) : (
          byDay(rows).map((day) => (
            <View key={day.label}>
              <Text variant="eyebrow" tone="secondary" style={styles.day}>
                {day.label.toUpperCase()}
              </Text>
              <View style={styles.group}>
                {day.items.map((item, i) => (
                  <ActivityRow
                    jobs={copy.jobs}
                    quotes={copy.quotes}
                    key={item.id}
                    item={item}
                    first={i === 0}
                  />
                ))}
              </View>
            </View>
          ))
        )}
        {page.next_cursor ? (
          <View style={styles.more}>
            {more === 'failed' ? (
              <Text variant="small" tone="danger">
                {ACTIVITY.moreFailed}
              </Text>
            ) : null}
            <Button
              label={ACTIVITY.showMore}
              icon="chevron-down"
              variant="secondary"
              loading={more === 'loading'}
              disabled={offline || data.fromCache || more === 'loading'}
              reason={offline || data.fromCache ? ACTIVITY.moreOffline : undefined}
              onPress={() => void loadMore()}
              testID="activity-more"
            />
          </View>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

function ActivityRow({
  item,
  first,
  jobs,
  quotes,
}: {
  item: ProjectActivityItem;
  first: boolean;
  /** UX-07: read once by the screen, not once per row. */
  jobs: boolean;
  /** INT-05: the document is a quote in every sentence. */
  quotes: boolean;
}) {
  const text = activityText(item, jobs, quotes);
  const time = formatTime(item.created_at);
  return (
    <View
      style={[styles.row, !first && styles.rowEdge]}
      accessible
      accessibilityLabel={`${text}, ${time}`}
      testID={`activity-row-${item.id}`}
    >
      <Avatar name={item.actor?.display_name ?? ACTIVITY.systemName} size="md" />
      <View style={styles.rowBody}>
        <Text variant="body">{text}</Text>
        <Text variant="caption" tone="tertiary">
          {time}
        </Text>
      </View>
      <Icon name={ACTIVITY_ICON[item.kind]} size={size.iconMd} color={color.textSecondary} />
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: color.bgPage },
  pad: { padding: size.gutter },
  center: { flex: 1, justifyContent: 'center', padding: size.gutter },
  subtitle: { paddingHorizontal: size.gutter, marginBottom: space[8] },
  banner: { paddingHorizontal: size.gutter, marginBottom: space[8] },
  tabsRow: { flexGrow: 0 },
  tabs: { paddingHorizontal: size.gutter },
  scroll: { paddingBottom: space[32] },
  day: { paddingHorizontal: size.gutter, paddingTop: space[24], paddingBottom: space[8] },
  group: {
    borderTopWidth: size.hairline,
    borderBottomWidth: size.hairline,
    borderColor: color.borderSubtle,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[12],
    paddingHorizontal: size.gutter,
    paddingVertical: space[12],
    minHeight: size.target,
  },
  rowEdge: { borderTopWidth: size.hairline, borderTopColor: color.borderSubtle },
  rowBody: { flex: 1, gap: space[4] },
  note: { padding: size.gutter },
  more: { padding: size.gutter, gap: space[8] },
});
