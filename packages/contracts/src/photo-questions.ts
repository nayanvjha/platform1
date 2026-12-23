import { type CommunityLimitsSetting, HomeStoryProfessional } from './community-follows';
import { PublicImage } from './refs';
import { z } from './zod';

const id = z.uuid();
const isoInstant = z.iso.datetime({ offset: false });

/**
 * PT-09: a private question on one published photo, behind `mvx_photo_questions` (404 while off).
 * Only the asker, the professional and staff can read it. The professional has 72 hours to answer
 * privately, answer and publish, or decline; then it expires. A published answer is readable by
 * others only while `mvx_photo_answers_public` is on (legal gate, counsel CQ-05 and CQ-07).
 */
export const PhotoQuestionStatus = z.enum(['waiting', 'answered', 'declined', 'expired']);
export type PhotoQuestionStatus = z.infer<typeof PhotoQuestionStatus>;

/** Why the professional declined. Neutral words, never free text. */
export const QuestionDeclineReason = z.enum([
  'not_my_work',
  'cannot_share',
  'too_specific',
  'no_time',
]);
export type QuestionDeclineReason = z.infer<typeof QuestionDeclineReason>;
export const QUESTION_DECLINE_LABELS: Record<QuestionDeclineReason, string> = {
  not_my_work: 'This part was not their work',
  cannot_share: 'This is a detail they cannot share',
  too_specific: 'This needs a proper conversation',
  no_time: 'They cannot answer right now',
};

/** FR-7: the neutral words for a question that ran out of time, whatever the reason behind it. */
export const QUESTION_EXPIRED_TEXT =
  'This question was not answered in time. You can request a consultation instead.';

/** Outer bounds only; the working lengths come from `community.limits`. */
export const PhotoQuestionCreate = z
  .object({ question: z.string().trim().min(1).max(1000) })
  .strict();
export type PhotoQuestionCreate = z.infer<typeof PhotoQuestionCreate>;

export const PhotoQuestionAnswer = z
  .object({
    answer: z.string().trim().min(1).max(2000),
    /** Asks for the question and answer to show under the photo, without the asker's name. */
    publish: z.boolean().default(false),
  })
  .strict();
export type PhotoQuestionAnswer = z.infer<typeof PhotoQuestionAnswer>;

export const PhotoQuestionDecline = z.object({ reason: QuestionDeclineReason }).strict();
export type PhotoQuestionDecline = z.infer<typeof PhotoQuestionDecline>;

/** The photo a question is about; `image` is null once the photo is no longer public. */
export const QuestionPhoto = z
  .object({
    image_id: id,
    project_id: id,
    project_title: z.string(),
    image: PublicImage.nullable(),
  })
  .strict();
export type QuestionPhoto = z.infer<typeof QuestionPhoto>;

/** One of the caller's own questions. */
export const MyPhotoQuestion = z
  .object({
    id,
    status: PhotoQuestionStatus,
    question: z.string(),
    /** Hidden after reports, while the team reviews it: nobody else can read it. */
    question_held: z.boolean(),
    photo: QuestionPhoto,
    professional: HomeStoryProfessional,
    /** Null until answered, and while the answer is held. */
    answer: z.string().nullable(),
    answer_held: z.boolean(),
    /** Others can read the question and the answer under the photo, without the asker's name. */
    answer_public: z.boolean(),
    decline_reason: QuestionDeclineReason.nullable(),
    asked_at: isoInstant,
    expires_at: isoInstant,
    answered_at: isoInstant.nullable(),
    /** Declined or expired, and the professional still takes requests. */
    offer_consultation: z.boolean(),
  })
  .strict();
export type MyPhotoQuestion = z.infer<typeof MyPhotoQuestion>;

/** A question as its professional reads it: the asker's first name only, never an id or contact. */
export const ProPhotoQuestion = z
  .object({
    id,
    status: PhotoQuestionStatus,
    /** Null while the question is held. */
    question: z.string().nullable(),
    question_held: z.boolean(),
    photo: QuestionPhoto,
    asker_first_name: z.string().nullable(),
    answer: z.string().nullable(),
    answer_held: z.boolean(),
    /** What the professional chose when answering. */
    publish_wished: z.boolean(),
    answer_public: z.boolean(),
    decline_reason: QuestionDeclineReason.nullable(),
    asked_at: isoInstant,
    expires_at: isoInstant,
    answered_at: isoInstant.nullable(),
  })
  .strict();
export type ProPhotoQuestion = z.infer<typeof ProPhotoQuestion>;

export const PhotoQuestionsQuery = z
  .object({
    cursor: z.string().max(600).optional(),
    limit: z.coerce.number().int().min(1).max(50).optional(),
    status: PhotoQuestionStatus.optional(),
  })
  .strict();
export type PhotoQuestionsQuery = z.infer<typeof PhotoQuestionsQuery>;

export const MyPhotoQuestionPage = z
  .object({ data: z.array(MyPhotoQuestion), next_cursor: z.string().nullable() })
  .strict();
export type MyPhotoQuestionPage = z.infer<typeof MyPhotoQuestionPage>;

export const ProPhotoQuestionPage = z
  .object({ data: z.array(ProPhotoQuestion), next_cursor: z.string().nullable() })
  .strict();
export type ProPhotoQuestionPage = z.infer<typeof ProPhotoQuestionPage>;

/** One published question and answer under a photo. The asker is never named. */
export const PublicPhotoAnswer = z
  .object({
    id,
    question: z.string(),
    answer: z.string(),
    professional: HomeStoryProfessional,
    answered_at: isoInstant,
  })
  .strict();
export type PublicPhotoAnswer = z.infer<typeof PublicPhotoAnswer>;

/** The newest 50 published answers of a photo. */
export const PUBLIC_PHOTO_ANSWERS_MAX = 50;
export const PublicPhotoAnswers = z.object({ data: z.array(PublicPhotoAnswer) }).strict();
export type PublicPhotoAnswers = z.infer<typeof PublicPhotoAnswers>;

/** A professional's answer figures over the rule's window (`professional_question_stats`). */
export interface QuestionStats {
  /** Questions that are settled: answered, declined or expired. */
  sample: number;
  answered: number;
}

/**
 * FR-8: the Ask control shows for a professional with fewer than `rate_min_questions` settled
 * questions, or who answered at least `rate_min_percent` of them.
 */
export function askOpen(
  stats: QuestionStats | null,
  limits: Pick<CommunityLimitsSetting, 'rate_min_questions' | 'rate_min_percent'>,
): boolean {
  if (!stats || stats.sample < limits.rate_min_questions) return true;
  return stats.answered * 100 >= limits.rate_min_percent * stats.sample;
}
