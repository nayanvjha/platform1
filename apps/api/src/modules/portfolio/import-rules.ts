import type { PortfolioConsentStage } from '@tatva/contracts';

/**
 * HZ-04: the pure rules for a portfolio project imported from a job. The routes read the rows; these
 * functions decide. Kept apart so the decision is tested without a database.
 */

/** The latest consent request on a portfolio project that was not taken back (or none). */
export interface LatestConsent {
  status: 'pending' | 'granted' | 'declined' | 'revoked';
  /** The job the request was made for. */
  projectId: string | null;
  contentSha256: string;
  declinedAt?: Date | null;
}

/** HZ-04 section 6: a client who said no is not asked about that job again for this long. */
export const ASK_AGAIN_DAYS = 30;

export type ImportPublishBlock =
  | 'portfolio_consent_required'
  | 'portfolio_consent_pending'
  | 'portfolio_consent_declined'
  | 'portfolio_consent_revoked'
  | 'portfolio_consent_changed';

/**
 * May an imported project be published? Only while the homeowner of the very job it came from has
 * agreed to exactly what it shows now. A hand-made project (no source job) is not judged here: the
 * professional's rights statement and the existing consent rule decide, as before.
 */
export function importPublishBlock(
  sourceJobId: string | null,
  latest: LatestConsent | null,
  currentSha256: string,
): ImportPublishBlock | null {
  if (sourceJobId === null) return null;
  // No ask yet, or an ask about another job: neither speaks for this job's homeowner.
  if (!latest || latest.projectId !== sourceJobId) return 'portfolio_consent_required';
  if (latest.status === 'pending') return 'portfolio_consent_pending';
  if (latest.status === 'declined') return 'portfolio_consent_declined';
  if (latest.status === 'revoked') return 'portfolio_consent_revoked';
  if (latest.contentSha256 !== currentSha256) return 'portfolio_consent_changed';
  return null;
}

/** What the professional's screen says about the client's permission. */
export function consentStage(
  sourceJobId: string | null,
  latest: LatestConsent | null,
  currentSha256: string,
  now: Date = new Date(),
): PortfolioConsentStage {
  if (sourceJobId === null) return 'not_needed';
  if (!latest || latest.projectId !== sourceJobId) return 'not_asked';
  switch (latest.status) {
    case 'pending':
      return 'waiting';
    case 'declined':
      return latest.declinedAt &&
        now.getTime() - latest.declinedAt.getTime() >= ASK_AGAIN_DAYS * 86_400_000
        ? 'not_asked'
        : 'declined';
    case 'revoked':
      return 'withdrawn';
    case 'granted':
      return latest.contentSha256 === currentSha256 ? 'ready' : 'stale';
  }
}

/** A job the professional may import: theirs, handed over or closed. */
export const IMPORTABLE_JOB_STATES: ReadonlySet<string> = new Set(['handover', 'closed']);

/**
 * The photos offered from a job form an allowlist, never a blocklist: an upload to the job, ready,
 * not removed, and with no sign of being made by AI (Tatva AI or another tool). A file whose
 * provenance was never read is offered: the job photo route only takes camera uploads, and the
 * homeowner sees and agrees to every photo before anything is shown.
 */
export interface OfferedPhotoFacts {
  purpose: string;
  scanStatus: string;
  moderationStatus: string;
  deleted: boolean;
  hasOriginal: boolean;
  declaredAi: boolean;
}

export function photoOffered(f: OfferedPhotoFacts): boolean {
  return (
    f.purpose === 'project_evidence' &&
    f.scanStatus === 'clean' &&
    f.moderationStatus !== 'removed' &&
    f.moderationStatus !== 'flagged' &&
    !f.deleted &&
    f.hasOriginal &&
    !f.declaredAi
  );
}
