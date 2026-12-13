import {
  Approval,
  ApprovalList,
  HomeProjectPeople,
  PlanComparison,
  PlanThread,
  PlanThreadList,
  PlanVersionList,
  type CreatePlanThread,
  type PlanCommentAnchor,
} from '@tatva/contracts';
import { DESIGN_APPROVAL_WORDING_VERSION } from '@tatva/core';
import { areaText, type SimpleUnits } from '@tatva/design';
import { api } from './api';

/**
 * Design parity P2.18 (076, 077): review a plan version on the phone, with pin comments. Nothing
 * here is new on the server; every call is an existing route and contract:
 * - comments are the plan's comment threads (BF-140 running DS-060, `plan_threads`): a `point`
 *   anchor is a pin at plan millimetres on one level, a `plan` anchor is a comment on the whole plan;
 *   `GET/POST /plans/:id/threads`, `POST .../threads/:threadId/comments|resolve|reopen`. Only the
 *   people on the plan (owner, editor, commenter) read or write them; anyone else gets 404.
 * - the version's author, note and date come from `GET /plans/:id/versions`;
 * - whether the caller may decide comes from `GET /home-projects/:projectId/people` (the project's
 *   owner or professional, as `ApprovalsService.create` checks);
 * - "What changed" is `GET /plans/:id/compare?a=&b=` (DS-011), from the last approved version;
 * - the decision is the unified approvals record (Scenario 2 W0.04):
 *   `POST /home-projects/:projectId/approvals` with `subject_kind: 'plan_version'` and the generic
 *   design wording (`design-approve-v1`). "Ask for changes" is the record's `rejected` decision.
 */
const enc = encodeURIComponent;
const threads = (planId: string) => `/plans/${enc(planId)}/threads`;

export const planReviewApi = {
  threads: (planId: string) => api.request(threads(planId), { schema: PlanThreadList }),
  createThread: (planId: string, anchor: PlanCommentAnchor, body: string) =>
    api.request(threads(planId), {
      method: 'POST',
      body: { anchor, body, mentions: [] } satisfies CreatePlanThread,
      schema: PlanThread,
    }),
  reply: (planId: string, threadId: string, body: string) =>
    api.request(`${threads(planId)}/${enc(threadId)}/comments`, {
      method: 'POST',
      body: { body, mentions: [] },
      schema: PlanThread,
    }),
  resolve: (planId: string, threadId: string, resolved: boolean) =>
    api.request(`${threads(planId)}/${enc(threadId)}/${resolved ? 'resolve' : 'reopen'}`, {
      method: 'POST',
      schema: PlanThread,
    }),
  /** The newest versions, newest first (the version under review is the current one). */
  versions: (planId: string) =>
    api.request(`/plans/${enc(planId)}/versions?limit=5`, { schema: PlanVersionList }),
  /** Who is on the project, with the caller marked: only its owner or professional may decide. */
  people: (projectId: string) =>
    api.request(`/home-projects/${enc(projectId)}/people`, { schema: HomeProjectPeople }),
  compare: (planId: string, a: number, b: number) =>
    api.request(`/plans/${enc(planId)}/compare?a=${a}&b=${b}`, { schema: PlanComparison }),
  approvals: (projectId: string) =>
    api.request(`/home-projects/${enc(projectId)}/approvals`, { schema: ApprovalList }),
  decide: (projectId: string, planId: string, version: number, approve: boolean) =>
    api.request(`/home-projects/${enc(projectId)}/approvals`, {
      method: 'POST',
      body: {
        subject_kind: 'plan_version',
        subject_id: planId,
        version,
        scope: 'design',
        decision: approve ? 'approved' : 'rejected',
        wording_version: DESIGN_APPROVAL_WORDING_VERSION,
      },
      schema: Approval,
    }),
};

/** A thread with the number its pin and its row carry. */
export interface NumberedThread {
  n: number;
  thread: PlanThread;
}

const startedAt = (t: PlanThread) => t.comments[0]?.created_at ?? t.last_activity_at;

/**
 * Numbers that stay put: threads in the order they were started (1 is the oldest), so a pin keeps
 * its number when another thread gets a reply. The list shows open threads first.
 */
export function numberThreads(items: readonly PlanThread[]): NumberedThread[] {
  const byStart = [...items].sort(
    (a, b) => startedAt(a).localeCompare(startedAt(b)) || a.id.localeCompare(b.id),
  );
  const numbered = byStart.map((thread, i) => ({ n: i + 1, thread }));
  return [
    ...numbered.filter((x) => !x.thread.resolved),
    ...numbered.filter((x) => x.thread.resolved),
  ];
}

/** Threads with a place on this level of the plan: pins. Whole-plan comments have none. */
export function pinsOnLevel(items: readonly NumberedThread[], levelId: string): NumberedThread[] {
  return items.filter(
    ({ thread: t }) =>
      t.anchor.kind !== 'plan' &&
      t.x_mm !== null &&
      t.y_mm !== null &&
      (t.anchor.level_id === undefined || t.anchor.level_id === levelId),
  );
}

/**
 * The newest version of this plan still approved before `current`, or null. Only each approver
 * role's newest row on a version counts, so an approval later withdrawn or reversed does not.
 */
export function lastApprovedBefore(
  rows: readonly Approval[],
  planId: string,
  current: number,
): number | null {
  const newest = new Map<string, Approval>();
  const sorted = [...rows].sort((a, b) => b.decided_at.localeCompare(a.decided_at));
  for (const r of sorted) {
    if (r.subject_kind !== 'plan_version' || r.subject_id !== planId) continue;
    const key = `${r.subject_version}:${r.approver_role}`;
    if (!newest.has(key)) newest.set(key, r);
  }
  let best: number | null = null;
  for (const r of newest.values()) {
    if (r.decision !== 'approved' || r.subject_version >= current) continue;
    if (best === null || r.subject_version > best) best = r.subject_version;
  }
  return best;
}

/** The caller is the project's owner or professional, the people who may decide on a version. */
export function mayDecide(p: HomeProjectPeople): boolean {
  return p.people.some((x) => x.is_me && (x.role === 'owner' || x.role === 'professional'));
}

/** The decisions already made on this version, newest first (one per approver role). */
export function decisionsOn(
  rows: readonly Approval[],
  planId: string,
  version: number,
): Approval[] {
  const seen = new Set<string>();
  const out: Approval[] = [];
  const sorted = [...rows].sort((a, b) => b.decided_at.localeCompare(a.decided_at));
  for (const r of sorted) {
    if (r.subject_kind !== 'plan_version' || r.subject_id !== planId) continue;
    if (r.subject_version !== version) continue;
    if (seen.has(r.approver_role)) continue;
    seen.add(r.approver_role);
    if (r.decision === 'approved' || r.decision === 'rejected') out.push(r);
  }
  return out;
}

/** "What changed" in plain lines, from the engine's comparison (rooms matched by id). */
export function changeLines(c: PlanComparison, units: SimpleUnits): string[] {
  const out: string[] = [];
  for (const r of c.rooms.added) out.push(`${r.name} added`);
  for (const r of c.rooms.removed) out.push(`${r.name} removed`);
  for (const r of c.rooms.renamed) out.push(`${r.before} renamed to ${r.after}`);
  for (const r of c.rooms.resized)
    out.push(
      `${r.name} resized from ${areaText(r.area_before_mm2, units)} to ${areaText(r.area_after_mm2, units)}`,
    );
  for (const p of c.parts ?? []) out.push(`${p.label} changed`);
  return out;
}
