import {
  JobReview,
  JobReviewState,
  ProfessionalReviewPage,
  ReviewRequestCreated,
  ReviewRequestView,
  type DisputeReview,
  type EditReview,
  type ReplyReview,
  type WriteReview,
} from '@tatva/contracts';
import { api, ApiError } from './api';
import { featureState, type Features } from './features';

/**
 * HZ-05: reviews tied to a real job. Behind `mvx_reviews` (a legal gate: the review wording and the
 * dispute policy wait for counsel); every route answers 404 while it is off.
 */
const enc = encodeURIComponent;
/** Existing screen ids (the ScreenId list is a contract): the job overview and the public profile. */
const SCREEN = { job: 'PR-01', profile: 'H-33' } as const;

export function reviewsOn(f: Features): boolean {
  return featureState(f, 'mvx_reviews') === 'on';
}

export const reviewsApi = {
  state: (projectId: string) =>
    api.request(`/projects/${enc(projectId)}/review`, {
      schema: JobReviewState,
      screenId: SCREEN.job,
    }),
  write: (projectId: string, body: WriteReview) =>
    api.request(`/projects/${enc(projectId)}/review`, {
      method: 'POST',
      body,
      schema: JobReview,
      screenId: SCREEN.job,
    }),
  edit: (reviewId: string, body: EditReview) =>
    api.request(`/reviews/${enc(reviewId)}`, {
      method: 'PATCH',
      body,
      schema: JobReview,
      screenId: SCREEN.job,
    }),
  reply: (reviewId: string, body: ReplyReview) =>
    api.request(`/reviews/${enc(reviewId)}/reply`, {
      method: 'POST',
      body,
      schema: JobReview,
      screenId: SCREEN.job,
    }),
  dispute: (reviewId: string, body: DisputeReview) =>
    api.request(`/reviews/${enc(reviewId)}/dispute`, {
      method: 'POST',
      body,
      schema: JobReview,
      screenId: SCREEN.job,
    }),
  request: (projectId: string) =>
    api.request(`/projects/${enc(projectId)}/review-request`, {
      method: 'POST',
      schema: ReviewRequestCreated,
      screenId: SCREEN.job,
    }),
  open: (token: string) =>
    api.request(`/review-requests/${enc(token)}`, {
      schema: ReviewRequestView,
      screenId: SCREEN.job,
    }),
  page: (slug: string, cursor?: string) =>
    api.request(`/professionals/${enc(slug)}/reviews${cursor ? `?cursor=${enc(cursor)}` : ''}`, {
      schema: ProfessionalReviewPage,
      screenId: SCREEN.profile,
    }),
};

export const REVIEW_COPY = {
  sectionTitle: 'Reviews',
  writeTitle: 'Review this job',
  writeIntro:
    'Only you, the homeowner of this job, can review it. Your name is shown as an initial.',
  notEligible: 'You can review after the job is handed over.',
  ratingLabel: 'Your rating',
  titleLabel: 'Title (optional)',
  bodyLabel: 'What was it like?',
  bodyHint: 'At least 20 characters.',
  send: 'Send review',
  sending: 'Sending',
  sent: 'Thank you. Your review is on their profile.',
  edit: 'Edit review',
  save: 'Save changes',
  yours: 'Your review',
  already: 'You already reviewed this job.',
  offline: 'You are offline. Your words are kept; send when connected.',
  fromClient: "Your client's review",
  askTitle: 'Ask for a review',
  askBody: 'Send your client a one-time link. Only the homeowner of this job can use it.',
  ask: 'Ask for a review',
  shareMessage: (pro: string, job: string, token: string, webUrl: string | null) =>
    `${pro} asked you to review the job "${job}" on Tatva. ${webUrl ? `Write it here: ${webUrl} . Or open` : 'Open'} the Tatva app, then Projects, open the job and tap "Review this job". Link for the app: tatva://review/${token}`,
  replyLabel: 'Your public reply',
  reply: 'Post reply',
  replied: 'Your reply',
  dispute: 'Report a problem with this review',
  disputeTitle: 'Why should Tatva check this review?',
  disputed: 'Tatva is checking this review.',
  held: 'Hidden while Tatva checks it.',
  removed: 'Removed by Tatva.',
  edited: (day: string) => `Edited ${day}`,
  verifiedJob: 'Verified job',
  report: 'Report this review',
  reportThanks: 'Thanks. Our team will review this review.',
  newOnTatva: 'New on Tatva',
  count: (n: number) => (n === 1 ? '1 review' : `${n} reviews`),
  ratingLine: (avg: number, n: number) =>
    `${avg.toFixed(1)} (${n === 1 ? '1 review' : `${n} reviews`})`,
  answersTitle: 'What homeowners ticked',
  empty: 'No reviews yet',
  loadFailed: "Reviews didn't load.",
  blockedText:
    'Reviews are public. Take out phone numbers, emails, links and addresses, then try again.',
  seeAll: (n: number) => `See all ${n} reviews`,
  linkNotYours: 'This link is for the homeowner of this job.',
  linkSpent: 'This link has been used or has expired. Ask for a new one.',
  starLabel: (n: number, word: string) => `${n} of 5, ${word}`,
} as const;

export const DISPUTE_LABELS = {
  not_their_job: 'Not my job',
  abusive: 'Abusive',
  private_data: 'Shows private details',
  factually_wrong: 'Factually wrong',
} as const;

export const REVIEW_REFUSED: Record<string, string> = {
  job_not_handed_over: REVIEW_COPY.notEligible,
  already_reviewed: REVIEW_COPY.already,
  link_expired: REVIEW_COPY.linkSpent,
  not_job_homeowner: REVIEW_COPY.linkNotYours,
  edit_window_closed: 'Reviews can be edited for 30 days.',
  already_replied: 'You have already replied.',
  already_disputed: REVIEW_COPY.disputed,
};

export function reviewRefusal(err: unknown): string | null {
  if (!(err instanceof ApiError)) return null;
  if (err.code === 'BLOCKED_TEXT') return REVIEW_COPY.blockedText;
  const rule = (err.details as { rule?: unknown } | undefined)?.rule;
  return typeof rule === 'string' ? (REVIEW_REFUSED[rule] ?? null) : null;
}

export function reviewDay(iso: string): string {
  return new Intl.DateTimeFormat('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'Asia/Kolkata',
  }).format(new Date(iso));
}
