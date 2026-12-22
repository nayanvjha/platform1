import { type PipelineStage, REPLY_DUE_AFTER_HOURS } from '@tatva/contracts';

/** HZ-10 pure rules: which stage the facts say, when a hand move stands, and when a reply is due. */

export interface LeadFacts {
  status: 'new' | 'active' | 'declined' | 'closed';
  firstReplyAt: Date | null;
  /** When an estimate of a job from this conversation was last sent. */
  estimateSentAt: Date | null;
  /** A job from this conversation is accepted (active, handover or closed). */
  jobAccepted: boolean;
  declinedAt: Date | null;
  /** When the last job was cancelled, if every job from this conversation is cancelled. */
  jobCancelledAt: Date | null;
}

export interface HandMove {
  stage: PipelineStage;
  at: Date;
}

/**
 * The stage the facts say (FR-2). Won beats everything; a decline or a cancelled job is lost; then
 * a sent estimate; then a first reply; else new. `site_visit` and `negotiating` are only ever set by
 * hand: no fact in the system says them.
 */
export function derivedStage(f: LeadFacts): PipelineStage {
  return derived(f).stage;
}

function derived(f: LeadFacts): { stage: PipelineStage; at: Date | null } {
  if (f.jobAccepted) return { stage: 'won', at: null };
  if (f.status === 'declined') return { stage: 'lost', at: f.declinedAt };
  if (f.jobCancelledAt) return { stage: 'lost', at: f.jobCancelledAt };
  if (f.estimateSentAt) return { stage: 'quote_sent', at: f.estimateSentAt };
  if (f.firstReplyAt) return { stage: 'contacted', at: f.firstReplyAt };
  return { stage: 'new', at: null };
}

/**
 * The stage to show. A hand move stands until something newer happens: a decline, a cancellation or
 * a sent estimate moves it on; a first reply moves it only if it is still New. An accepted job is a
 * fact nobody can move away from.
 */
export function leadStage(
  f: LeadFacts,
  hand: HandMove | null,
): { stage: PipelineStage; manual: boolean } {
  const fact = derived(f);
  if (!hand || fact.stage === 'won') return { stage: fact.stage, manual: false };
  const newer = fact.at !== null && fact.at.getTime() > hand.at.getTime();
  if (newer && (fact.stage !== 'contacted' || hand.stage === 'new'))
    return { stage: fact.stage, manual: false };
  return { stage: hand.stage, manual: true };
}

/** "Reply due": the client has been waiting longer than the due time. */
export function replyDue(waitingSince: Date | null, now: Date): boolean {
  if (!waitingSince) return false;
  return now.getTime() - waitingSince.getTime() > REPLY_DUE_AFTER_HOURS * 3_600_000;
}

/** Oldest waiting first; then those not waiting, by last activity, oldest first. */
export function compareLeads(
  a: { waitingSince: Date | null; lastAt: Date },
  b: { waitingSince: Date | null; lastAt: Date },
): number {
  if (a.waitingSince && b.waitingSince) return a.waitingSince.getTime() - b.waitingSince.getTime();
  if (a.waitingSince || b.waitingSince) return a.waitingSince ? -1 : 1;
  return a.lastAt.getTime() - b.lastAt.getTime();
}

/** Reply rate as a whole percent, or null below the minimum number of requests. */
export function ratePercent(answered: number, sample: number, min: number): number | null {
  if (sample < min) return null;
  return Math.round((answered / sample) * 100);
}
