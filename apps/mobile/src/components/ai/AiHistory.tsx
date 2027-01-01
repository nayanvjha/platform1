import type { AiRunSummary } from '@tatva/contracts';
import { router } from 'expo-router';
import { Icon } from '@tatva/icons/native';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Button } from '@/components/Button';
import { FilterChip, StatusPill } from '@/components/Display';
import { EmptyState } from '@/components/EmptyState';
import { IconButton } from '@/components/IconButton';
import { Dialog, useToast } from '@/components/Overlays';
import { PushedScreen } from '@/components/PushedScreen';
import { TextLink } from '@/components/SignInParts';
import { Banner, ErrorState, RestrictedNotice, Skeleton } from '@/components/States';
import { Text } from '@/components/Text';
import {
  AI_UNDO_MS,
  AI_UNDO_SHOWN_MS,
  aiApi,
  askedFor,
  isStep,
  IMAGE_CAPABILITIES,
  isAiRunReported,
  isTerminalShown,
  keepRun,
  loadAiRuns,
  rememberAiRuns,
  runState,
  useAiStatus,
  type RunsLoad,
  type RunState,
} from '@/lib/ai';
import { useAuth } from '@/lib/auth';
import { useIsOffline, useOnReconnect } from '@/lib/connection';
import { formatDay } from '@/lib/dates';
import { color, radius, size, space } from '@/theme';
import { AIConsentSheet } from './AIConsentSheet';
import { AiFeedbackPanel } from './AiFeedbackPanel';
import { AITagCorner } from './AITag';
import {
  AI_TAG_INLINE,
  CAPABILITY_NAME,
  deleteTitle,
  FEEDBACK,
  HISTORY,
  type AiRole,
} from './copy';
import { PrivateImage } from './PrivateImage';
import { openHref, RunRow, runPill, runPlace } from './RunRow';
import { UsageMeter } from './UsageMeter';
import { useAiConsent } from './useAiConsent';

const STATES: readonly RunState[] = ['any', 'going', 'ready', 'failed'];

/**
 * Splits the list into its groups: what is still going or did not work first (058 V3), then the two
 * AI-10 groups (68.1), "Not kept yet" and "Kept".
 */
export function historyGroups(runs: AiRunSummary[], state: RunState = 'any') {
  const mine = runs.filter((r) => !isStep(r) && (state === 'any' || runState(r) === state));
  const shown = mine.filter(isTerminalShown);
  const byNewest = (a: AiRunSummary, b: AiRunSummary) => b.created_at.localeCompare(a.created_at);
  return {
    open: mine.filter((r) => !isTerminalShown(r) && askedFor(r)).sort(byNewest),
    notKept: shown.filter((r) => r.kept_count === 0).sort(byNewest),
    kept: shown.filter((r) => r.kept_count > 0).sort(byNewest),
  };
}

function statusLine(run: AiRunSummary): string {
  const parts: string[] = [
    runPill(run.status).label,
    run.kept_count > 0 ? HISTORY.kept : HISTORY.notKept,
  ];
  if (isAiRunReported(run.id)) parts.push(HISTORY.underReview);
  return parts.join(' · ');
}

function HistoryRow({
  run,
  focused = false,
  offline,
  busy,
  onKeep,
  onDiscard,
  onDelete,
  onFeedback,
  feedback,
}: {
  run: AiRunSummary;
  /** Opened from H-11 or a link at this design (A1, D-A1-29): drawn selected. */
  focused?: boolean;
  offline: boolean;
  busy: boolean;
  onKeep: () => void;
  onDiscard: () => void;
  onDelete: () => void;
  /** P2.8 (screen 059): "Was this useful?" on a finished result with an output to note it on. */
  onFeedback?: () => void;
  /** 059: the open question, under this row. */
  feedback?: ReactNode;
}) {
  const name = CAPABILITY_NAME[run.capability];
  const date = formatDay(run.created_at);
  const image = IMAGE_CAPABILITIES.includes(run.capability);
  const kept = run.kept_count > 0;
  const review = isAiRunReported(run.id);
  const pill = runPill(run.status);
  const what = `${name.title}, ${date}`;
  return (
    <View
      style={[styles.row, focused && styles.rowFocused]}
      testID={`ai-run-${run.id}`}
      accessibilityState={focused ? { selected: true } : undefined}
    >
      <Pressable
        style={styles.rowMain}
        accessible
        accessibilityRole={openHref(run) ? 'button' : undefined}
        accessibilityLabel={[name.title, AI_TAG_INLINE, runPlace(run), statusLine(run)].join(', ')}
        disabled={!openHref(run)}
        onPress={() => {
          const href = openHref(run);
          if (href) router.push(href);
        }}
      >
        {image ? (
          <View style={styles.thumb}>
            <Icon name="ai" size={size.iconMd} color={color.textTertiary} />
            {run.cover_file_id ? (
              <PrivateImage
                fileId={run.cover_file_id}
                variant="thumb"
                style={StyleSheet.absoluteFill}
                label={name.title}
                spokenByParent
              />
            ) : null}
            <AITagCorner variant="icon" />
          </View>
        ) : (
          <View style={styles.docIcon}>
            <Icon name="document" size={size.iconMd} color={color.textSecondary} />
          </View>
        )}
        <View style={styles.rowText}>
          <Text variant="body" numberOfLines={2}>
            {name.title}
          </Text>
          {/* 058: the group above already says kept or not; the pill says how it came out. */}
          <View style={styles.pills}>
            <StatusPill tone={pill.tone} icon={pill.icon} label={pill.label} />
            {review ? <StatusPill tone="neutral" icon="show" label={HISTORY.underReview} /> : null}
          </View>
          <Text variant="caption" tone="tertiary">
            {runPlace(run)}
          </Text>
        </View>
      </Pressable>
      {/* Their own line: beside the name they left it no width on a phone. */}
      <View style={styles.rowActions}>
        {onFeedback ? (
          <Button
            label={FEEDBACK.useful}
            accessibilityLabel={`${FEEDBACK.usefulTitle} ${what}`}
            variant="tertiary"
            size="sm"
            fullWidth={false}
            disabled={offline}
            onPress={onFeedback}
          />
        ) : null}
        {kept ? (
          <IconButton
            icon="delete"
            label={`${HISTORY.delete} ${what}`}
            disabled={offline || busy}
            onPress={onDelete}
          />
        ) : (
          <>
            <Button
              label={HISTORY.keep}
              accessibilityLabel={`${HISTORY.keep} ${what}`}
              variant="tertiary"
              size="sm"
              fullWidth={false}
              disabled={offline}
              loading={busy}
              onPress={onKeep}
            />
            <Button
              label={HISTORY.discard}
              accessibilityLabel={`${HISTORY.discard} ${what}`}
              variant="tertiary"
              size="sm"
              fullWidth={false}
              disabled={offline || busy}
              onPress={onDiscard}
            />
          </>
        )}
      </View>
      {feedback}
    </View>
  );
}

/**
 * AI-10 My AI designs and drafts (prompt 68.1): everything AI made in the active role, filters per
 * role, the "Not kept yet" group (Keep, Discard with Undo for 4,000 ms) above "Kept" (Delete with a
 * Dialog that says what is removed and what stays). Reported items read "Under review". Offline
 * reads the cached list with changes off; consent withdrawn keeps the list readable and deletable.
 */
export function AiHistory({ focus }: { focus?: string } = {}) {
  const toast = useToast();
  const { state: auth } = useAuth();
  const me = auth.kind === 'signed_in' ? auth.me : null;
  const role: AiRole = me?.active_role === 'professional' ? 'professional' : 'homeowner';
  const offline = useIsOffline();
  const { status, reload: reloadStatus } = useAiStatus();
  const consent = useAiConsent({ status, role, onChanged: reloadStatus });

  const [load, setLoad] = useState<RunsLoad>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const [filter, setFilter] = useState<RunState>('any');
  const [loadingMore, setLoadingMore] = useState(false);
  const [hidden, setHidden] = useState<ReadonlySet<string>>(new Set());
  const [busyId, setBusyId] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [target, setTarget] = useState<AiRunSummary | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [feedbackFor, setFeedbackFor] = useState<string | null>(null);
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());

  useEffect(() => {
    let active = true;
    void loadAiRuns().then((next) => active && setLoad(next));
    return () => {
      active = false;
    };
  }, [attempt]);
  const retry = useCallback(() => setAttempt((a) => a + 1), []);
  // The list kept on the phone is read again when the connection returns.
  useOnReconnect(load.kind === 'ready' && !!load.cached, () => {
    retry();
    reloadStatus();
  });

  const runs = load.kind === 'ready' ? load.runs : [];
  const setRuns = useCallback((fn: (r: AiRunSummary[]) => AiRunSummary[]) => {
    setLoad((l) => {
      if (l.kind !== 'ready') return l;
      const next = fn(l.runs);
      rememberAiRuns(next);
      return { ...l, runs: next };
    });
  }, []);

  const next = load.kind === 'ready' ? load.next : null;
  /** 058 V7: the runs before the last one shown. A run that moved between two reads shows once. */
  async function loadMore() {
    if (!next || loadingMore) return;
    setLoadingMore(true);
    setProblem(null);
    try {
      const older = await aiApi.runs({ cursor: next });
      setRuns((all) => [...all, ...older.data.filter((o) => !all.some((r) => r.id === o.id))]);
      setLoad((l) => (l.kind === 'ready' && !l.cached ? { ...l, next: older.next_cursor } : l));
    } catch {
      setProblem(HISTORY.loadMoreFailed);
    } finally {
      setLoadingMore(false);
    }
  }

  const unhide = (id: string) =>
    setHidden((h) => {
      const next = new Set(h);
      next.delete(id);
      return next;
    });

  async function keep(run: AiRunSummary) {
    setBusyId(run.id);
    setProblem(null);
    try {
      await keepRun(run.id);
      setRuns((all) =>
        all.map((r) => (r.id === run.id ? { ...r, kept_count: Math.max(1, r.kept_count) } : r)),
      );
      toast(HISTORY.keptToast);
    } catch {
      setProblem(HISTORY.keepFailed);
    } finally {
      setBusyId(null);
    }
  }

  function discard(run: AiRunSummary) {
    setProblem(null);
    setHidden((h) => new Set(h).add(run.id));
    const commit = () => {
      timers.current.delete(run.id);
      aiApi.remove(run.id).then(
        () => {
          setRuns((all) => all.filter((r) => r.id !== run.id));
          unhide(run.id);
        },
        () => {
          unhide(run.id);
          setProblem(HISTORY.deleteFailed);
        },
      );
    };
    // It goes on counting after this page is left, and so does "Undo", which every page shows.
    // Counted from the moment "Undo" is on the screen. If it never shows, nothing is deleted.
    let counting = false;
    toast(
      HISTORY.discardedToast,
      {
        label: HISTORY.undo,
        onShown: () => {
          if (counting) return;
          counting = true;
          timers.current.set(run.id, setTimeout(commit, AI_UNDO_MS));
        },
        onPress: () => {
          const pending = timers.current.get(run.id);
          // Too late to take back: the row must not return only to be gone on the next visit.
          if (!pending) return;
          clearTimeout(pending);
          timers.current.delete(run.id);
          unhide(run.id);
        },
      },
      // "Undo" leaves before the deletion, so it is never offered after it.
      AI_UNDO_SHOWN_MS,
    );
  }

  async function confirmDelete() {
    if (!target) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      await aiApi.remove(target.id);
      const id = target.id;
      setRuns((all) => all.filter((r) => r.id !== id));
      setTarget(null);
      toast(HISTORY.deletedToast);
    } catch {
      setDeleteError(HISTORY.deleteFailed);
    } finally {
      setDeleting(false);
    }
  }

  const title = role === 'professional' ? HISTORY.titleProfessional : HISTORY.titleHomeowner;
  const visible = runs.filter((r) => !hidden.has(r.id));
  // The design H-11 or a link opened leads its group, so it is in view without scrolling (D-A1-29).
  const lead = (list: AiRunSummary[]) =>
    focus ? [...list.filter((r) => r.id === focus), ...list.filter((r) => r.id !== focus)] : list;
  // 061: offline the chips are off, so a state picked earlier must not hide part of the saved list.
  const state = offline ? 'any' : filter;
  const grouped = historyGroups(visible, state);
  const groups = {
    open: grouped.open,
    notKept: lead(grouped.notKept),
    kept: lead(grouped.kept),
  };
  const all = historyGroups(visible);
  const anyMade = all.notKept.length + all.kept.length > 0;
  const anyShown = anyMade || all.open.length > 0;
  const suspended = me !== null && (me.status === 'suspended' || me.suspension !== null);
  const withdrawn = status !== null && status.consent.given_at === null && anyMade;

  const row = (run: AiRunSummary) => (
    <HistoryRow
      key={run.id}
      run={run}
      focused={run.id === focus}
      offline={offline}
      busy={busyId === run.id}
      onKeep={() => void keep(run)}
      onDiscard={() => discard(run)}
      onDelete={() => {
        setDeleteError(null);
        setTarget(run);
      }}
      onFeedback={
        run.status === 'done' && run.cover_output_id
          ? () => setFeedbackFor((open) => (open === run.id ? null : run.id))
          : undefined
      }
      feedback={
        feedbackFor === run.id && run.cover_output_id ? (
          <AiFeedbackPanel
            run={run}
            outputId={run.cover_output_id}
            onClose={() => setFeedbackFor(null)}
            onSent={() => toast(FEEDBACK.thanks)}
          />
        ) : undefined
      }
    />
  );

  /** 058 V3, V5: a count beside the group, once the whole list is here to count. */
  const heading = (label: string, list: AiRunSummary[]) =>
    next || (load.kind === 'ready' && load.cached) ? label : `${label} (${list.length})`;

  let body;
  if (load.kind === 'loading') {
    body = (
      <View style={styles.group}>
        <Skeleton preset="row" />
        <Skeleton preset="row" />
        <Skeleton preset="row" />
      </View>
    );
  } else if (load.kind === 'failed') {
    body = (
      <ErrorState
        title={HISTORY.loadFailedTitle}
        message={HISTORY.loadFailedBody}
        onRetry={() => {
          setLoad({ kind: 'loading' });
          retry();
        }}
      />
    );
  } else if (!anyShown && !next) {
    const pro = role === 'professional';
    body = (
      <EmptyState
        icon="ai"
        title={HISTORY.emptyTitle}
        body={pro ? HISTORY.emptyProfessional : HISTORY.emptyHomeowner}
        action={
          <Button
            label={pro ? HISTORY.emptyActionProfessional : HISTORY.emptyActionHomeowner}
            onPress={() => router.push(pro ? '/messages' : '/ai')}
          />
        }
      />
    );
  } else if (groups.open.length + groups.notKept.length + groups.kept.length === 0) {
    body = (
      <View style={styles.group}>
        <Text variant="body" tone="secondary">
          {state === 'any' ? HISTORY.emptyTitle : HISTORY.stateEmpty[state]}
          {next ? ` ${HISTORY.stateEmptyMore}` : ''}
        </Text>
        {state === 'any' ? null : (
          <Button
            label={HISTORY.showAll}
            variant="secondary"
            size="md"
            fullWidth={false}
            onPress={() => setFilter('any')}
          />
        )}
      </View>
    );
  } else {
    body = (
      <>
        {groups.open.length > 0 ? (
          <View style={styles.group} testID="ai-group-open">
            <Text variant="eyebrow" tone="tertiary" accessibilityRole="header">
              {heading(HISTORY.open, groups.open)}
            </Text>
            {groups.open.map((run) => (
              <RunRow key={run.id} run={run} />
            ))}
          </View>
        ) : null}
        {groups.notKept.length > 0 ? (
          <View style={[styles.group, styles.notKept]} testID="ai-group-not-kept">
            <Text variant="eyebrow" tone="tertiary" accessibilityRole="header">
              {heading(HISTORY.notKept, groups.notKept)}
            </Text>
            {groups.notKept.map(row)}
          </View>
        ) : null}
        {groups.kept.length > 0 ? (
          <View style={styles.group} testID="ai-group-kept">
            <Text variant="eyebrow" tone="tertiary" accessibilityRole="header">
              {heading(HISTORY.kept, groups.kept)}
            </Text>
            {groups.kept.map(row)}
          </View>
        ) : null}
      </>
    );
  }

  return (
    <PushedScreen title={title}>
      {suspended ? <RestrictedNotice kind="suspended" /> : null}
      {withdrawn ? (
        <Banner
          tone="info"
          title={HISTORY.withdrawnBanner}
          action={
            <Button
              label={HISTORY.turnOnAgain}
              variant="tertiary"
              size="sm"
              fullWidth={false}
              disabled={offline}
              onPress={consent.openReview}
            />
          }
        />
      ) : null}
      {load.kind === 'ready' && load.cached ? (
        <Banner
          tone="neutral"
          title={HISTORY.cachedBanner}
          action={
            <Button
              label={HISTORY.retry}
              variant="tertiary"
              size="sm"
              fullWidth={false}
              onPress={retry}
            />
          }
        />
      ) : null}
      {offline && load.kind === 'ready' ? (
        <Text variant="small" tone="secondary">
          {HISTORY.offlineReason}
        </Text>
      ) : null}
      {problem ? <Banner tone="danger" title={problem} urgent /> : null}

      <View
        style={styles.chips}
        accessibilityRole="radiogroup"
        accessibilityLabel={HISTORY.statesLabel}
      >
        {STATES.map((s) => (
          <FilterChip
            key={s}
            single
            label={HISTORY.states[s]}
            selected={state === s}
            disabled={offline}
            onPress={() => setFilter(s)}
            testID={`ai-state-${s}`}
          />
        ))}
      </View>

      {body}

      {next ? (
        <Button
          label={HISTORY.loadMore}
          variant="secondary"
          disabled={offline}
          loading={loadingMore}
          onPress={() => void loadMore()}
          testID="ai-load-more"
        />
      ) : null}

      <View style={styles.foot}>
        <UsageMeter
          status={status?.capabilities.room_redesign}
          kind={role === 'professional' ? 'drafts' : 'designs'}
        />
        <TextLink label={HISTORY.consentLink} onPress={consent.openReview} />
      </View>

      <Dialog
        visible={target !== null}
        title={target ? deleteTitle(CAPABILITY_NAME[target.capability].noun) : ''}
        body={HISTORY.deleteBody}
        confirmLabel={HISTORY.delete}
        cancelLabel={HISTORY.deleteCancel}
        submittingLabel={HISTORY.delete}
        submitting={deleting}
        destructive
        error={deleteError}
        onConfirm={() => void confirmDelete()}
        onCancel={() => setTarget(null)}
      />
      <AIConsentSheet {...consent.sheet} />
    </PushedScreen>
  );
}

const styles = StyleSheet.create({
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space[8], paddingVertical: space[4] },
  group: { gap: space[8] },
  notKept: {
    backgroundColor: color.bgSubtle,
    borderRadius: radius.tile,
    padding: space[12],
  },
  row: {
    gap: space[4],
    minHeight: size.row,
    borderBottomWidth: size.hairline,
    borderBottomColor: color.borderSubtle,
    paddingVertical: space[8],
  },
  rowFocused: { backgroundColor: color.surfaceSelected, borderRadius: radius.tile },
  rowMain: { flexDirection: 'row', alignItems: 'center', gap: space[12] },
  rowText: { flex: 1, gap: space[2], alignItems: 'flex-start' },
  pills: { flexDirection: 'row', flexWrap: 'wrap', gap: space[8] },
  rowActions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space[8] },
  thumb: {
    width: space[56],
    height: space[56],
    borderRadius: radius.tile,
    backgroundColor: color.bgSunken,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  docIcon: { width: space[40], alignItems: 'center' },
  foot: { gap: space[8], paddingTop: space[16] },
});
