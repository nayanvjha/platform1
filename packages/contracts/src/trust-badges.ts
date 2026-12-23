import { z } from './zod';

/**
 * HZ-11: badges only the system grants, each from recorded facts, with its basis. Behind
 * `mvx_trust_badges` (404 while off). The rules live here so the API, the daily job and the tests
 * cannot disagree. Thresholds are proposals (estimates, not measured on Tatva data) until the
 * founder confirms them.
 */
export const TRUST_BADGE_CODES = [
  'verified',
  'coa_checked',
  'well_reviewed',
  'responds_quickly',
  'jobs_on_tatva',
  'complete_profile',
] as const;
/** In priority order: a card shows the first `CARD_BADGE_LIMIT` held. */
export const TrustBadgeCode = z.enum(TRUST_BADGE_CODES);
export type TrustBadgeCode = z.infer<typeof TrustBadgeCode>;
export const CARD_BADGE_LIMIT = 3;

export const BADGE_RULES = {
  medianReplyMaxS: 4 * 3600,
  replyMinSample: 10,
  replyWindowDays: 90,
  reviewMinAverage: 4.5,
  reviewMinCount: 10,
  reviewWindowDays: 365,
  completeForDays: 30,
  holdDays: 30,
} as const;

export interface BadgeFacts {
  verified: boolean;
  coaChecked: boolean;
  /** Replies in the window, and their median first reply. */
  replySample: number;
  medianFirstReplyS: number | null;
  /** Accepted jobs that were not cancelled. */
  jobs: number;
  /** Published reviews of the last 12 months. */
  reviewCount: number;
  reviewAverage: number | null;
  /** Whole days the job has seen the profile complete without a break; null when it is not. */
  completeDays: number | null;
}

export interface BadgeResult {
  code: TrustBadgeCode;
  held: boolean;
  label: string;
  meaning: string;
  /** The numbers behind it. Aggregates only: never review text, a client or a job. */
  basis: { label: string; value: string }[];
  /** What it takes, and where the professional stands. */
  how: string;
}

const hours = (s: number) => `${Math.max(1, Math.round(s / 3600))} h`;

export function evaluateBadge(code: TrustBadgeCode, f: BadgeFacts): BadgeResult {
  const r = BADGE_RULES;
  switch (code) {
    case 'verified':
      return {
        code,
        held: f.verified,
        label: 'Verified by Tatva',
        meaning: 'Tatva staff checked this profile and verified it.',
        basis: [{ label: 'Verification', value: f.verified ? 'Verified' : 'Not verified' }],
        how: 'Complete verification.',
      };
    case 'coa_checked':
      return {
        code,
        held: f.coaChecked,
        label: 'COA registration checked',
        meaning: 'Tatva staff checked the Council of Architecture registration.',
        basis: [{ label: 'COA registration', value: f.coaChecked ? 'Checked' : 'Not checked' }],
        how: 'Submit your COA registration for checking.',
      };
    case 'well_reviewed': {
      const average = f.reviewAverage === null ? 'none' : f.reviewAverage.toFixed(1);
      return {
        code,
        held:
          f.reviewCount >= r.reviewMinCount &&
          f.reviewAverage !== null &&
          f.reviewAverage >= r.reviewMinAverage,
        label: `Rated ${r.reviewMinAverage} or more`,
        meaning: 'The average of reviews from real jobs in the last 12 months.',
        basis: [
          { label: 'Reviews, last 12 months', value: String(f.reviewCount) },
          { label: 'Average rating', value: average },
        ],
        how: `${f.reviewCount} of ${r.reviewMinCount} reviews, average ${average} (needs ${r.reviewMinAverage}).`,
      };
    }
    case 'responds_quickly': {
      const median = f.medianFirstReplyS === null ? 'none' : hours(f.medianFirstReplyS);
      return {
        code,
        held:
          f.replySample >= r.replyMinSample &&
          f.medianFirstReplyS !== null &&
          f.medianFirstReplyS <= r.medianReplyMaxS,
        label: `Replies within ${r.medianReplyMaxS / 3600} hours`,
        meaning: 'The median time to the first reply.',
        basis: [
          { label: `Replies, last ${r.replyWindowDays} days`, value: String(f.replySample) },
          { label: 'Median first reply', value: median },
        ],
        how: `${f.replySample} of ${r.replyMinSample} replies, median ${median} (needs ${r.medianReplyMaxS / 3600} h or less).`,
      };
    }
    case 'jobs_on_tatva':
      return {
        code,
        held: f.jobs >= 1,
        label: `Jobs on Tatva: ${f.jobs}`,
        meaning: 'Jobs a client accepted on Tatva and that were not cancelled.',
        basis: [{ label: 'Accepted jobs', value: String(f.jobs) }],
        how: 'Get a first job accepted on Tatva.',
      };
    case 'complete_profile': {
      const days = f.completeDays ?? 0;
      return {
        code,
        held: f.completeDays !== null && days >= r.completeForDays,
        label: 'Complete profile',
        meaning: `The profile has met the minimum for ${r.completeForDays} days.`,
        basis: [{ label: 'Days complete', value: String(days) }],
        how:
          f.completeDays === null
            ? 'Finish your profile, then keep it complete.'
            : `${days} of ${r.completeForDays} days complete.`,
      };
    }
  }
}

export const evaluateBadges = (f: BadgeFacts): BadgeResult[] =>
  TRUST_BADGE_CODES.map((c) => evaluateBadge(c, f));

const basis = z.array(z.object({ label: z.string(), value: z.string() }).strict()).min(1);

export const TrustBadge = z
  .object({
    code: TrustBadgeCode,
    label: z.string(),
    meaning: z.string(),
    basis,
    granted_at: z.iso.datetime({ offset: false }),
  })
  .strict();
export type TrustBadge = z.infer<typeof TrustBadge>;

/** `GET /professionals/{slug}/badges`: its own route, so installed apps' profiles do not change. */
export const PublicBadges = z.object({ badges: z.array(TrustBadge) }).strict();
export type PublicBadges = z.infer<typeof PublicBadges>;

export const CardBadgesQuery = z.object({ ids: z.string().max(2_000) }).strict();
export type CardBadgesQuery = z.infer<typeof CardBadgesQuery>;

export const CardBadges = z
  .object({
    items: z.array(
      z
        .object({ professional_id: z.uuid(), badges: z.array(TrustBadge).max(CARD_BADGE_LIMIT) })
        .strict(),
    ),
  })
  .strict();
export type CardBadges = z.infer<typeof CardBadges>;

/** `GET /professionals/me/badges`: what is held, how to earn the rest, and what staff took away. */
export const MyBadges = z
  .object({
    held: z.array(TrustBadge),
    to_earn: z.array(
      z.object({ code: TrustBadgeCode, label: z.string(), how: z.string() }).strict(),
    ),
    removed: z.array(
      z
        .object({
          code: TrustBadgeCode,
          label: z.string(),
          reason: z.string(),
          held_until: z.iso.datetime({ offset: false }),
        })
        .strict(),
    ),
  })
  .strict();
export type MyBadges = z.infer<typeof MyBadges>;

export const RevokeBadgeResult = z
  .object({ code: TrustBadgeCode, held_until: z.iso.datetime({ offset: false }) })
  .strict();
export type RevokeBadgeResult = z.infer<typeof RevokeBadgeResult>;

/** `GET /admin/professionals/{id}/badges`: every grant, past and present. */
export const StaffBadges = z
  .object({
    items: z.array(
      z
        .object({
          code: TrustBadgeCode,
          label: z.string(),
          granted_at: z.iso.datetime({ offset: false }),
          revoked_at: z.iso.datetime({ offset: false }).nullable(),
          revoke_reason: z.string().nullable(),
          held_until: z.iso.datetime({ offset: false }).nullable(),
        })
        .strict(),
    ),
  })
  .strict();
export type StaffBadges = z.infer<typeof StaffBadges>;
