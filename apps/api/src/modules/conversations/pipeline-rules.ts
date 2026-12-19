import { type PipelineStage, REPLY_DUE_AFTER_HOURS } from '@tatva/contracts';

/** HZ-10 pure rules: which stage the facts say, and when a reply is due. */

export interface LeadFacts {
  status: 'new' | 'active' | 'declined' | 'closed';
  firstReplyAt: Date | null;
  /** An estimate of a job from this conversation has been sent. */
  estimateSent: boolean;
  /** A job from this conversation is accepted (active, handover or closed). */
  jobAccepted: boolean;
  /** Every job from this conversation is cancelled (and there is at least one). */
  jobCancelled: boolean;
}

/**
 * The stage the facts say (FR-2). Won beats everything; a decline or a cancelled job is lost; then
 * a sent estimate; then a first reply; else new. `site_visit` and `negotiating` are only ever set by
 * hand: no fact in the system says them.
 */
export function derivedStage(f: LeadFacts): PipelineStage {
  if (f.jobAccepted) return 'won';
  if (f.status === 'declined' || f.jobCancelled) return 'lost';
  if (f.estimateSent) return 'quote_sent';
  if (f.firstReplyAt) return 'contacted';
  return 'new';
}

/** "Reply due": nobody from the professional's side has replied and the lead is past the due time. */
export function replyDue(
  f: Pick<LeadFacts, 'status' | 'firstReplyAt'>,
  createdAt: Date,
  now: Date,
): boolean {
  if (f.firstReplyAt || f.status === 'declined' || f.status === 'closed') return false;
  return now.getTime() - createdAt.getTime() > REPLY_DUE_AFTER_HOURS * 3_600_000;
}

/** Oldest waiting first: leads with no reply by age, then the rest by last activity, oldest first. */
export function compareLeads(
  a: { replied: boolean; waitingSince: Date },
  b: { replied: boolean; waitingSince: Date },
): number {
  if (a.replied !== b.replied) return a.replied ? 1 : -1;
  return a.waitingSince.getTime() - b.waitingSince.getTime();
}

/** Reply rate as a whole percent, or null below the minimum number of requests. */
export function ratePercent(answered: number, received: number, min: number): number | null {
  if (received < min) return null;
  return Math.round((answered / received) * 100);
}
