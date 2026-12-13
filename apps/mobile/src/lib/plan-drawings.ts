import {
  type CreateDrawingIssue,
  DrawingIssue,
  DrawingIssueList,
  type DrawingIssuePurpose,
} from '@tatva/contracts';
import { api } from './api';

/**
 * Design parity P4.1 and P2.13 (067): a plan's drawing issues (Scenario 2 W1.09) on the phone.
 * `GET /plans/:id/issues` (any role that reads the plan) and `GET /plans/:id/issues/:issueId`,
 * whose answer carries short-lived links to the issued and the approved (stamped) files.
 * P2.13 adds issuing from the phone, the web's own two writes (`DrawingIssues.tsx` in the web
 * app): `POST /plans/:id/issues` (the owner only; the server checks it) issues the last saved
 * version as the next revision, and `POST /plans/:id/issues/:issueId/retry` draws a failed one
 * again. The schedules are the web's: all four on.
 */
const enc = encodeURIComponent;

export type IssuePaper = CreateDrawingIssue['paper'];

/** The web's choice of schedules on every issue it makes: doors, windows, furniture, materials. */
export const ISSUE_SCHEDULES: CreateDrawingIssue['schedules'] = {
  doors: true,
  windows: true,
  furniture: true,
  materials: true,
};

/** The body of a new issue: purpose and paper, the web's schedules, and a note when one is typed. */
export function issueBody(
  purpose: DrawingIssuePurpose,
  paper: IssuePaper,
  note: string,
): CreateDrawingIssue {
  const n = note.trim();
  return { purpose, paper, schedules: ISSUE_SCHEDULES, ...(n ? { note: n } : {}) };
}

export const planDrawingsApi = {
  list: (planId: string) =>
    api.request(`/plans/${enc(planId)}/issues`, { schema: DrawingIssueList }),
  get: (planId: string, issueId: string) =>
    api.request(`/plans/${enc(planId)}/issues/${enc(issueId)}`, { schema: DrawingIssue }),
  /** 201 with the new issue, queued for its drawing. */
  issue: (planId: string, body: CreateDrawingIssue) =>
    api.request(`/plans/${enc(planId)}/issues`, {
      method: 'POST',
      body,
      schema: DrawingIssue,
    }),
  /** A failed issue only; the server refuses any other. */
  retry: (planId: string, issueId: string) =>
    api.request(`/plans/${enc(planId)}/issues/${enc(issueId)}/retry`, {
      method: 'POST',
      schema: DrawingIssue,
    }),
};

/** Newest first (the server's order is by sequence; this does not depend on it). */
export function newestFirst(items: readonly DrawingIssue[]): DrawingIssue[] {
  return [...items].sort(
    (a, b) => b.created_at.localeCompare(a.created_at) || b.revision.localeCompare(a.revision),
  );
}

/** The plan has moved on since the newest issue: its sheets no longer show the current plan. */
export function issuesOutOfDate(items: readonly DrawingIssue[], currentVersion: number): boolean {
  const newest = newestFirst(items)[0];
  return newest !== undefined && newest.version < currentVersion;
}

/** Some issue is still being drawn, so the list is read again shortly. */
export const issuesDrawing = (items: readonly DrawingIssue[]): boolean =>
  items.some((i) => i.render_status === 'queued' || i.render_status === 'preparing');
