import {
  DRAWING_ISSUE_PURPOSE_LABELS,
  type DrawingIssue,
  type DrawingIssueApprovalState,
} from '@tatva/contracts';
import { useEffect, useState } from 'react';
import { Linking, Pressable, StyleSheet, View } from 'react-native';
import { Button } from '@/components/Button';
import { StatusPill } from '@/components/Display';
import { PushedScreen } from '@/components/PushedScreen';
import { Banner, Skeleton } from '@/components/States';
import { Text } from '@/components/Text';
import { NetworkError } from '@/lib/api';
import { formatDay } from '@/lib/dates';
import { useLoad } from '@/lib/design';
import { issuesDrawing, issuesOutOfDate, newestFirst, planDrawingsApi } from '@/lib/plan-drawings';
import { plansApi } from '@/lib/plans';
import { color, size, space, type Tone } from '@/theme';
import type { IconName } from '@tatva/icons/native';
import { PLAN_EDIT } from './copy';
import { IssueSheet } from './IssueSheet';

const APPROVAL: Record<DrawingIssueApprovalState, { tone: Tone; icon: IconName }> = {
  none: { tone: 'warning', icon: 'status-pending' },
  approved: { tone: 'success', icon: 'status-success' },
  rejected: { tone: 'danger', icon: 'status-attention' },
  withdrawn: { tone: 'neutral', icon: 'status-cancelled' },
};

/**
 * Design parity P4.1 (067): a plan's issued drawing sets on the phone. Every field is the issue's
 * own (Scenario 2 W1.09): revision letter, purpose, plan version, date, who issued it, the checks
 * when it was issued, the approval and "Superseded by". "Out of date" shows when the plan has a
 * newer version than the newest issue. The files open from the short-lived links in
 * `GET /plans/:id/issues/:issueId`. The reference's "File size" and drawing title ("Elevation,
 * Kitchen Wall 2") have no source in the issue record, so they are not shown.
 *
 * P2.13: the owner issues a set from here (`IssueSheet`, `POST /plans/:id/issues`) and draws a
 * failed one again (`POST .../retry`), as on the web. Editors and viewers see no issue action; the
 * server refuses them too. While an issue is being drawn the list is read again every
 * `DRAWING_POLL_MS`, so it turns ready without leaving the screen.
 */
export const DRAWING_POLL_MS = 10_000;

export function DrawingsScreen({ planId }: { planId: string }) {
  const plan = useLoad(() => plansApi.get(planId), `drawings-plan:${planId}`);
  const issues = useLoad(() => planDrawingsApi.list(planId), `drawings:${planId}`);
  const [pick, setPick] = useState<string | null>(null);
  const [issuing, setIssuing] = useState(false);
  const [notice, setNotice] = useState<DrawingIssue | null>(null);
  const drawing = issues.data ? issuesDrawing(issues.data.items) : false;
  const reloadIssues = issues.reload;
  useEffect(() => {
    if (!drawing) return;
    const t = setTimeout(reloadIssues, DRAWING_POLL_MS);
    return () => clearTimeout(t);
  }, [drawing, issues.data, reloadIssues]);

  if (issues.error || plan.error) {
    return (
      <PushedScreen title={PLAN_EDIT.drawingsTitle}>
        <Banner tone="neutral" title={PLAN_EDIT.drawingsFailed} />
        <Button
          label={PLAN_EDIT.tryAgain}
          variant="secondary"
          onPress={() => {
            plan.reload();
            issues.reload();
          }}
        />
      </PushedScreen>
    );
  }
  if (!issues.data || !plan.data) {
    return (
      <PushedScreen title={PLAN_EDIT.drawingsTitle}>
        <Skeleton preset="row" />
      </PushedScreen>
    );
  }

  const list = newestFirst(issues.data.items);
  const current = plan.data.current_version;
  const stale = issuesOutOfDate(list, current);
  const selected = list.find((i) => i.id === pick) ?? list[0] ?? null;
  const owner = plan.data.my_role === 'owner';
  // The set just issued, as it stands now: the list is read again until it is drawn.
  const issued = notice ? (list.find((i) => i.id === notice.id) ?? notice) : null;
  const noticeLine = issued
    ? (issued.render_status === 'ready' ? PLAN_EDIT.issuedReady : PLAN_EDIT.issuedLine)(
        issued.revision,
      )
    : null;

  return (
    <PushedScreen title={PLAN_EDIT.drawingsTitle}>
      <Text variant="caption" tone="tertiary">
        {PLAN_EDIT.planLine(plan.data.title, current)}
      </Text>
      {stale ? (
        <View testID="drawings-out-of-date" style={styles.group}>
          <StatusPill tone="warning" icon="status-warning" label={PLAN_EDIT.outOfDate} />
          <Text variant="small" tone="secondary">
            {PLAN_EDIT.outOfDateLine(list[0]!.version, current)}
          </Text>
        </View>
      ) : null}
      <Text variant="title2" accessibilityRole="header">
        {PLAN_EDIT.issues}
      </Text>
      {owner ? (
        <Button
          label={PLAN_EDIT.issueAction}
          icon="document"
          variant={list.length === 0 ? 'primary' : 'secondary'}
          onPress={() => {
            setNotice(null);
            setIssuing(true);
          }}
          testID="drawings-issue"
        />
      ) : null}
      {noticeLine ? (
        <Text
          variant="small"
          tone="secondary"
          accessibilityLiveRegion="polite"
          testID="drawings-notice"
        >
          {noticeLine}
        </Text>
      ) : null}
      {list.length === 0 ? (
        <Text variant="body" tone="secondary" testID="drawings-empty">
          {owner ? PLAN_EDIT.noIssuesOwner : PLAN_EDIT.noIssues}
        </Text>
      ) : (
        <View style={styles.list}>
          {list.map((i) => (
            <IssueRow
              key={i.id}
              issue={i}
              selected={selected?.id === i.id}
              onPress={() => setPick(i.id)}
            />
          ))}
        </View>
      )}
      {selected ? (
        <IssueDetails
          key={selected.id}
          planId={planId}
          issue={selected}
          owner={owner}
          onRetried={reloadIssues}
        />
      ) : null}
      {issuing ? (
        <IssueSheet
          planId={planId}
          version={current}
          onClose={() => setIssuing(false)}
          onIssued={(made) => {
            setIssuing(false);
            setPick(made.id);
            setNotice(made);
            reloadIssues();
          }}
        />
      ) : null}
    </PushedScreen>
  );
}

function IssueRow({
  issue,
  selected,
  onPress,
}: {
  issue: DrawingIssue;
  selected: boolean;
  onPress: () => void;
}) {
  const a = APPROVAL[issue.approval];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={onPress}
      style={[styles.row, selected && styles.rowOn]}
      testID={`drawing-${issue.revision}`}
    >
      <Text variant="label">{PLAN_EDIT.revision(issue.revision)}</Text>
      <Text variant="small" tone="secondary">
        {PLAN_EDIT.issueLine(
          DRAWING_ISSUE_PURPOSE_LABELS[issue.purpose],
          issue.version,
          formatDay(issue.created_at),
        )}
      </Text>
      <View style={styles.pills}>
        {issue.superseded_by ? (
          <StatusPill
            tone="neutral"
            icon="history"
            label={PLAN_EDIT.supersededBy(issue.superseded_by)}
          />
        ) : issue.purpose === 'client_approval' ? (
          <StatusPill tone={a.tone} icon={a.icon} label={PLAN_EDIT.approval[issue.approval]} />
        ) : null}
      </View>
    </Pressable>
  );
}

function IssueDetails({
  planId,
  issue,
  owner,
  onRetried,
}: {
  planId: string;
  issue: DrawingIssue;
  owner: boolean;
  onRetried: () => void;
}) {
  // Read again when the drawing's state changes, so the files show once it is ready.
  const detail = useLoad(
    () => planDrawingsApi.get(planId, issue.id),
    `drawing:${issue.id}:${issue.render_status}`,
  );
  const [openError, setOpenError] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [retryError, setRetryError] = useState<string | null>(null);
  const retry = async () => {
    setRetrying(true);
    setRetryError(null);
    try {
      await planDrawingsApi.retry(planId, issue.id);
      onRetried();
    } catch (e) {
      setRetryError(
        e instanceof NetworkError ? PLAN_EDIT.offlineTryAgain : PLAN_EDIT.drawAgainFailed,
      );
    } finally {
      setRetrying(false);
    }
  };
  const files = detail.data?.files ?? [];
  const open = (url: string) => {
    setOpenError(false);
    Linking.openURL(url).catch(() => setOpenError(true));
  };
  const facts: [string, string][] = [
    [
      PLAN_EDIT.madeFrom,
      PLAN_EDIT.madeFromLine(
        issue.version,
        formatDay(issue.created_at),
        issue.issued_by === 'You' ? 'you' : issue.issued_by,
      ),
    ],
    [
      PLAN_EDIT.revisionLabel,
      issue.purpose === 'client_approval'
        ? `${PLAN_EDIT.revision(issue.revision)}, ${PLAN_EDIT.approval[issue.approval]}`
        : PLAN_EDIT.revision(issue.revision),
    ],
    [
      PLAN_EDIT.checksLabel,
      PLAN_EDIT.checksLine(issue.lint_summary.errors, issue.lint_summary.warnings),
    ],
    [PLAN_EDIT.paperLabel, issue.paper],
    ...(issue.note ? ([[PLAN_EDIT.noteLabel, issue.note]] as [string, string][]) : []),
  ];
  return (
    <View style={styles.group} testID="drawing-details">
      <Text variant="title2" accessibilityRole="header">
        {PLAN_EDIT.details}
      </Text>
      <View style={styles.card}>
        {facts.map(([k, v]) => (
          <View key={k} style={styles.fact}>
            <Text variant="eyebrow" tone="secondary">
              {k}
            </Text>
            <Text variant="body">{v}</Text>
          </View>
        ))}
      </View>
      {issue.render_status !== 'ready' ? (
        <Text variant="small" tone="secondary" testID="drawing-not-ready">
          {`${PLAN_EDIT.render[issue.render_status]}. ${PLAN_EDIT.filesNotReady}`}
        </Text>
      ) : detail.data && files.length === 0 ? (
        <Text variant="small" tone="secondary" testID="drawing-file-gone">
          {PLAN_EDIT.fileGone}
        </Text>
      ) : detail.data ? (
        files.map((f) => (
          <Button
            key={f.role}
            label={
              f.role === 'issued'
                ? PLAN_EDIT.openIssued(f.page_count)
                : PLAN_EDIT.openStamped(f.page_count)
            }
            icon="document"
            trailingIcon="external-link"
            variant={f.role === 'issued' ? 'primary' : 'secondary'}
            onPress={() => open(f.url)}
            testID={`drawing-open-${f.role}`}
          />
        ))
      ) : detail.error ? (
        <Banner tone="neutral" title={PLAN_EDIT.drawingsFailed} />
      ) : (
        <Skeleton preset="row" />
      )}
      {issue.render_status === 'failed' && owner ? (
        <Button
          label={PLAN_EDIT.drawAgain}
          variant="secondary"
          loading={retrying}
          onPress={() => void retry()}
          testID="drawing-retry"
        />
      ) : null}
      {retryError ? <Banner tone="danger" title={retryError} /> : null}
      {openError ? <Banner tone="danger" title={PLAN_EDIT.openFailed} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  group: { gap: space[8] },
  list: { borderTopWidth: size.hairline, borderTopColor: color.borderSubtle },
  row: {
    gap: space[4],
    minHeight: size.target,
    paddingVertical: space[12],
    paddingHorizontal: space[16],
    borderBottomWidth: size.hairline,
    borderBottomColor: color.borderSubtle,
  },
  rowOn: {
    backgroundColor: color.surfaceSelected,
    borderLeftWidth: size.indicator,
    borderLeftColor: color.actionPrimary,
  },
  pills: { flexDirection: 'row', flexWrap: 'wrap', gap: space[8] },
  card: {
    gap: space[16],
    padding: space[16],
    backgroundColor: color.surfaceCard,
    borderWidth: size.hairline,
    borderColor: color.borderSubtle,
  },
  fact: { gap: space[4] },
});
