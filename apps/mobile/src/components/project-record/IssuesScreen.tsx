import { useLocale } from '@/lib/i18n';
import { wrongSideTitle } from './copy';
import { WrongSide } from '@/components/WrongSide';
import type { IssueDetail, IssueFilter, IssueRoom, Project, ProjectIssue } from '@tatva/contracts';
import { Icon } from '@tatva/icons/native';
import { router } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Image, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button } from '@/components/Button';
import { FilterChip } from '@/components/Display';
import { EmptyState } from '@/components/EmptyState';
import { useToast } from '@/components/Overlays';
import { Banner, ErrorState, Skeleton } from '@/components/States';
import { Text } from '@/components/Text';
import { useSignedInName } from '@/lib/auth';
import { useIsOffline } from '@/lib/connection';
import {
  firstOf,
  projectRecordApi,
  recordProblemOf,
  type RecordProblem,
} from '@/lib/project-record';
import { color, radius, size, space } from '@/theme';
import { AddSnagSheet } from './AddSnagSheet';
import { issueApi, placeOf, sideName } from './issue-api';
import { ISSUE } from './issue-copy';
import { IssueStatusPill, SeverityPill } from './IssueParts';
import { jobHeader, rememberJobHeader } from './job-header-cache';
import { JobAppBar, JobOfflineBanner, JobTabs, jobSubtitle } from './JobFrame';
import { JOB } from './job-copy';
import { photoSource, useKeepCurrent } from './milestone-api';
import { counterpartOf } from './ProjectHomeScreen';
import { jobHref } from '@/lib/project-routes';
import { useProjectWords } from '@/lib/project-words';

type Load =
  | { kind: 'loading' }
  | { kind: 'problem'; problem: RecordProblem }
  | {
      kind: 'ready';
      project: Project;
      /** The filter this list was read with; another while a new filter loads. */
      filter: IssueFilter;
      /** The last read of this filter failed; what was loaded before stays. */
      failed: boolean;
      issues: ProjectIssue[];
      rooms: IssueRoom[];
      cursor: string | null;
    };

/** The server's page size (PAGE in project-issues.service.ts). */
const FIRST_PAGE = 50;

const FILTERS: IssueFilter[] = ['open', 'overdue', 'resolved'];

/** The read-only reason for a job's snags, or null when both people can still act on them. */
export function issuesReadOnly(p: Project): { title: string; body: string } | null {
  if (p.frozen) return { title: ISSUE.frozen, body: ISSUE.frozenBody };
  if (p.status !== 'active') return { title: ISSUE.closed, body: '' };
  return null;
}

/**
 * PR-05 Snags and issues (W4.01, both seats): filters Open, Overdue and Resolved; each row shows the
 * title, the room or typed place, the severity and status in words, who fixes it ("You" or the
 * other person) and the due date in words. An overdue row says "n days overdue" and is drawn with
 * the danger status token. Rows open PR-05a. "Add snag" opens the sheet while the job is active
 * and not frozen; offline it is disabled and what is loaded stays readable. Cursor paging.
 */
export function IssuesScreen({ id }: { id: string }) {
  useLocale();
  const offline = useIsOffline();
  const toast = useToast();
  const [filter, setFilter] = useState<IssueFilter>('open');
  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const [more, setMore] = useState(false);
  const [moreError, setMoreError] = useState(false);
  const [adding, setAdding] = useState(0);

  useEffect(() => {
    let live = true;
    Promise.all([projectRecordApi.get(id), issueApi.list(id, filter)]).then(
      ([project, list]) => {
        if (live) {
          // 104 D1: any job tab that loads warms the shared header, so moving between the tabs
          // shows the real bar and strip instead of a bare title.
          rememberJobHeader(project, counterpartOf(project));
          setLoad({
            kind: 'ready',
            project,
            filter,
            failed: false,
            issues: list.data,
            rooms: list.rooms,
            cursor: list.next_cursor,
          });
        }
      },
      (err: unknown) => {
        if (!live) return;
        setLoad((prev) =>
          prev.kind === 'ready'
            ? { ...prev, filter, failed: true, issues: [], cursor: null }
            : { kind: 'problem', problem: recordProblemOf(err) },
        );
      },
    );
    return () => {
      live = false;
    };
  }, [id, filter, attempt]);
  const reload = useCallback(() => setAttempt((a) => a + 1), []);
  // Only while the first page is all there is: reading again would drop the pages loaded after it.
  useKeepCurrent(
    load.kind === 'ready' &&
      load.filter === filter &&
      !offline &&
      !load.failed &&
      !more &&
      load.issues.length <= FIRST_PAGE
      ? load.issues
      : null,
    () => issueApi.peek(id, filter).then((next) => next.data),
    reload,
  );
  // The viewer's own name, read before the early returns so the hook order never changes.
  const myName = useSignedInName();
  // 104 D1: the header this session already saw, so the bar and strip are not bare while loading.
  const cachedHeader = jobHeader(id);

  const words = useProjectWords();
  const back = () => (router.canGoBack() ? router.back() : router.replace(jobHref(id)));

  if (load.kind !== 'ready') {
    return (
      <SafeAreaView style={styles.safe}>
        <JobAppBar
          title={cachedHeader?.title ?? ISSUE.title}
          subtitle={
            cachedHeader
              ? jobSubtitle(cachedHeader.counterpart, cachedHeader.homeProject, words)
              : null
          }
          projectId={cachedHeader ? id : null}
          onBack={back}
        />
        {load.kind === 'loading' && cachedHeader ? (
          <JobTabs value="issues" id={id} waiting={cachedHeader.waiting} />
        ) : null}
        <View style={load.kind === 'loading' ? styles.pad : styles.center}>
          {load.kind === 'loading' ? (
            <View accessibilityLabel={ISSUE.loading}>
              <Skeleton preset="lines" lines={6} />
            </View>
          ) : load.problem.kind === 'wrong_side' ? (
            <WrongSide
              to={load.problem.to}
              title={wrongSideTitle(load.problem.to)}
              onSwitched={reload}
            />
          ) : load.problem.kind === 'not_found' ? (
            <ErrorState
              variant="not-available"
              title={ISSUE.notFoundTitle}
              message={ISSUE.notFoundBody}
            />
          ) : (
            <ErrorState title={ISSUE.failedTitle} message={ISSUE.failedBody} onRetry={reload} />
          )}
        </View>
      </SafeAreaView>
    );
  }

  const p = load.project;
  const name = counterpartOf(p);
  const first = firstOf(name);
  // W4.02 (D-S2-4202): while the job waits for handover the homeowner may still add a snag, which
  // returns the job to in progress; the rest of the list stays read only.
  const handoverAdd = p.status === 'handover' && p.my_side === 'homeowner' && !p.frozen;
  const readOnly = handoverAdd
    ? { title: ISSUE.handoverTitle, body: ISSUE.handoverBody(first) }
    : issuesReadOnly(p);
  const ready = load;

  const loadMore = async () => {
    if (!ready.cursor) return;
    setMore(true);
    setMoreError(false);
    try {
      const next = await issueApi.list(id, filter, ready.cursor);
      setLoad({
        ...ready,
        issues: [
          ...ready.issues,
          ...next.data.filter((i) => !ready.issues.some((o) => o.id === i.id)),
        ],
        cursor: next.next_cursor,
      });
    } catch {
      setMoreError(true);
    } finally {
      setMore(false);
    }
  };

  const added = (made: IssueDetail) => {
    setAdding(0);
    toast(made.kind === 'snag' ? ISSUE.added : ISSUE.addedIssue);
    reload();
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom', 'left', 'right']}>
      <JobAppBar
        title={p.title}
        subtitle={jobSubtitle(name, p.home_project_name, words)}
        projectId={p.id}
        onBack={back}
      />
      {offline ? <JobOfflineBanner message={JOB.offlineIssues} /> : null}
      <JobTabs project={p} value="issues" />
      <ScrollView contentContainerStyle={styles.scroll} testID="issues-scroll">
        <View style={styles.head}>
          <Text variant="title2" accessibilityRole="header" style={styles.flex}>
            {JOB.snags}
            {ready.filter === filter && !ready.failed ? (
              <Text variant="body" tone="secondary" testID="issues-count">
                {`  ${ready.issues.length}${ready.cursor ? '+' : ''}`}
              </Text>
            ) : null}
          </Text>
          {readOnly && !handoverAdd ? null : (
            <Button
              label={JOB.addSnag}
              icon="add"
              variant="tertiary"
              size="sm"
              fullWidth={false}
              disabled={offline}
              onPress={() => setAdding((n) => n + 1)}
              testID="issue-add"
            />
          )}
        </View>
        {offline && !(readOnly && !handoverAdd) ? (
          <Text variant="caption" tone="secondary" style={styles.note}>
            {ISSUE.offline}
          </Text>
        ) : null}
        {readOnly ? (
          <View style={styles.block} testID="issues-read-only">
            <Banner tone="neutral" title={readOnly.title} message={readOnly.body || undefined} />
          </View>
        ) : null}
        <View style={styles.filters} accessibilityRole="radiogroup">
          {FILTERS.map((f) => (
            <FilterChip
              key={f}
              single
              label={ISSUE.filter[f]}
              selected={f === filter}
              onPress={() => {
                if (f !== filter) setFilter(f);
              }}
              testID={`issue-filter-${f}`}
            />
          ))}
        </View>
        {ready.filter !== filter ? (
          <View style={styles.block} accessibilityLabel={ISSUE.loading}>
            <Skeleton preset="lines" lines={4} />
          </View>
        ) : ready.failed ? (
          <View style={styles.block}>
            <ErrorState title={ISSUE.failedTitle} message={ISSUE.failedBody} onRetry={reload} />
          </View>
        ) : ready.issues.length === 0 ? (
          <View style={styles.block}>
            <EmptyState
              icon="repair"
              title={ISSUE.emptyTitle[filter]}
              body={
                filter === 'open' && readOnly && !handoverAdd
                  ? ISSUE.emptyReadOnly
                  : ISSUE.emptyBody[filter]
              }
            />
          </View>
        ) : (
          <View style={styles.list} testID="issue-list">
            {ready.issues.map((i) => (
              <IssueRow
                key={i.id}
                i={i}
                owner={sideName(i.owner, p.my_side, name, myName)}
                onPress={() => router.push(jobHref(p.id, ['issues', i.id]))}
              />
            ))}
          </View>
        )}
        {ready.cursor && ready.filter === filter ? (
          <View style={styles.block}>
            <Button
              label={ISSUE.loadMore}
              variant="tertiary"
              loading={more}
              loadingLabel={ISSUE.loadingMore}
              onPress={() => void loadMore()}
              testID="issue-more"
            />
            {moreError ? (
              <Text variant="caption" tone="danger">
                {ISSUE.failed}
              </Text>
            ) : null}
          </View>
        ) : null}
      </ScrollView>
      {adding > 0 ? (
        <AddSnagSheet
          key={adding}
          visible
          projectId={p.id}
          mySide={p.my_side}
          first={first}
          rooms={ready.rooms}
          onClose={() => setAdding(0)}
          onAdded={added}
          onStale={(message) => {
            setAdding(0);
            toast(message);
            reload();
          }}
        />
      ) : null}
    </SafeAreaView>
  );
}

/**
 * One snag (097): the title, the place, the severity pill beside the owner, the due date (or how
 * overdue), and up to two of its report photos on the right. The status stays in the pills.
 */
export function IssueRow({
  i,
  owner,
  onPress,
}: {
  i: ProjectIssue;
  owner: string;
  onPress: () => void;
}) {
  const place = placeOf(i);
  const facts = [
    ISSUE.kind[i.kind],
    place ?? ISSUE.noLocation,
    ISSUE.severityLabel(i.severity),
    ISSUE.status[i.status],
    ISSUE.owner(owner),
    i.due_date ? ISSUE.due(i.due_date) : null,
    i.overdue ? ISSUE.overdue(i.days_overdue) : null,
    i.report_photo_count > 0 ? JOB.snagPhotos(i.report_photo_count) : null,
  ].filter((t): t is string => !!t);
  const thumbs = (i.report_thumb_paths ?? [])
    .map((t) => photoSource(t))
    .filter((u): u is string => !!u)
    .slice(0, 2);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${i.title}. ${facts.join('. ')}`}
      onPress={onPress}
      style={({ pressed }) => [
        styles.row,
        i.overdue && styles.rowOverdue,
        pressed && styles.pressed,
      ]}
      testID={`issue-row-${i.id}`}
    >
      <View style={styles.rowBody}>
        <Text variant="label">{i.title}</Text>
        {place ? (
          <Text variant="small" tone="secondary">
            {place}
          </Text>
        ) : null}
        <View style={styles.pills}>
          {i.severity !== 'minor' ? <SeverityPill severity={i.severity} /> : null}
          {i.severity === 'minor' || i.status !== 'open' ? (
            <IssueStatusPill status={i.status} />
          ) : null}
          <View style={styles.fact}>
            <Icon name="account" size={size.iconSm} color={color.textSecondary} />
            <Text variant="small" tone="secondary">
              {owner}
            </Text>
          </View>
        </View>
        {i.overdue ? (
          <Text variant="small" style={styles.overdue} testID="issue-overdue">
            {ISSUE.overdue(i.days_overdue)}
          </Text>
        ) : i.due_date ? (
          <View style={styles.fact}>
            <Icon name="schedule" size={size.iconSm} color={color.textSecondary} />
            <Text variant="small" tone="secondary">
              {ISSUE.due(i.due_date)}
            </Text>
          </View>
        ) : null}
      </View>
      {thumbs.length > 0 ? (
        <View style={styles.thumbs} testID={`issue-thumbs-${i.id}`}>
          {thumbs.map((uri, n) => (
            <Image
              key={`${uri}:${n}`}
              source={{ uri }}
              style={styles.thumb}
              accessibilityIgnoresInvertColors
            />
          ))}
        </View>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: color.bgPage },
  pad: { padding: size.gutter },
  center: { flex: 1, justifyContent: 'center', padding: size.gutter },
  scroll: { paddingHorizontal: size.gutter, paddingTop: space[8], paddingBottom: space[32] },
  block: { marginTop: space[16] },
  note: { marginTop: space[4] },
  flex: { flex: 1, minWidth: 0 },
  filters: { flexDirection: 'row', flexWrap: 'wrap', gap: space[8], marginTop: space[16] },
  list: {
    marginTop: space[16],
    borderTopWidth: size.hairline,
    borderTopColor: color.borderSubtle,
  },
  head: { flexDirection: 'row', alignItems: 'center', gap: space[8], marginTop: space[8] },
  row: {
    flexDirection: 'row',
    gap: space[12],
    paddingVertical: space[16],
    borderBottomWidth: size.hairline,
    borderBottomColor: color.borderSubtle,
  },
  rowOverdue: {
    borderLeftWidth: size.indicator,
    borderLeftColor: color.dangerText,
    paddingLeft: space[12],
  },
  pressed: { backgroundColor: color.bgSunken },
  rowBody: { flex: 1, minWidth: 0, gap: space[4] },
  pills: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: space[8],
    marginVertical: space[4],
  },
  fact: { flexDirection: 'row', alignItems: 'center', gap: space[4] },
  thumbs: { flexDirection: 'row', gap: space[4] },
  thumb: {
    width: space[64],
    height: space[64],
    borderRadius: radius.xs,
    backgroundColor: color.bgSunken,
  },
  overdue: { color: color.dangerText },
});
