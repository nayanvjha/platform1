import type { ApprovalInboxHistoryItem, ApprovalInboxItem } from '@tatva/contracts';
import { Icon, type IconName } from '@tatva/icons/native';
import { router, useFocusEffect, type Href } from 'expo-router';
import { useCallback, useRef, type ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AppBar } from '@/components/AppBar';
import { Button } from '@/components/Button';
import { StatusPill } from '@/components/Display';
import { EmptyState } from '@/components/EmptyState';
import { Banner, ErrorState, Skeleton } from '@/components/States';
import { Text } from '@/components/Text';
import { loadApprovalsInbox } from '@/lib/approvals-inbox';
import { useAuth } from '@/lib/auth';
import { useIsOffline } from '@/lib/connection';
import { formatTime } from '@/lib/dates';
import { useLoad } from '@/lib/design';
import { firstOf, inr, recordProblemOf, shortDay } from '@/lib/project-record';
import { OwnsOfflineNotice } from '@/lib/screen-offline';
import { color, size, space } from '@/theme';
import { APPROVALS, decisionWord, historyTitle, itemTitle } from './approvals-copy';
import { jobHref } from '@/lib/project-routes';

/** Where a live item opens: the job's own estimate, milestone or handover page, which carries the decision. */
export function itemHref(i: ApprovalInboxItem): Href {
  if (i.kind === 'handover') return jobHref(i.job_id, ['handover']);
  return i.kind === 'estimate'
    ? jobHref(i.job_id, ['estimate', i.version])
    : // An older server can leave the stage out: the list of stages, never a page for "null".
      jobHref(i.job_id, i.milestone_id ? ['milestones', i.milestone_id] : ['milestones']);
}

/** Where a recorded decision opens, only when the viewer holds the job's seat; else nowhere. */
export function historyHref(r: ApprovalInboxHistoryItem): Href | null {
  if (!r.job_id) return null;
  if (r.subject_kind === 'estimate') return jobHref(r.job_id, ['estimate', r.subject_version]);
  if (r.subject_kind === 'milestone' && r.milestone_id)
    return jobHref(r.job_id, ['milestones', r.milestone_id]);
  if (r.subject_kind === 'handover') return jobHref(r.job_id, ['handover']);
  return null;
}

const HISTORY_PILL: Record<
  ApprovalInboxHistoryItem['decision'],
  { tone: 'success' | 'danger' | 'neutral'; icon: IconName }
> = {
  approved: { tone: 'success', icon: 'status-success' },
  rejected: { tone: 'danger', icon: 'status-blocked' },
  withdrawn: { tone: 'neutral', icon: 'undo' },
};

/**
 * Design parity P2.17 (screen 073): one approvals inbox across every job and home project, over
 * `GET /me/approvals`. "Waiting for you" (sent estimates, submitted milestones) for the homeowner,
 * "Open requests" (the same, waiting on the client) for the professional, then the recorded
 * decisions. Review and Open go to the job's own page, where the accept and confirm flows already
 * live; nothing is decided here. A section whose source is switched off is not drawn. Offline, the
 * last saved copy shows with "Last updated {time}". The reference's "Plan reviews and sign-off"
 * section is not drawn: plan approval requests have no source yet (P2.18 onward).
 */
export function ApprovalsInboxScreen() {
  const { state } = useAuth();
  const userId = state.kind === 'signed_in' ? state.me.id : 'anon';
  const role = state.kind === 'signed_in' ? state.me.active_role : null;
  const offline = useIsOffline();
  const { data, error, reload } = useLoad(
    () => loadApprovalsInbox(userId, role),
    `${userId}:${role ?? 'none'}:${offline ? 'off' : 'on'}`,
  );
  // Back from a job's estimate or milestone page (an accept or confirm there): read again, so a
  // decided item leaves "Waiting for you". The first focus is the first read already.
  const focusedOnce = useRef(false);
  useFocusEffect(
    useCallback(() => {
      if (focusedOnce.current) reload();
      focusedOnce.current = true;
    }, [reload]),
  );
  const back = () => (router.canGoBack() ? router.back() : router.replace('/home'));

  if (!data) {
    const problem = error ? recordProblemOf(error) : null;
    return (
      <SafeAreaView style={styles.safe}>
        <AppBar variant="back" title={APPROVALS.title} onBack={back} />
        <View style={problem ? styles.center : styles.pad}>
          {!problem ? (
            <View accessibilityLabel={APPROVALS.title}>
              <Skeleton preset="lines" lines={8} />
            </View>
          ) : problem.kind === 'offline' ? (
            <View testID="approvals-offline-empty">
              <EmptyState
                icon="offline"
                title={APPROVALS.nothingLoaded}
                body={APPROVALS.nothingLoadedBody}
              />
            </View>
          ) : problem.kind === 'not_found' ? (
            <EmptyState icon="checklist" title={APPROVALS.offTitle} body={APPROVALS.offBody} />
          ) : (
            <ErrorState
              title={APPROVALS.failedTitle}
              message={APPROVALS.failedBody}
              onRetry={reload}
            />
          )}
        </View>
      </SafeAreaView>
    );
  }

  const { side, waiting, open, history } = data.value;
  const stale = offline || data.fromCache;
  const live = [...(waiting ?? []), ...(open ?? [])];
  const showWaiting = waiting !== null && (side === 'homeowner' || waiting.length > 0);
  const showOpen = open !== null && (side === 'professional' || open.length > 0);
  const nothing = live.length === 0 && (history ?? []).length === 0;
  const hasTotals = live.some((i) => i.total_paise !== null);

  return (
    <SafeAreaView style={styles.safe}>
      <AppBar variant="back" title={APPROVALS.title} onBack={back} />
      <ScrollView contentContainerStyle={styles.scroll}>
        <Text variant="small" tone="secondary" style={styles.subtitle}>
          {APPROVALS.subtitle(side)}
        </Text>
        {stale ? (
          <View style={styles.banner} testID="approvals-stale">
            <OwnsOfflineNotice />
            <Banner
              tone="warning"
              icon="offline"
              title={offline ? APPROVALS.offlineTitle : APPROVALS.cachedTitle}
              message={APPROVALS.lastUpdated(formatTime(data.loadedAt))}
              action={
                offline ? undefined : (
                  <Button
                    label={APPROVALS.tryAgain}
                    variant="secondary"
                    size="sm"
                    fullWidth={false}
                    onPress={reload}
                  />
                )
              }
            />
          </View>
        ) : null}
        {hasTotals ? (
          <Text variant="small" tone="secondary" style={styles.money} testID="approvals-money">
            {APPROVALS.moneyLine}
          </Text>
        ) : null}
        {nothing ? (
          <View style={styles.pad} testID="approvals-empty">
            <EmptyState
              icon="checklist"
              title={APPROVALS.emptyTitle}
              body={side === 'homeowner' ? APPROVALS.emptyBody : APPROVALS.emptyBodyPro}
            />
          </View>
        ) : (
          <>
            {showWaiting ? (
              <Section
                title={APPROVALS.waiting}
                count={waiting.length}
                empty={APPROVALS.waitingEmpty}
                testID="approvals-waiting"
              >
                {waiting.map((i, n) => (
                  <ItemRow
                    key={`${i.job_id}:${i.milestone_id ?? i.version}`}
                    item={i}
                    mine={false}
                    first={n === 0}
                    lead={n === waiting.findIndex((w) => w.kind !== 'milestone')}
                  />
                ))}
              </Section>
            ) : null}
            {showOpen ? (
              <Section
                title={APPROVALS.open}
                count={open.length}
                empty={APPROVALS.openEmpty}
                testID="approvals-open"
              >
                {open.map((i, n) => (
                  <ItemRow
                    key={`${i.job_id}:${i.milestone_id ?? i.version}`}
                    item={i}
                    mine
                    first={n === 0}
                  />
                ))}
              </Section>
            ) : null}
            {history !== null ? (
              <Section
                title={APPROVALS.history}
                count={null}
                empty={APPROVALS.historyEmpty}
                testID="approvals-history"
              >
                {history.map((r, n) => (
                  <HistoryRow key={r.id} row={r} first={n === 0} />
                ))}
              </Section>
            ) : null}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function Section({
  title,
  count,
  empty,
  testID,
  children,
}: {
  title: string;
  count: number | null;
  empty: string;
  testID: string;
  children: ReactNode[];
}) {
  return (
    <View testID={testID}>
      <View style={styles.sectionHead}>
        <Text variant="title3" accessibilityRole="header">
          {title}
        </Text>
        {count ? (
          <Text variant="small" tone="tertiary">
            {String(count)}
          </Text>
        ) : null}
      </View>
      {children.length === 0 ? (
        <Text variant="small" tone="secondary" style={styles.note}>
          {empty}
        </Text>
      ) : (
        <View style={styles.group}>{children}</View>
      )}
    </View>
  );
}

function ItemRow({
  item,
  mine,
  first,
  lead = false,
}: {
  item: ApprovalInboxItem;
  mine: boolean;
  first: boolean;
  /** The one filled button of the page: the first thing that waits for a review. */
  lead?: boolean;
}) {
  const title = itemTitle(item);
  const day = shortDay(item.at);
  const sub = {
    estimate: APPROVALS.estimateSub,
    milestone: APPROVALS.milestoneSub,
    handover: APPROVALS.handoverSub,
  }[item.kind](item.counterpart_name, day, mine);
  const pill = mine
    ? APPROVALS.pillWaitingOn(firstOf(item.counterpart_name))
    : APPROVALS.pillWaiting;
  const action = !mine && item.kind !== 'milestone' ? APPROVALS.review : APPROVALS.openAction;
  return (
    <View style={[styles.row, !first && styles.rowEdge]} testID={`approvals-item-${item.job_id}`}>
      <View style={styles.iconBox}>
        <Icon
          name={item.kind === 'estimate' ? 'estimate' : 'checklist'}
          size={size.iconMd}
          color={color.textSecondary}
        />
      </View>
      <View style={styles.rowBody}>
        <Text variant="label">{title}</Text>
        <Text variant="caption" tone="secondary">
          {sub}
        </Text>
        {item.total_paise !== null ? (
          <Text variant="caption" tone="secondary">
            {APPROVALS.total(inr(item.total_paise))}
          </Text>
        ) : null}
        <View style={styles.rowFoot}>
          <StatusPill tone="warning" icon="status-pending" label={pill} />
          <Button
            label={action}
            variant={lead ? 'primary' : 'secondary'}
            size="sm"
            fullWidth={false}
            accessibilityLabel={`${action}: ${title}`}
            onPress={() => router.push(itemHref(item))}
          />
        </View>
      </View>
    </View>
  );
}

function HistoryRow({ row, first }: { row: ApprovalInboxHistoryItem; first: boolean }) {
  const title = historyTitle(row);
  const word = decisionWord(row);
  const decided = APPROVALS.decided(
    word,
    row.approver_name,
    APPROVALS.role[row.approver_role],
    shortDay(row.decided_at),
  );
  const href = historyHref(row);
  const pill = HISTORY_PILL[row.decision];
  const body = (
    <>
      <View style={styles.rowBody}>
        <Text variant="label">{title}</Text>
        {row.place ? (
          <Text variant="caption" tone="secondary">
            {row.place}
          </Text>
        ) : null}
        <Text variant="caption" tone="secondary">
          {decided}
        </Text>
      </View>
      <StatusPill tone={pill.tone} icon={pill.icon} label={word} />
      {href ? <Icon name="chevron-right" size={size.iconMd} color={color.textTertiary} /> : null}
    </>
  );
  const style = [styles.row, styles.rowCenter, !first && styles.rowEdge];
  if (!href)
    return (
      <View
        style={style}
        accessible
        accessibilityLabel={`${title}. ${decided}`}
        testID={`approvals-history-${row.id}`}
      >
        {body}
      </View>
    );
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${title}. ${decided}`}
      onPress={() => router.push(href)}
      style={({ pressed }) => [...style, pressed && styles.pressed]}
      testID={`approvals-history-${row.id}`}
    >
      {body}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: color.bgPage },
  pad: { padding: size.gutter },
  center: { flex: 1, justifyContent: 'center', padding: size.gutter },
  scroll: { paddingBottom: space[32] },
  subtitle: { paddingHorizontal: size.gutter, marginBottom: space[8] },
  banner: { paddingHorizontal: size.gutter, marginBottom: space[8] },
  money: { paddingHorizontal: size.gutter, paddingBottom: space[8] },
  sectionHead: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: space[8],
    paddingHorizontal: size.gutter,
    paddingTop: space[24],
    paddingBottom: space[8],
  },
  group: {
    borderTopWidth: size.hairline,
    borderBottomWidth: size.hairline,
    borderColor: color.borderSubtle,
  },
  row: {
    flexDirection: 'row',
    gap: space[12],
    paddingHorizontal: size.gutter,
    paddingVertical: space[12],
    minHeight: size.target,
  },
  rowCenter: { alignItems: 'center' },
  rowEdge: { borderTopWidth: size.hairline, borderTopColor: color.borderSubtle },
  rowBody: { flex: 1, gap: space[4] },
  rowFoot: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space[8],
    marginTop: space[4],
    flexWrap: 'wrap',
  },
  iconBox: {
    width: size.iconMd,
    alignItems: 'center',
    paddingTop: space[2],
  },
  note: { paddingHorizontal: size.gutter },
  pressed: { backgroundColor: color.bgSunken },
});
