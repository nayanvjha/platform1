import {
  planFindingCounts,
  planFindingsLine,
  planGateRefusalOf,
  type PlanCommentAnchor,
  type PlanDetail,
  type PlanGateRefusal,
  type PlanThread,
} from '@tatva/contracts';
import { GateNotice } from '@/components/plans/GateNotice';
import { designApprovalWording } from '@tatva/core';
import { planGate, type Point } from '@tatva/design';
import { useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Button } from '@/components/Button';
import { FilterChip, StatusPill } from '@/components/Display';
import { Dialog } from '@/components/Overlays';
import { PushedScreen } from '@/components/PushedScreen';
import { Banner, Skeleton } from '@/components/States';
import { Text } from '@/components/Text';
import { PlanLabel } from '@/components/plans/PlanLabel';
import { PlanView2D } from '@/components/plans/PlanView2D';
import { ApiError, NetworkError } from '@/lib/api';
import { useLoad } from '@/lib/design';
import { useIsOffline } from '@/lib/connection';
import { featureOn, useFeatures } from '@/lib/features';
import {
  changeLines,
  decisionsOn,
  lastApprovedBefore,
  mayDecide,
  numberThreads,
  pinsOnLevel,
  planReviewApi,
} from '@/lib/plan-review';
import { planUnits, roomRows } from '@/lib/plan-view-model';
import { plansApi, PlanTooNewError } from '@/lib/plans';
import { shortDate } from '@/lib/pro-onboarding';
import { color, radius, size, space } from '@/theme';
import { PLAN_REVIEW } from './copy';
import {
  authorName,
  commentProblem,
  commentText,
  ComposeDialog,
  ThreadSheet,
} from './ReviewSheets';

/** The words for a decision the server refused. */
export function decisionProblem(e: unknown): string {
  if (e instanceof NetworkError) return PLAN_REVIEW.offline;
  if (e instanceof ApiError) {
    if (e.code === 'APPROVAL_CONFLICT') return PLAN_REVIEW.decideConflict;
    if (e.code === 'APPROVAL_STALE') return PLAN_REVIEW.decideStale;
    if (e.status === 404) return PLAN_REVIEW.decideNotAllowed;
  }
  return PLAN_REVIEW.decideFailed;
}

/**
 * Design parity P2.18 (076, 077): review the current version of a plan on the phone. The plan with
 * numbered comment pins, the version's author and note, what changed since the last approved
 * version, the comments (open first), and the decision. While the plan loads the screen shows the
 * shape of what is coming (077). Every action is an existing route (see `lib/plan-review.ts`):
 * comments for the people on the plan, the decision for the project's homeowner or professional.
 * The decision is shown only where the server can take it: the project record switch on, a plan in
 * a home project, the caller its owner or professional (`/home-projects/:id/people`), and the
 * project's approvals readable; once this session records a decision the buttons go.
 */
export function PlanReviewScreen({ id }: { id: string }) {
  const plan = useLoad(() => plansApi.get(id), `plan-review:${id}`);

  if (!plan.data) {
    const failed = plan.error;
    const tooNew = failed instanceof PlanTooNewError;
    return (
      <PushedScreen title={PLAN_REVIEW.loading}>
        {failed ? (
          <View style={styles.block}>
            <Banner tone="neutral" title={tooNew ? PLAN_REVIEW.tooNew : PLAN_REVIEW.loadFailed} />
            {!tooNew ? (
              <Button label={PLAN_REVIEW.tryAgain} variant="secondary" onPress={plan.reload} />
            ) : null}
          </View>
        ) : (
          <View style={styles.block} testID="plan-review-loading">
            <Skeleton preset="image" />
            <Skeleton preset="avatar" />
            <Skeleton preset="avatar" />
            <Skeleton preset="lines" />
          </View>
        )}
      </PushedScreen>
    );
  }
  return <Review key={plan.data.current_version} detail={plan.data} reloadPlan={plan.reload} />;
}

type Compose = { anchor: PlanCommentAnchor } | null;

function Review({ detail, reloadPlan }: { detail: PlanDetail; reloadPlan: () => void }) {
  const planId = detail.id;
  const version = detail.current_version;
  const scene = detail.scene;
  const units = planUnits(scene);
  const features = useFeatures();
  const levels = useMemo(() => [...scene.levels].sort((a, b) => a.order - b.order), [scene]);
  const [levelId, setLevelId] = useState(levels[0]!.id);
  const scaleGate = featureOn(features, 'mvx_plan_scale_gate');
  const gateOn = featureOn(features, 'mvx_plan_approval_gate');
  const offline = useIsOffline();
  const rows = useMemo(() => roomRows(scene, units, [], { scaleGate }), [scene, units, scaleGate]);
  const [selectedRoom, setSelectedRoom] = useState<string | null>(null);

  const canComment = detail.my_role !== undefined && detail.my_role !== 'viewer';
  const threads = useLoad(
    () => (canComment ? planReviewApi.threads(planId) : Promise.resolve(null)),
    `plan-review-threads:${planId}:${canComment}`,
  );
  const versions = useLoad(() => planReviewApi.versions(planId), `plan-review-versions:${planId}`);
  const projectId = detail.project_id ?? null;
  // The project's owner and professional are plan editors at least (`plan-access.ts`), so a lower
  // plan role never asks who is on the project.
  const spine =
    featureOn(features, 'project_spine') &&
    projectId !== null &&
    (detail.my_role === 'owner' || detail.my_role === 'editor');
  const people = useLoad(
    () => (spine && projectId ? planReviewApi.people(projectId) : Promise.resolve(null)),
    `plan-review-people:${projectId}:${spine}`,
  );
  const decidable = spine && people.data !== null && mayDecide(people.data);
  const approvals = useLoad(
    () => (decidable && projectId ? planReviewApi.approvals(projectId) : Promise.resolve(null)),
    `plan-review-approvals:${projectId}:${decidable}`,
  );
  const base = approvals.data ? lastApprovedBefore(approvals.data.data, planId, version) : null;
  const compare = useLoad(
    () => (base !== null ? planReviewApi.compare(planId, base, version) : Promise.resolve(null)),
    `plan-review-compare:${planId}:${base}:${version}`,
  );

  const [placing, setPlacing] = useState(false);
  const [compose, setCompose] = useState<Compose>(null);
  const [openThread, setOpenThread] = useState<string | null>(null);
  const [deciding, setDeciding] = useState<'approve' | 'changes' | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [refusal, setRefusal] = useState<PlanGateRefusal | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  /** This session recorded a decision on the version: the buttons go (a second is a conflict). */
  const [decided, setDecided] = useState(false);
  /** "Ask for changes" posted its comment; a retry after a failed decision sends only the decision. */
  const changesPosted = useRef(false);

  const numbered = useMemo(() => numberThreads(threads.data?.items ?? []), [threads.data]);
  const pins = pinsOnLevel(numbered, levelId);
  const open = numbered.find((x) => x.thread.id === openThread) ?? null;
  const summary = versions.data?.items.find((v) => v.version === version) ?? null;
  const decisions = approvals.data ? decisionsOn(approvals.data.data, planId, version) : [];
  const commentsGone = threads.error instanceof ApiError && threads.error.status === 404;

  const upsert = (t: PlanThread) => {
    threads.setData((d) =>
      d
        ? {
            ...d,
            items: d.items.some((x) => x.id === t.id)
              ? d.items.map((x) => (x.id === t.id ? t : x))
              : [t, ...d.items],
          }
        : d,
    );
  };

  const place = (at: Point) => {
    setPlacing(false);
    setCompose({
      anchor: {
        kind: 'point',
        level_id: levelId,
        x_mm: Math.round(at.x),
        y_mm: Math.round(at.y),
      },
    });
  };

  const postComment = async (text: string): Promise<string | null> => {
    if (!compose) return null;
    try {
      const t = await planReviewApi.createThread(planId, compose.anchor, text);
      upsert(t);
      setCompose(null);
      return null;
    } catch (e) {
      return commentProblem(e, PLAN_REVIEW.sendFailed);
    }
  };

  const approve = async () => {
    if (!projectId) return;
    setBusy(true);
    setProblem(null);
    setRefusal(null);
    try {
      await planReviewApi.decide(projectId, planId, version, true);
      setDecided(true);
      setDeciding(null);
      setNotice(PLAN_REVIEW.approvedNotice(version));
      approvals.reload();
    } catch (e) {
      setDeciding(null);
      // PS-05: a refused version says what to fix and leads to it.
      const gate = e instanceof ApiError ? planGateRefusalOf(e.details) : null;
      setRefusal(gate);
      setProblem(gate ? null : decisionProblem(e));
    } finally {
      setBusy(false);
    }
  };

  /** Said at the press, from the findings the plan came with; the server still decides. */
  const askApprove = () => {
    if (offline) return setProblem(PLAN_REVIEW.needsConnection);
    // A second press asks the server, in case the findings kept with the plan are out of date.
    const gate = gateOn && !refusal ? planGate(detail.findings) : null;
    if (!gate || gate.open) return setDeciding('approve');
    setProblem(null);
    setRefusal({
      reason: 'plan_has_errors',
      transition: 'version_approval',
      version,
      rule_ids: [...new Set(gate.blockers.map((b) => b.rule_id))],
      blockers: gate.blockers.slice(0, 5),
      more: gate.more + Math.max(0, gate.blockers.length - 5),
    });
  };

  // "Ask for changes": the words go on the plan as a whole-plan comment, then the version is
  // recorded as `rejected` in the approvals record. If the decision fails, the comment stays and
  // the dialog stays open; sending again records only the decision.
  const askChanges = async (text: string): Promise<string | null> => {
    if (!projectId) return null;
    if (!changesPosted.current) {
      try {
        upsert(await planReviewApi.createThread(planId, { kind: 'plan' }, text));
        changesPosted.current = true;
      } catch (e) {
        return commentProblem(e, PLAN_REVIEW.sendFailed);
      }
    }
    try {
      await planReviewApi.decide(projectId, planId, version, false);
    } catch (e) {
      const p = decisionProblem(e);
      if (p === PLAN_REVIEW.decideStale || p === PLAN_REVIEW.decideConflict) {
        setDeciding(null);
        setProblem(p);
        return null;
      }
      return p;
    }
    setDecided(true);
    setDeciding(null);
    setNotice(PLAN_REVIEW.changesNotice);
    approvals.reload();
    return null;
  };

  const showDecision = decidable && approvals.data !== null && !decided;
  const stale = problem === PLAN_REVIEW.decideStale;

  return (
    <PushedScreen
      title={PLAN_REVIEW.title(version)}
      footer={
        // The instruction sits where it is always seen: the button that asks for it is below the plan.
        placing ? (
          <View style={styles.block} testID="review-placing">
            <Banner tone="info" title={PLAN_REVIEW.placeHint} />
            <Button
              label={PLAN_REVIEW.placeCancel}
              variant="tertiary"
              onPress={() => setPlacing(false)}
            />
          </View>
        ) : showDecision ? (
          <View style={styles.footer}>
            <View style={styles.footerItem}>
              <Button
                label={PLAN_REVIEW.askChanges}
                variant="secondary"
                size="md"
                onPress={() => setDeciding('changes')}
                testID="review-ask-changes"
              />
            </View>
            <View style={styles.footerItem}>
              <Button
                label={PLAN_REVIEW.approve(version)}
                size="md"
                onPress={askApprove}
                testID="review-approve"
              />
            </View>
          </View>
        ) : undefined
      }
    >
      <Text variant="caption" tone="tertiary">
        {PLAN_REVIEW.planLine(detail.title)}
      </Text>
      <Text variant="title1" accessibilityRole="header">
        {PLAN_REVIEW.heading(version)}
      </Text>
      <PlanLabel detail={detail} />
      <Text variant="body" testID="review-findings">
        {planFindingsLine(planFindingCounts(detail.findings))}
      </Text>
      {summary ? (
        summary.note ? (
          <View style={styles.quote} testID="review-note">
            <Text variant="bodyLg">{summary.note}</Text>
            <Text variant="caption" tone="secondary">
              {PLAN_REVIEW.noteBy(summary.author.label, shortDate(summary.created_at))}
            </Text>
          </View>
        ) : (
          <Text variant="caption" tone="secondary" testID="review-note">
            {PLAN_REVIEW.savedBy(summary.author.label, shortDate(summary.created_at))}
          </Text>
        )
      ) : null}
      {notice ? <Banner tone="success" title={notice} /> : null}
      {refusal ? <GateNotice refusal={refusal} planId={planId} /> : null}
      {problem ? (
        <View style={styles.block}>
          <Banner tone={stale ? 'warning' : 'danger'} title={problem} />
          {stale ? (
            <Button label={PLAN_REVIEW.reload} variant="secondary" onPress={reloadPlan} />
          ) : null}
        </View>
      ) : null}

      {levels.length > 1 ? (
        <View style={styles.levels}>
          {levels.map((l) => (
            <FilterChip
              key={l.id}
              single
              label={l.name}
              selected={l.id === levelId}
              onPress={() => setLevelId(l.id)}
            />
          ))}
        </View>
      ) : null}
      <PlanView2D
        plan={scene}
        levelId={levelId}
        rows={rows.filter((r) => r.level_id === levelId)}
        selectedRoomId={selectedRoom}
        onSelectRoom={setSelectedRoom}
        pins={{
          pins: pins.map(({ n, thread: t }) => ({
            id: t.id,
            label: String(n),
            at: { x: t.x_mm!, y: t.y_mm! },
            resolved: t.resolved,
            accessibilityLabel: PLAN_REVIEW.pinA11y(n, t.resolved),
          })),
          selectedId: openThread,
          onSelect: setOpenThread,
          onPlace: placing ? place : undefined,
        }}
      />

      {base !== null ? (
        <View style={styles.block} testID="review-changes">
          <Text variant="title3" accessibilityRole="header">
            {PLAN_REVIEW.changedSince(base)}
          </Text>
          {compare.error ? (
            <Text variant="body" tone="secondary">
              {PLAN_REVIEW.compareFailed}
            </Text>
          ) : compare.data ? (
            (() => {
              const lines = changeLines(compare.data, units);
              return lines.length === 0 ? (
                <Text variant="body" tone="secondary">
                  {PLAN_REVIEW.nothingChanged}
                </Text>
              ) : (
                lines.map((l) => (
                  <Text key={l} variant="body">
                    {`• ${l}`}
                  </Text>
                ))
              );
            })()
          ) : (
            <Skeleton preset="lines" />
          )}
        </View>
      ) : null}

      {decisions.length > 0 ? (
        <View style={styles.block} testID="review-decisions">
          <Text variant="title3" accessibilityRole="header">
            {PLAN_REVIEW.decisionsTitle}
          </Text>
          {decisions.map((d) => (
            <Text key={d.id} variant="body" tone="secondary">
              {PLAN_REVIEW.decided(
                d.decision === 'approved',
                d.approver_name,
                shortDate(d.decided_at),
              )}
            </Text>
          ))}
        </View>
      ) : null}

      <View style={styles.block}>
        <Text variant="title3" accessibilityRole="header">
          {PLAN_REVIEW.commentsTitle}
        </Text>
        {!canComment || commentsGone ? (
          <Text variant="body" tone="secondary" testID="review-comments-closed">
            {PLAN_REVIEW.commentsClosed}
          </Text>
        ) : threads.error ? (
          <View style={styles.block}>
            <Banner tone="neutral" title={PLAN_REVIEW.commentsFailed} />
            <Button label={PLAN_REVIEW.tryAgain} variant="secondary" onPress={threads.reload} />
          </View>
        ) : !threads.data ? (
          <View testID="review-comments-loading">
            <Skeleton preset="avatar" />
          </View>
        ) : (
          <>
            <View style={styles.actions}>
              <Button
                label={PLAN_REVIEW.spot}
                icon="location"
                variant="secondary"
                fullWidth={false}
                onPress={() => setPlacing(true)}
                disabled={placing}
                testID="review-comment-spot"
              />
              <Button
                label={PLAN_REVIEW.whole}
                variant="tertiary"
                fullWidth={false}
                onPress={() => setCompose({ anchor: { kind: 'plan' } })}
                testID="review-comment-whole"
              />
            </View>
            {numbered.length === 0 ? (
              <Text variant="body" tone="secondary">
                {PLAN_REVIEW.commentsNone}
              </Text>
            ) : (
              numbered.map(({ n, thread: t }) => {
                const first = t.comments[0];
                const who = first ? authorName(first) : PLAN_REVIEW.someone;
                const text = first ? commentText(first) : '';
                return (
                  <Pressable
                    key={t.id}
                    onPress={() => setOpenThread(t.id)}
                    style={styles.row}
                    accessibilityRole="button"
                    accessibilityLabel={PLAN_REVIEW.rowA11y(n, who, text, t.resolved)}
                    testID={`review-thread-${t.id}`}
                  >
                    <View style={[styles.number, t.resolved ? styles.numberResolved : null]}>
                      <Text
                        variant="label"
                        style={t.resolved ? styles.numberTextResolved : styles.numberText}
                      >
                        {String(n)}
                      </Text>
                    </View>
                    <View style={styles.rowText}>
                      <Text variant="body" numberOfLines={2}>
                        <Text variant="label">{`${who}: `}</Text>
                        {text}
                      </Text>
                      {t.anchor.kind === 'plan' ? (
                        <Text variant="caption" tone="tertiary">
                          {PLAN_REVIEW.wholePlan}
                        </Text>
                      ) : null}
                    </View>
                    <StatusPill
                      tone={t.resolved ? 'success' : 'warning'}
                      icon={t.resolved ? 'status-success' : 'comment'}
                      label={t.resolved ? PLAN_REVIEW.statusResolved : PLAN_REVIEW.statusOpen}
                    />
                  </Pressable>
                );
              })
            )}
          </>
        )}
      </View>

      <ComposeDialog
        visible={compose !== null}
        title={
          compose?.anchor.kind === 'point' ? PLAN_REVIEW.composeSpot : PLAN_REVIEW.composeWhole
        }
        label={PLAN_REVIEW.commentLabel}
        confirmLabel={PLAN_REVIEW.send}
        submittingLabel={PLAN_REVIEW.sending}
        onSend={postComment}
        onCancel={() => setCompose(null)}
      />
      <ComposeDialog
        visible={deciding === 'changes'}
        title={PLAN_REVIEW.changesTitle}
        body={PLAN_REVIEW.changesBody}
        label={PLAN_REVIEW.changesLabel}
        confirmLabel={PLAN_REVIEW.changesSend}
        submittingLabel={PLAN_REVIEW.changesSending}
        onSend={askChanges}
        onCancel={() => setDeciding(null)}
      />
      <Dialog
        visible={deciding === 'approve'}
        title={PLAN_REVIEW.approveTitle(version)}
        body={designApprovalWording(detail.title, version)}
        confirmLabel={PLAN_REVIEW.approveConfirm}
        submittingLabel={PLAN_REVIEW.approving}
        submitting={busy}
        onConfirm={() => void approve()}
        onCancel={() => setDeciding(null)}
      />
      {open ? (
        <ThreadSheet
          planId={planId}
          n={open.n}
          thread={open.thread}
          currentVersion={version}
          onChange={upsert}
          onClose={() => setOpenThread(null)}
        />
      ) : null}
    </PushedScreen>
  );
}

const styles = StyleSheet.create({
  block: { gap: space[8] },
  levels: { flexDirection: 'row', flexWrap: 'wrap', gap: space[8] },
  quote: {
    gap: space[4],
    paddingLeft: space[12],
    borderLeftWidth: size.indicator,
    borderLeftColor: color.actionPrimary,
  },
  actions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space[8] },
  footer: { flexDirection: 'row', gap: space[8] },
  footerItem: { flexGrow: 1, flexShrink: 1, flexBasis: 'auto' },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[12],
    minHeight: size.target,
    paddingVertical: space[8],
    borderTopWidth: size.hairline,
    borderTopColor: color.borderSubtle,
  },
  rowText: { flex: 1, gap: space[4] },
  number: {
    width: size.target,
    height: size.target,
    borderRadius: radius.round,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: color.actionPrimary,
  },
  numberResolved: { backgroundColor: color.surfaceInverse },
  numberText: { color: color.textOnAction },
  numberTextResolved: { color: color.textOnInverse },
});
