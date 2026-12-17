import {
  PartProposalResult,
  PendingPartProposal,
  PendingPartProposalList,
  type PlanDetail,
} from '@tatva/contracts';
import { IdempotencyKeys } from '@tatva/core';
import {
  comparePlanPieces,
  partAssistError,
  safePartQuestion,
  showPartProposal,
  type PartAssistError,
  type PieceSize,
  type ShownPartProposal,
  type SimpleUnits,
} from '@tatva/design';
import { useCallback, useEffect, useRef, useState } from 'react';
import { z } from 'zod';
import { ApiError, api, NetworkError } from './api';
import { NoContent } from './auth';
import { featureState, useFeatures, useFeaturesLoaded, type Features } from './features';
import { readCache, writeCache } from './offline-cache';
import { phonePlanEditOn, plansApi, PlanTooNewError, rememberPlan } from './plans';
import { planUnits } from './plan-view-model';

/**
 * AHS-P08.4 (D-AHS-13, C20): Tatva AI part proposals on the phone. The phone reads and decides a
 * proposal on the same server routes and the same shared rule as the web 3D editor's panel
 * (`/plans/{id}/parts/proposals`, `showPartProposal` in `@tatva/design`): the change lines are
 * code, run on a copy of the plan; nothing is written until the person presses "Accept change",
 * and that press posts the stored proposal's approve (one new version saved by the server's own
 * `saveIn`, recorded on the run, never in `approvals`). Accepting is the person's own edit to the
 * plan, never a professional's sign-off.
 */

const enc = encodeURIComponent;
const SCREEN = 'AHS-P08-4';

export const partProposalsApi = {
  /** The caller's own proposals on one plan that still wait for them (newest first, one per piece). */
  pending: (planId: string) =>
    api.request(`/plans/${enc(planId)}/parts/proposals?status=pending`, {
      schema: PendingPartProposalList,
      screenId: SCREEN,
    }),
  get: (planId: string, proposalId: string) =>
    api.request(`/plans/${enc(planId)}/parts/proposals/${enc(proposalId)}`, {
      schema: PartProposalResult,
      screenId: SCREEN,
    }),
  /** One piece and the person's words; 201 with a proposal, a question or a placement route. */
  propose: (planId: string, body: { base_version: number; object_id: string; message: string }) =>
    api.request(`/plans/${enc(planId)}/parts/proposals`, {
      method: 'POST',
      body,
      schema: PartProposalResult,
      idempotencyKey: proposeKeys.keyFor(`${planId}:${body.object_id}:${body.message}`),
      screenId: SCREEN,
    }),
  /**
   * Accept: one key per proposal, so a retry after a lost answer replays and never applies twice.
   * The key is the proposal's own id: the server takes only a UUID, and refuses anything else.
   */
  approve: (planId: string, proposalId: string, baseVersion: number) =>
    api.request(`/plans/${enc(planId)}/parts/proposals/${enc(proposalId)}/approve`, {
      method: 'POST',
      body: { base_version: baseVersion },
      schema: Accepted,
      idempotencyKey: proposalId,
      screenId: SCREEN,
    }),
  reject: (planId: string, proposalId: string) =>
    api.request(`/plans/${enc(planId)}/parts/proposals/${enc(proposalId)}/reject`, {
      method: 'POST',
      body: { reason: null },
      schema: NoContent,
      screenId: SCREEN,
    }),
};

const proposeKeys = new IdempotencyKeys();

/**
 * The accept answer, read loosely: only the new version matters on the phone. The change is saved
 * by the time this answer exists, so a newer server that adds a field must never turn a saved
 * change into "That did not work" (the web re-reads the full `ApplyPartCommandsResult`).
 */
const Accepted = z.object({ version: z.number().int().min(1) }).passthrough();

// ---------------------------------------------------------------------------------------------
// The switches. Every one fails closed: only a plain `on` counts, and nothing shows before the
// features answer.

/** The list and the review: Tatva AI part proposals are on (which `requires` `part_model`). */
export function partProposalsOn(f: Features): boolean {
  return featureState(f, 'part_model_ai') === 'on' && featureState(f, 'part_model') === 'on';
}

/** Whether this phone may read proposals, and whether it may also decide them (plan writes). */
export function usePartProposalAccess(): { read: boolean; decide: boolean } {
  const features = useFeatures();
  const loaded = useFeaturesLoaded();
  const read = loaded && partProposalsOn(features);
  return { read, decide: read && phonePlanEditOn(features) };
}

// ---------------------------------------------------------------------------------------------
// "Waiting for you": the proposals that wait, across the person's most recent plans.

/** The most plans asked about: the same five the web dashboard shows. */
export const WAITING_PLANS = 5;
const CACHE_KEY = 'part-proposals-waiting';

export type WaitingProposal = PendingPartProposal & {
  plan_id: string;
  plan_title: string;
};

export type WaitingState =
  | { kind: 'off' }
  | { kind: 'loading' }
  | { kind: 'ready'; items: WaitingProposal[]; savedAt: string | null };

/** Newest first, then by plan and piece so two phones order a tie the same way. */
export function orderWaiting(items: readonly WaitingProposal[]): WaitingProposal[] {
  return [...items].sort(
    (a, b) =>
      b.created_at.localeCompare(a.created_at) ||
      a.plan_id.localeCompare(b.plan_id) ||
      a.object_id.localeCompare(b.object_id),
  );
}

async function loadWaiting(): Promise<WaitingProposal[]> {
  const plans = (await plansApi.list()).items
    .slice()
    .sort((a, b) => b.updated_at.localeCompare(a.updated_at))
    .slice(0, WAITING_PLANS);
  const found = await Promise.all(
    plans.map((p) =>
      partProposalsApi.pending(p.id).then(
        (r) => r.items.map((i): WaitingProposal => ({ ...i, plan_id: p.id, plan_title: p.title })),
        // One plan that cannot be read (shared away, switch off for it) never hides the others.
        (e: unknown) => {
          if (e instanceof NetworkError) throw e;
          return [] as WaitingProposal[];
        },
      ),
    ),
  );
  return orderWaiting(found.flat());
}

/** The list as kept on the phone for offline: the server's rows with their plan. */
const StoredSchema = z.object({
  items: z.array(PendingPartProposal.extend({ plan_id: z.string(), plan_title: z.string() })),
});

/**
 * The waiting list. Nothing while the switches are off (the section is simply not drawn). Offline
 * it shows the last list saved on this phone, marked with when it was saved.
 */
export function useWaitingProposals(): WaitingState {
  const { read } = usePartProposalAccess();
  const [state, setState] = useState<WaitingState>({ kind: 'loading' });
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);
  useEffect(() => {
    if (!read) return;
    void (async () => {
      try {
        const items = await loadWaiting();
        if (!live.current) return;
        writeCache(CACHE_KEY, { items });
        setState({ kind: 'ready', items, savedAt: null });
      } catch (e) {
        if (!(e instanceof NetworkError)) {
          if (live.current) setState({ kind: 'off' });
          return;
        }
        const saved = await readCache(CACHE_KEY, StoredSchema);
        if (!live.current) return;
        setState(
          saved
            ? { kind: 'ready', items: orderWaiting(saved.value.items), savedAt: saved.savedAt }
            : { kind: 'off' },
        );
      }
    })();
  }, [read]);
  return read ? state : { kind: 'off' };
}

// ---------------------------------------------------------------------------------------------
// The review of one proposal.

export type ReviewLoad =
  | { kind: 'loading' }
  /** The plan or the proposal could not be read (offline, or an answer this build cannot read). */
  | { kind: 'failed'; error: PartAssistError | 'too_new' }
  /** Not a proposal any more: the proposal is not there, or it is a question or a route. */
  | { kind: 'gone' }
  /** The proposal is past its time, or was made on an older version, or no longer fits. */
  | { kind: 'stale'; error: Extract<PartAssistError, 'expired' | 'conflict' | 'no_longer_fits'> }
  | {
      kind: 'ready';
      plan: Pick<PlanDetail, 'id' | 'title' | 'current_version'>;
      pieceLabel: string;
      shown: ShownPartProposal;
      /** The piece's size now and with the change (whole mm), from the two plans; null if gone. */
      sizes: { before: PieceSize | null; after: PieceSize | null };
      /** Other pieces that would move or change (by code, `comparePlanPieces`); empty is "nothing". */
      others: string[];
      units: SimpleUnits;
      /** Only the plan's owner and its editors may decide; anyone else reads. */
      viewOnly: boolean;
    };

/**
 * One proposal on the plan as it is now: the plan and the stored answer are read, and the change
 * lines are computed by code on a copy (`showPartProposal`). A question or a placement route is
 * not a proposal here (those come from the picker, on the web).
 */
export async function readReview(
  planId: string,
  proposalId: string,
  now = Date.now(),
): Promise<ReviewLoad> {
  let plan: PlanDetail;
  let result: PartProposalResult;
  try {
    [plan, result] = await Promise.all([
      plansApi.get(planId),
      partProposalsApi.get(planId, proposalId),
    ]);
  } catch (e) {
    if (e instanceof PlanTooNewError) return { kind: 'failed', error: 'too_new' };
    if (e instanceof NetworkError) return { kind: 'failed', error: 'offline' };
    if (e instanceof ApiError) {
      if (e.status === 404 || e.status === 503) return { kind: 'gone' };
      return { kind: 'failed', error: partAssistError(e.status, e.code) };
    }
    return { kind: 'failed', error: 'failed' };
  }
  rememberPlan(plan);
  if (result.kind !== 'proposal') return { kind: 'gone' };
  const p = result.proposal;
  if (Date.parse(p.expires_at) <= now) return { kind: 'stale', error: 'expired' };
  if (p.base_version !== plan.current_version) return { kind: 'stale', error: 'conflict' };
  const shown = showPartProposal(plan.scene, result, planUnits(plan.scene));
  if (!shown) return { kind: 'stale', error: 'no_longer_fits' };
  const piece = plan.scene.furniture.find((f) => f.id === p.object_id);
  const changes = comparePlanPieces(plan.scene, shown.preview);
  const mine = changes.find((c) => c.object_id === p.object_id);
  return {
    kind: 'ready',
    plan: { id: plan.id, title: plan.title, current_version: plan.current_version },
    pieceLabel: piece?.item.label ?? 'This piece',
    shown,
    sizes: { before: mine?.size_before ?? null, after: mine?.size_after ?? null },
    others: changes.filter((c) => c.object_id !== p.object_id).map((c) => c.label),
    units: planUnits(plan.scene),
    viewOnly: plan.my_role === 'viewer' || plan.my_role === 'commenter',
  };
}

/** What a press of a button did. `idle` until one is pressed. */
export type ReviewAct =
  | { kind: 'idle' }
  | { kind: 'busy'; what: 'accept' | 'reject' | 'ask' }
  | { kind: 'accepted'; version: number }
  | { kind: 'rejected' }
  | { kind: 'error'; error: PartAssistError }
  /** Asked for a different change and Tatva AI answered with a question or a placement route. */
  | { kind: 'question'; text: string }
  | { kind: 'route' };

/** A time as the person reads it, in India time: "14 Dec, 4:30 pm". */
export function whenText(iso: string): string {
  return new Date(iso).toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export const QUESTION_FALLBACK =
  'Tatva AI needs a little more detail. Which size should change, and to what?';

/** An error thrown by a call, as one of the closed set the screen has words for. */
export function actError(e: unknown): PartAssistError {
  if (e instanceof NetworkError) return 'offline';
  if (e instanceof ApiError) return partAssistError(e.status, e.code);
  return 'failed';
}

export function usePartProposalReview(planId: string, firstProposalId: string) {
  const [proposalId, setProposalId] = useState(firstProposalId);
  const [load, setLoad] = useState<ReviewLoad>({ kind: 'loading' });
  const [act, setAct] = useState<ReviewAct>({ kind: 'idle' });
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);

  const fetchReview = useCallback(() => {
    void readReview(planId, proposalId).then((r) => {
      if (live.current) setLoad(r);
    });
  }, [planId, proposalId]);

  // The first read (the state starts as loading) and the read of a new proposal id.
  useEffect(() => {
    fetchReview();
  }, [fetchReview]);

  const reload = useCallback(() => {
    setLoad({ kind: 'loading' });
    fetchReview();
  }, [fetchReview]);

  const accept = useCallback(async () => {
    if (load.kind !== 'ready' || load.viewOnly || act.kind === 'busy') return;
    setAct({ kind: 'busy', what: 'accept' });
    try {
      const r = await partProposalsApi.approve(
        planId,
        proposalId,
        load.shown.result.proposal.base_version,
      );
      if (live.current) setAct({ kind: 'accepted', version: r.version });
    } catch (e) {
      if (live.current) setAct({ kind: 'error', error: actError(e) });
    }
  }, [load, act, planId, proposalId]);

  const reject = useCallback(async () => {
    if (load.kind !== 'ready' || load.viewOnly || act.kind === 'busy') return;
    setAct({ kind: 'busy', what: 'reject' });
    try {
      await partProposalsApi.reject(planId, proposalId);
      if (live.current) setAct({ kind: 'rejected' });
    } catch (e) {
      if (live.current) setAct({ kind: 'error', error: actError(e) });
    }
  }, [load, act, planId, proposalId]);

  /** "Ask for a different change": the same piece, new words, on the version shown now. */
  const askDifferent = useCallback(
    async (message: string) => {
      const words = message.trim().slice(0, 600);
      if (load.kind !== 'ready' || load.viewOnly || act.kind === 'busy' || !words) return;
      setAct({ kind: 'busy', what: 'ask' });
      try {
        const r = await partProposalsApi.propose(planId, {
          base_version: load.plan.current_version,
          object_id: load.shown.result.proposal.object_id,
          message: words,
        });
        if (!live.current) return;
        if (r.kind === 'proposal') {
          setAct({ kind: 'idle' });
          setLoad({ kind: 'loading' });
          setProposalId(r.proposal.proposal_id);
        } else if (r.kind === 'route') setAct({ kind: 'route' });
        else if (r.reason === 'unavailable') setAct({ kind: 'error', error: 'unavailable' });
        else if (r.reason === 'checks_failed') setAct({ kind: 'error', error: 'checks_failed' });
        else setAct({ kind: 'question', text: safePartQuestion(r.question, QUESTION_FALLBACK) });
      } catch (e) {
        if (live.current) setAct({ kind: 'error', error: actError(e) });
      }
    },
    [load, act, planId],
  );

  /** "Review again" and "Try again": read the plan and the proposal once more. */
  const again = useCallback(() => {
    setAct({ kind: 'idle' });
    reload();
  }, [reload]);

  const clear = useCallback(() => setAct({ kind: 'idle' }), []);

  return { proposalId, load, act, accept, reject, askDifferent, again, clear };
}
