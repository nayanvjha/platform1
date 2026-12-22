import { REPLY_DUE_AFTER_HOURS } from '@tatva/contracts';

/**
 * HZ-10 pure rules: when a reply is due, the order of the list and the reply rate. The stage rule is
 * in `@tatva/db` (`lead-stage.ts`), which the worker shares.
 */
export { derivedStage, leadStage, type HandMove, type LeadFacts } from '@tatva/db';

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
