import { DrawingIssue, DrawingIssueList } from '@tatva/contracts';
import { api } from './api';

/**
 * Design parity P4.1 (067): a plan's drawing issues (Scenario 2 W1.09) on the phone, read only.
 * `GET /plans/:id/issues` (any role that reads the plan) and `GET /plans/:id/issues/:issueId`,
 * whose answer carries short-lived links to the issued and the approved (stamped) files. Issuing
 * a set stays on the web (owner only, with its paper and schedule choices).
 */
const enc = encodeURIComponent;

export const planDrawingsApi = {
  list: (planId: string) =>
    api.request(`/plans/${enc(planId)}/issues`, { schema: DrawingIssueList }),
  get: (planId: string, issueId: string) =>
    api.request(`/plans/${enc(planId)}/issues/${enc(issueId)}`, { schema: DrawingIssue }),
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
