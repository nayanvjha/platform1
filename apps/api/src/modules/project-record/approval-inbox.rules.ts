import type { ApprovalInboxItem, ProjectSide } from '@tatva/contracts';
import { isOpen, type ProjectRow } from './project-record.views';

/**
 * Design parity P2.17 (screen 073): which list an open decision on a job belongs in, for the
 * viewer's side. Pure, so the rules are tested without a database.
 *
 * An estimate waits on the homeowner and a submitted milestone waits on the homeowner's confirm;
 * for the professional both are open requests. A job takes no decision when the accept or confirm
 * route would refuse it (`assertWritable`): frozen by a block between the pair, not open (the rule of
 * `needsOf`, so the inbox and `GET /projects` agree), or a member gone. A handover is the one decision
 * taken while the job is in handover.
 */
export type InboxList = 'waiting' | 'open';

export interface InboxCandidate {
  kind: ApprovalInboxItem['kind'];
  status: ProjectRow['status'];
  blocked: boolean;
  /** Either person has left (an erased homeowner, a deleted professional or account). */
  left: boolean;
}

const takesDecision = (c: InboxCandidate) =>
  c.kind === 'handover' ? c.status === 'handover' : isOpen(c.status);

export function inboxListOf(c: InboxCandidate, side: ProjectSide): InboxList | null {
  if (c.blocked || c.left || !takesDecision(c)) return null;
  return side === 'homeowner' ? 'waiting' : 'open';
}

/** Newest first; ties broken by job and then milestone id, so the order is stable. */
export function byNewest(a: ApprovalInboxItem, b: ApprovalInboxItem): number {
  if (a.at !== b.at) return a.at < b.at ? 1 : -1;
  const ka = `${a.job_id}:${a.milestone_id ?? ''}`;
  const kb = `${b.job_id}:${b.milestone_id ?? ''}`;
  return ka < kb ? -1 : ka > kb ? 1 : 0;
}
