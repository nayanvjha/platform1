'use client';

import {
  EXECUTION_APPROVAL_BUTTON,
  ExecutionApprovalState,
  type ExecutionApprovalState as ApprovalState,
  planFindingCounts,
  planFindingsLine,
  planGateRefusalOf,
  PLAN_NOT_CHECKED,
  type PlanGateRefusal,
  PlanReviewDetail,
  PlanVersionDetailWithLocks,
  type PlanScene,
} from '@tatva/contracts';
import { REVIEW_COPY, reviewDate } from '@tatva/design';
import { useCallback, useEffect, useId, useState } from 'react';
import { useOnline } from '@/components/ui/useOnline';
import { memberFetch } from '@/lib/member-api';
import { PlanLabel } from '../PlanLabel';
import styles from '../studio.module.css';
import { ownerGateHrefs, reviewerGateHrefs } from './gate-links';
import { GateRefusal } from './GateRefusal';

/**
 * BF-141 item 8 (DS-055 item 11, SD-11 option B): approval for execution is a separate full screen,
 * never a one-tap action from Simple mode. It shows the version, both people and the fixed wording
 * (a draft for counsel, marked `[COUNSEL]`), needs a deliberate tick, and has one button, "I
 * approve this version for execution". Each person acts from their own session; the server records
 * both. While `features.plan_execution_approval` is off it says so and offers nothing to press.
 */
export type ApprovalParty =
  { kind: 'owner'; planId: string } | { kind: 'reviewer'; reviewId: string };

/** PS-05 (section 6): an approval is never kept for later; it needs the server's own check. */
const NEEDS_CONNECTION = 'Needs a connection';

const base = (p: ApprovalParty) =>
  p.kind === 'owner'
    ? `/plans/${p.planId}/execution-approval`
    : `/plan-reviews/${p.reviewId}/execution-approval`;

export function ApprovalScreen({ party }: { party: ApprovalParty }) {
  const id = useId();
  const [state, setState] = useState<ApprovalState | null>(null);
  const online = useOnline();
  const [failed, setFailed] = useState<false | 'offline' | 'other'>(false);
  const [tick, setTick] = useState(false);
  const [said, setSaid] = useState('');
  const [refusal, setRefusal] = useState<PlanGateRefusal | null>(null);
  const load = useCallback(() => {
    void memberFetch(base(party), ExecutionApprovalState, {}).then((r) => {
      if (r.ok) {
        setState(r.data);
        setFailed(false);
      } else setFailed(r.status === 0 ? 'offline' : 'other');
    });
  }, [party]);
  useEffect(load, [load]);
  // PS-05 (FR-8): the label of the very version being approved, from its own stored scene.
  const [plan, setPlan] = useState<{
    scene: PlanScene;
    status: string;
    findings: string;
  } | null>(null);
  const [planFailed, setPlanFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const version = state?.version;
  useEffect(() => {
    if (!version) return;
    let live = true;
    const read =
      party.kind === 'owner'
        ? memberFetch(
            `/plans/${party.planId}/versions/${version}`,
            PlanVersionDetailWithLocks,
          ).then((r) =>
            r.ok
              ? {
                  scene: r.data.scene,
                  status: r.data.status,
                  findings: planFindingsLine(planFindingCounts(r.data.findings)),
                }
              : null,
          )
        : memberFetch(`/plan-reviews/${party.reviewId}`, PlanReviewDetail).then((r) =>
            r.ok && r.data.review.version === version
              ? {
                  scene: r.data.scene,
                  status: r.data.report.status,
                  findings: planFindingsLine(r.data.report.summary),
                }
              : null,
          );
    void read.then((found) => {
      if (!live) return;
      setPlan(found);
      setPlanFailed(!found);
    });
    return () => {
      live = false;
    };
  }, [party, version, attempt]);

  if (failed)
    return (
      <p role="alert" className={styles.notice}>
        {failed === 'offline' ? `${NEEDS_CONNECTION}.` : 'This approval could not be opened.'}{' '}
        <button type="button" className={styles.linkBtn} onClick={load}>
          Try again
        </button>
      </p>
    );
  if (!state) return <p role="status">Opening the approval</p>;
  const mine = party.kind === 'owner' ? state.owner : state.reviewer;
  const act = async (what: 'approve' | 'withdraw') => {
    if (!online) {
      setSaid(`${NEEDS_CONNECTION}.`);
      return;
    }
    const res = await memberFetch(`${base(party)}/${what}`, ExecutionApprovalState, {
      method: 'POST',
      body:
        what === 'approve' ? { version: state.version, confirm: true } : { version: state.version },
    });
    setRefusal(res.ok ? null : planGateRefusalOf(res.details));
    if (res.ok) {
      setState(res.data);
      setSaid(
        what === 'withdraw'
          ? 'You withdrew your approval. Nothing is approved for this version until you both approve.'
          : res.data.completed_at
            ? 'Both of you approved this version.'
            : 'Your approval is recorded. The other person still needs to approve.',
      );
    } else if (res.status === 0) setSaid(`${NEEDS_CONNECTION}. Try again when you are online.`);
    else setSaid(planGateRefusalOf(res.details) ? '' : 'This could not be sent. Try again.');
  };
  const line = (who: string, p: ApprovalState['owner'] | null) =>
    p
      ? `${who}: ${p.approved_at ? `approved on ${reviewDate(p.approved_at)}` : 'waiting'}`
      : `${who}: not known yet`;

  return (
    <article
      className={styles.approvalScreen}
      data-testid="approval-screen"
      aria-labelledby={`${id}-h`}
    >
      <h1 id={`${id}-h`} className={styles.h3}>
        Approve version {state.version} for execution
      </h1>
      <p className={styles.muted}>{REVIEW_COPY.whatItIs}</p>
      {plan ? (
        <>
          <PlanLabel
            scene={plan.scene}
            status={plan.status}
            version={state.version}
            {...(party.kind === 'owner' ? { planId: party.planId } : {})}
          />
          <p data-testid="findings-summary">{plan.findings}</p>
        </>
      ) : (
        <p className={styles.caption}>
          Plan version {state.version}. {PLAN_NOT_CHECKED}
        </p>
      )}
      <ul>
        <li>{line('Homeowner', state.owner)}</li>
        <li>
          {line(state.reviewer ? `Reviewer, ${state.reviewer.name}` : 'Reviewer', state.reviewer)}
        </li>
      </ul>
      <blockquote className={styles.approvalWording} data-testid="approval-wording">
        {state.wording}
      </blockquote>
      {!state.enabled ? (
        <p role="status">{REVIEW_COPY.approvalOff}</p>
      ) : !state.ready ? (
        <p role="status">Approval opens once every wall of this version is measured on site.</p>
      ) : state.completed_at ? (
        <p role="status">
          Both of you approved this version. It is locked; a new version needs a new approval.
        </p>
      ) : mine?.approved_at ? (
        <button type="button" className={styles.btn} onClick={() => void act('withdraw')}>
          Withdraw my approval
        </button>
      ) : !plan ? (
        // PS-05: nothing is approved without its label on screen.
        planFailed ? (
          <p role="alert" className={styles.notice}>
            This version could not be read, so it cannot be approved yet.{' '}
            <button
              type="button"
              className={styles.linkBtn}
              onClick={() => setAttempt((n) => n + 1)}
            >
              Try again
            </button>
          </p>
        ) : (
          <p role="status">Reading the version</p>
        )
      ) : (
        <>
          <label className={styles.shareChoice}>
            <input type="checkbox" checked={tick} onChange={(e) => setTick(e.target.checked)} /> I
            have read the wording above and I approve this exact version.
          </label>
          <button
            type="button"
            className={`${styles.btn} ${styles.btnPrimary}`}
            disabled={!tick}
            onClick={() => void act('approve')}
            data-testid="approval-approve"
          >
            {EXECUTION_APPROVAL_BUTTON}
          </button>
        </>
      )}
      {online ? null : (
        <p role="status" data-testid="approval-offline">
          {NEEDS_CONNECTION}.
        </p>
      )}
      {refusal ? (
        <GateRefusal
          refusal={refusal}
          hrefs={
            party.kind === 'owner'
              ? ownerGateHrefs(party.planId)
              : reviewerGateHrefs(party.reviewId)
          }
        />
      ) : null}
      <p role="status">{said}</p>
    </article>
  );
}
