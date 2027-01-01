import { ScreenId } from './events';
import { PublicImage } from './refs';
import { z } from './zod';

/**
 * P10 Safety: blocks and reports (08 §2.13; SRS §21, SAFETY-001 to 013; P10-PLAN §5). A block is
 * silent and works both ways; no payload ever says who blocked whom or who reported. Report notes
 * never go to logs, analytics or notifications and are redacted in audit (SAFETY-012).
 */

const isoInstant = z.iso.datetime({ offset: false });
const id = z.uuid();

// ---------------------------------------------------------------------------------------------
// Settings (07 §8.5, seed 001)

/** `limits.safety` (L-23, L-24, SAFETY-006, SAFETY-011). */
export const SafetyLimitsSetting = z
  .object({
    reports_per_day: z.number().int().min(1),
    blocks_per_day: z.number().int().min(1),
    auto_hide_distinct_reporters: z.number().int().min(2),
    copyright_strikes_to_suspend_publishing: z.number().int().min(1),
  })
  .strict();
export type SafetyLimitsSetting = z.infer<typeof SafetyLimitsSetting>;

// ---------------------------------------------------------------------------------------------
// Enums (07 §4, migration 0011)

/** MVP-D-057. Amendment A adds board and AI output targets with its own migrations. */
/** `board` (MB-6): a board shared into a conversation the reporter belongs to. */
export const ReportTarget = z.enum([
  'user',
  'message',
  'portfolio_project',
  'portfolio_image',
  'board',
  'ai_output',
  /**
   * TC-15 (0038, D-EV-01): a library design on ST-02, by its design id. It has no member author:
   * the report has no subject, is never auto-held, and nobody is blocked through it.
   */
  'library_design',
  /**
   * BF-140 / DS-060 (0054): a comment on a plan the reporter can read (owner or member). The author is
   * the subject; reporters cannot report their own comment.
   */
  'plan_comment',
  /**
   * Scenario 2 W4.01 (0118): a job, by its id, reported by one of its two people. The other person
   * is the subject; a job is never held.
   */
  'project',
  /**
   * HZ-05 (0275): a published review of a professional, by its id. The review's author is the
   * subject; a review is never auto-held by reports (it has its own held and dispute path), so
   * reports only raise severity and staff decide in Reviews.
   */
  'review',
  /**
   * PT-09 (0399): a question on a photo (the asker is the subject) and the professional's answer to it
   * (the professional is the subject), both by the question's id. Held at the threshold, as a message.
   */
  'photo_question',
  'photo_answer',
  /** PT-05 (0406): a comment on a shared board the reporter can read. Its author is the subject. */
  'board_comment',
  /** MB-07 (0409): a comment on a moodboard the reporter can read. Its author is the subject. */
  'canvas_comment',
  /** PT-10 (0407): a published board or Tatva AI concept, by its page's id. Its owner is the subject. */
  'publication',
]);
export type ReportTarget = z.infer<typeof ReportTarget>;

/** MVP-D-073, in the A-22 order. */
export const ReportReason = z.enum([
  'spam',
  'abuse',
  'fake',
  'copyright',
  'inappropriate',
  'other',
  /**
   * PT-10 (0284): "Shows my home or my details". Holds the content at once (FR-4). Refused by the
   * API while `mvx_moderation_v2` is off. Only ever sent by members and read by the console.
   */
  'privacy',
]);
export type ReportReason = z.infer<typeof ReportReason>;

export const ReportStatus = z.enum(['open', 'in_review', 'actioned', 'dismissed']);
export type ReportStatus = z.infer<typeof ReportStatus>;

export const ReportSeverity = z.enum(['low', 'normal', 'high']);
export type ReportSeverity = z.infer<typeof ReportSeverity>;

/** A report note (SRS rule 13): at most 1,000 characters, required for `other` (checked by the API). */
export const REPORT_NOTE_MAX = 1000;

// ---------------------------------------------------------------------------------------------
// Blocks

const exactlyOne = (...values: (string | undefined)[]) =>
  values.filter((v) => v !== undefined).length === 1;

/**
 * Exactly one target (08 line 2003): a professional by profile, a member by user id, or the other
 * person in one of the caller's conversations by `conversation_id` (D-P10-55: M-02 never carries
 * a homeowner's user id, MSG-014), or the other person of a photo question by `question_id` (PT-09:
 * the professional never gets the asker's user id).
 */
export const CreateBlock = z
  .object({
    user_id: id.optional(),
    professional_id: id.optional(),
    conversation_id: id.optional(),
    question_id: id.optional(),
    /** PT-05: whoever wrote this comment on a board the caller is on; their id is never sent out. */
    board_comment_id: id.optional(),
    /** MB-07: whoever wrote this comment on a moodboard the caller can open. */
    canvas_comment_id: id.optional(),
    source_screen_id: ScreenId.optional(),
  })
  .strict()
  .refine(
    (b) =>
      exactlyOne(
        b.user_id,
        b.professional_id,
        b.conversation_id,
        b.question_id,
        b.board_comment_id,
        b.canvas_comment_id,
      ),
    {
      message:
        'Give exactly one of user_id, professional_id, conversation_id, question_id, board_comment_id or canvas_comment_id',
      path: ['user_id'],
    },
  );
export type CreateBlock = z.infer<typeof CreateBlock>;

/** One of the caller's own blocks (08 line 2023). "Former member" once the person is erased. */
export const BlockedUser = z
  .object({
    user_id: id,
    display_name: z.string(),
    is_professional: z.boolean(),
    avatar: PublicImage.nullable(),
    blocked_at: isoInstant,
  })
  .strict();
export type BlockedUser = z.infer<typeof BlockedUser>;

/** 201 for `POST /blocks` (08 line 2011, D-P10-06). */
export const BlockCreated = z
  .object({ blocked_user_id: id, created_at: isoInstant, blocked_user: BlockedUser })
  .strict();
export type BlockCreated = z.infer<typeof BlockCreated>;

export const BlocksQuery = z
  .object({
    cursor: z.string().max(400).optional(),
    limit: z.coerce.number().int().min(1).max(50).optional(),
  })
  .strict();
export type BlocksQuery = z.infer<typeof BlocksQuery>;

export const BlockedUserPage = z
  .object({ data: z.array(BlockedUser), next_cursor: z.string().nullable() })
  .strict();
export type BlockedUserPage = z.infer<typeof BlockedUserPage>;

// ---------------------------------------------------------------------------------------------
// Reports

/**
 * 08 line 2065. A person reported from H-32 is named by `professional_id`; every other target by
 * `target_id`. Consultations are cut, so `context` must be absent or empty (D-P10-02).
 */
export const CreateReport = z
  .object({
    target_type: ReportTarget,
    target_id: id.optional(),
    professional_id: id.optional(),
    /** A person named as the other participant of the caller's conversation (D-P10-55). */
    conversation_id: id.optional(),
    /**
     * MB-07: the comment link a moodboard comment was read on, for someone with no other way to it.
     * Only with `canvas_comment`; checked as the link itself is, and never stored with the report.
     */
    share_token: z
      .string()
      .regex(/^[A-Za-z0-9_-]{16,64}$/)
      .optional(),
    reason: ReportReason,
    note: z.string().trim().min(1).max(REPORT_NOTE_MAX).optional(),
    context: z.object({}).strict().optional(),
    source_screen_id: ScreenId.optional(),
  })
  .strict()
  .refine((r) => exactlyOne(r.target_id, r.professional_id, r.conversation_id), {
    message: 'Give exactly one of target_id, professional_id or conversation_id',
    path: ['target_id'],
  })
  .refine(
    (r) =>
      (r.professional_id === undefined && r.conversation_id === undefined) ||
      r.target_type === 'user',
    { message: 'professional_id and conversation_id name a person', path: ['professional_id'] },
  )
  .refine((r) => r.share_token === undefined || r.target_type === 'canvas_comment', {
    message: 'share_token goes with a moodboard comment',
    path: ['share_token'],
  })
  .refine((r) => r.reason !== 'other' || r.note !== undefined, {
    message: 'A note is needed when the reason is other',
    path: ['note'],
  });
export type CreateReport = z.infer<typeof CreateReport>;

/** 201 for `POST /reports` (08 line 2067). */
export const ReportCreated = z.object({ report_id: id, status: z.literal('open') }).strict();
export type ReportCreated = z.infer<typeof ReportCreated>;

/** `details` of 409 `REPORT_EXISTS` (08 line 229). */
export const ReportExistsDetails = z.object({ report_id: id }).strict();
export type ReportExistsDetails = z.infer<typeof ReportExistsDetails>;

// ---------------------------------------------------------------------------------------------
// PT-10 part 2: rights notices from the public and the publisher's counter-notice (FR-5, FR-6).
// Both answer 404 while `features.mvx_moderation_v2` is off.
// ---------------------------------------------------------------------------------------------

/** `POST /public/rights-notices`: no sign-in. 5 an hour per IP (FR-10). */
export const PublicRightsNotice = z
  .object({
    name: z.string().trim().min(1).max(120),
    email: z.email().max(254),
    /** The work the sender owns, in their words. */
    work: z.string().trim().min(1).max(1000),
    /** A Tatva link or id of the content. Never confirmed or denied in the reply. */
    content_ref: z.string().trim().min(1).max(500),
    /** The good-faith and accuracy statement; must be true. */
    statement: z.literal(true),
    /** The sender's name typed as a signature. */
    signature: z.string().trim().min(1).max(120),
    /** Honeypot: left empty by people. A filled value stores nothing and answers the same. */
    website_url: z.string().max(500).optional(),
  })
  .strict();
export type PublicRightsNotice = z.infer<typeof PublicRightsNotice>;

/** 202 for `POST /public/rights-notices`: the same body for every accepted shape (section 11). */
export const RightsNoticeReceived = z
  .object({ status: z.literal('received'), message: z.string() })
  .strict();
export type RightsNoticeReceived = z.infer<typeof RightsNoticeReceived>;

export const RIGHTS_NOTICE_RECEIVED_MESSAGE = 'We have received your notice.';

/** `POST /me/removals/{id}/counter-notice`: the publisher answers a rights notice once. */
export const COUNTER_NOTICE_MAX = 2000;
export const CounterNotice = z
  .object({
    text: z.string().trim().min(1).max(COUNTER_NOTICE_MAX),
    statement: z.literal(true),
  })
  .strict();
export type CounterNotice = z.infer<typeof CounterNotice>;

/** 200 for the counter-notice: the case goes back to staff. */
export const CounterNoticeSent = z
  .object({ removal_id: id, counter_notice_at: isoInstant, status: z.literal('with_staff') })
  .strict();
export type CounterNoticeSent = z.infer<typeof CounterNoticeSent>;
