import { z } from './zod';

/**
 * HZ-05 (TATVA-MVP-EXPERIENCE): reviews tied to a real job. Only the homeowner of a job (`projects`)
 * that is handed over or closed may write one, one per job; the professional may reply once and
 * dispute; staff publish, hold or remove. Behind `features.mvx_reviews`; every route here answers 404
 * while it is off. New routes and shapes only: no existing response is widened.
 *
 * Every number shown is computed from stored reviews. A rating is shown only from
 * `REVIEW_RATING_MIN_COUNT` reviews (a proposed threshold, an estimate for the founder to confirm);
 * below it the app says "New on Tatva" with the count.
 */

const id = z.uuid();
const isoInstant = z.iso.datetime({ offset: false });

/** Below this many published reviews no average is shown (estimate, founder to confirm). */
export const REVIEW_RATING_MIN_COUNT = 3;
export const REVIEW_BODY_MIN = 20;
export const REVIEW_BODY_MAX = 1000;
export const REVIEW_TITLE_MAX = 80;
export const REVIEW_REPLY_MAX = 500;
/** A reviewer may edit for this many days after writing. */
export const REVIEW_EDIT_DAYS = 30;
/** A review link lasts this many days and opens once. */
export const REVIEW_LINK_DAYS = 30;

export const ReviewAnswers = z
  .object({
    on_time: z.boolean().optional(),
    on_budget: z.boolean().optional(),
    clean_site: z.boolean().optional(),
  })
  .strict();
export type ReviewAnswers = z.infer<typeof ReviewAnswers>;

export const REVIEW_ANSWER_LABELS = {
  on_time: 'On time',
  on_budget: 'Kept to budget',
  clean_site: 'Clean site',
} as const satisfies Record<keyof ReviewAnswers, string>;

/** "3 of 5, Good": the words a screen reader and the star row use. */
export const RATING_WORDS = {
  1: 'Poor',
  2: 'Fair',
  3: 'Good',
  4: 'Very good',
  5: 'Excellent',
} as const;

const rating = z.number().int().min(1).max(5);
const body = z.string().trim().min(REVIEW_BODY_MIN).max(REVIEW_BODY_MAX);
const title = z.string().trim().min(1).max(REVIEW_TITLE_MAX);

/** POST /projects/{id}/review (the job's homeowner). `request_token` marks the link used. */
export const WriteReview = z
  .object({
    rating,
    title: title.optional(),
    body,
    answers: ReviewAnswers.optional(),
    request_token: z.string().min(20).max(200).optional(),
  })
  .strict();
export type WriteReview = z.infer<typeof WriteReview>;

/** PATCH /reviews/{id} (the author, within `REVIEW_EDIT_DAYS`). */
export const EditReview = z
  .object({ rating, title: title.nullable(), body, answers: ReviewAnswers })
  .partial()
  .strict()
  .refine((p) => Object.keys(p).length > 0, 'nothing to change');
export type EditReview = z.infer<typeof EditReview>;

export const ReplyReview = z
  .object({ body: z.string().trim().min(1).max(REVIEW_REPLY_MAX) })
  .strict();
export type ReplyReview = z.infer<typeof ReplyReview>;

export const ReviewDisputeReason = z.enum([
  'not_their_job',
  'abusive',
  'private_data',
  'factually_wrong',
]);
export type ReviewDisputeReason = z.infer<typeof ReviewDisputeReason>;

export const DisputeReview = z
  .object({ reason_code: ReviewDisputeReason, note: z.string().trim().min(1).max(1000).optional() })
  .strict();
export type DisputeReview = z.infer<typeof DisputeReview>;

export const ReviewStatus = z.enum(['published', 'held', 'removed']);
export type ReviewStatus = z.infer<typeof ReviewStatus>;

/** One review as everyone sees it. The author is "A homeowner" or an initial; never a phone or address. */
export const PublicReview = z
  .object({
    id,
    rating,
    title: z.string().max(REVIEW_TITLE_MAX).nullable(),
    body: z.string().max(REVIEW_BODY_MAX),
    answers: ReviewAnswers,
    /** "R." for an active homeowner, "A homeowner" once their account is closed. */
    author_label: z.string().max(40),
    /** The job's locality name when known (never an address). */
    city: z.string().max(80).nullable(),
    verified_job: z.literal(true),
    created_at: isoInstant,
    edited_at: isoInstant.nullable(),
    reply: z
      .object({ body: z.string().max(REVIEW_REPLY_MAX), replied_at: isoInstant })
      .strict()
      .nullable(),
  })
  .strict();
export type PublicReview = z.infer<typeof PublicReview>;

export const ReviewSummary = z
  .object({
    review_count: z.number().int().min(0),
    /** Null below `REVIEW_RATING_MIN_COUNT` reviews ("New on Tatva"). */
    rating_avg: z.number().min(1).max(5).nullable(),
    distribution: z
      .object({
        '1': z.number().int(),
        '2': z.number().int(),
        '3': z.number().int(),
        '4': z.number().int(),
        '5': z.number().int(),
      })
      .strict(),
    answer_counts: z
      .object({
        on_time: z.number().int(),
        on_budget: z.number().int(),
        clean_site: z.number().int(),
      })
      .strict(),
  })
  .strict();
export type ReviewSummary = z.infer<typeof ReviewSummary>;

export const REVIEWS_PAGE_SIZE = 10;

/** GET /professionals/{slug}/reviews?cursor= (public). */
export const ProfessionalReviewPage = z
  .object({
    summary: ReviewSummary,
    data: z.array(PublicReview).max(50),
    next_cursor: z.string().max(200).nullable(),
  })
  .strict();
export type ProfessionalReviewPage = z.infer<typeof ProfessionalReviewPage>;

/** The review of one job, as its homeowner or professional reads it (any status). */
export const JobReview = PublicReview.extend({
  status: ReviewStatus,
  /** The author may still edit (within `REVIEW_EDIT_DAYS`). */
  can_edit: z.boolean(),
  /** The professional may still reply (no reply yet). */
  can_reply: z.boolean(),
  /** The professional may dispute (no open dispute). */
  can_dispute: z.boolean(),
  dispute: z
    .object({ reason_code: ReviewDisputeReason, status: z.enum(['open', 'decided']) })
    .strict()
    .nullable(),
}).strict();
export type JobReview = z.infer<typeof JobReview>;

/** GET /projects/{id}/review: where the job stands for a review. */
export const JobReviewState = z
  .object({
    /** The caller's side of the job. */
    role: z.enum(['homeowner', 'professional']),
    /** The job is handed over or closed. */
    eligible: z.boolean(),
    review: JobReview.nullable(),
  })
  .strict();
export type JobReviewState = z.infer<typeof JobReviewState>;

/** POST /projects/{id}/review-request (the professional): a one-time link, shown once. */
export const ReviewRequestCreated = z
  .object({ token: z.string().min(20).max(200), expires_at: isoInstant })
  .strict();
export type ReviewRequestCreated = z.infer<typeof ReviewRequestCreated>;

/** GET /review-requests/{token} (the job's homeowner, signed in). */
export const ReviewRequestView = z
  .object({
    project_id: id,
    project_title: z.string().max(80),
    professional_name: z.string().max(120),
    already_reviewed: z.boolean(),
  })
  .strict();
export type ReviewRequestView = z.infer<typeof ReviewRequestView>;

/** Staff: POST /admin/reviews/{id}/decision. */
export const ReviewDecision = z
  .object({
    decision: z.enum(['publish', 'hold', 'remove']),
    reason_code: z.enum([
      'not_their_job',
      'abusive',
      'private_data',
      'factually_wrong',
      'spam',
      'staff_restored',
      'other',
    ]),
    note: z.string().trim().min(1).max(1000).optional(),
  })
  .strict();
export type ReviewDecision = z.infer<typeof ReviewDecision>;

/** Staff: one review to decide, with its history and dispute. */
export const AdminJobReview = z
  .object({
    id,
    professional_id: id,
    project_id: id,
    project_title: z.string().max(80),
    rating,
    title: z.string().nullable(),
    body: z.string(),
    status: ReviewStatus,
    status_reason: z.string().nullable(),
    created_at: isoInstant,
    edits: z.array(
      z
        .object({
          previous_rating: rating,
          previous_title: z.string().nullable(),
          previous_body: z.string(),
          edited_at: isoInstant,
        })
        .strict(),
    ),
    dispute: z
      .object({
        id,
        reason_code: ReviewDisputeReason,
        note: z.string().nullable(),
        status: z.enum(['open', 'decided']),
        created_at: isoInstant,
      })
      .strict()
      .nullable(),
    /**
     * The job behind the review, so staff can weigh a dispute (FR-5). No amounts, no notes. Sent only
     * to a client that lists `review_job`.
     */
    job: z
      .object({
        status: z.string().max(20),
        accepted_at: isoInstant.nullable(),
        closed_at: isoInstant.nullable(),
        milestones: z
          .array(
            z
              .object({
                title: z.string().max(80),
                status: z.string().max(20),
                due_date: z.iso.date(),
                confirmed_at: isoInstant.nullable(),
              })
              .strict(),
          )
          .max(50),
      })
      .strict()
      .optional(),
  })
  .strict();
export type AdminJobReview = z.infer<typeof AdminJobReview>;

export const AdminJobReviewList = z.object({ data: z.array(AdminJobReview).max(100) }).strict();
export type AdminJobReviewList = z.infer<typeof AdminJobReviewList>;
