import { RemovalKind, RemovalStatus, RemovalTargetKind } from './content';
import { ReportReason, ReportSeverity, ReportStatus, ReportTarget } from './safety';
import { z } from './zod';

/**
 * PT-10 part 3 (FR-7 to FR-9, AC-5 to AC-8): decisions against a member's own content, the one
 * appeal each allows, and the staff side of both. Every route answers 404 while
 * `features.mvx_moderation_appeals` is off. A member payload never says who reported or claimed
 * something, how to reach them, or what they wrote (section 11).
 */

const isoInstant = z.iso.datetime({ offset: false });
const id = z.uuid();
const count = z.number().int().min(0);

export const APPEAL_REASON_MAX = 1000;

export const AppealState = z.enum(['requested', 'upheld', 'overturned']);
export type AppealState = z.infer<typeof AppealState>;
export const AppealOutcome = z.enum(['upheld', 'overturned']);
export type AppealOutcome = z.infer<typeof AppealOutcome>;

// ---------------------------------------------------------------------------------------------
// Member

/** What a decision was about, in the words the member's screens use. */
export const MemberDecisionContent = z.enum([
  'photo',
  'project',
  'board',
  'message',
  'ai_design',
  'photo_question',
  'photo_answer',
]);
export type MemberDecisionContent = z.infer<typeof MemberDecisionContent>;

export const MemberRemoval = z
  .object({
    /** The id `POST /me/removals/{id}/appeal` takes. */
    id,
    content: MemberDecisionContent,
    /** The member's own project or board title, when there is one. */
    title: z.string().nullable(),
    /** A whole plain sentence; never a code. */
    reason: z.string(),
    decided_at: isoInstant,
    can_appeal: z.boolean(),
    appeal: z
      .object({
        state: AppealState,
        requested_at: isoInstant,
        decided_at: isoInstant.nullable(),
      })
      .strict()
      .nullable(),
  })
  .strict();
export type MemberRemoval = z.infer<typeof MemberRemoval>;

/** `GET /me/removals`, newest decision first, at most 100. */
export const MemberRemovalList = z.object({ data: z.array(MemberRemoval) }).strict();
export type MemberRemovalList = z.infer<typeof MemberRemovalList>;

/**
 * `GET /me/rights-cases` (PT-10 FR-6, behind `mvx_rights_notice`): open complaints about who owns
 * something of the member's, which `POST /me/removals/{id}/counter-notice` answers once. It says what
 * the content is and since when, and never that a named person complained, what they wrote or claimed,
 * or how to reach them.
 */
export const MemberRightsCase = z
  .object({
    /** The id the counter-notice takes. */
    id,
    content: MemberDecisionContent.extract(['photo', 'project', 'board']),
    /** The member's own project or board title, when there is one. */
    title: z.string().nullable(),
    received_at: isoInstant,
    /** When the member answered; null while they still can. */
    answered_at: isoInstant.nullable(),
    /**
     * True while the content is hidden for this case. Only for a client that lists `rights_held`:
     * installed builds parse a case strictly.
     */
    held: z.boolean().optional(),
  })
  .strict();
export type MemberRightsCase = z.infer<typeof MemberRightsCase>;

/** Those still waiting for an answer first, then the newest; at most 100. */
export const MemberRightsCaseList = z.object({ data: z.array(MemberRightsCase) }).strict();
export type MemberRightsCaseList = z.infer<typeof MemberRightsCaseList>;

export const RequestAppeal = z
  .object({ reason: z.string().trim().min(1).max(APPEAL_REASON_MAX) })
  .strict();
export type RequestAppeal = z.infer<typeof RequestAppeal>;

export const AppealRequested = z
  .object({ removal_id: id, state: z.literal('requested'), requested_at: isoInstant })
  .strict();
export type AppealRequested = z.infer<typeof AppealRequested>;

// ---------------------------------------------------------------------------------------------
// Staff: appeals

const staffRef = z.object({ id, name: z.string() }).strict();
/** A report target, or `file` from a removal request. */
export const ModerationCaseTarget = z.enum([...ReportTarget.options, 'file']);
export type ModerationCaseTarget = z.infer<typeof ModerationCaseTarget>;

export const AdminAppeal = z
  .object({
    id,
    kind: z.enum(['report', 'removal']),
    /** The removal request or the report the decision was made on. */
    case_id: id,
    target_type: ModerationCaseTarget,
    target_id: id,
    /** The removal kind, or the reason code of the hide. */
    decision_reason: z.string(),
    decided_at: isoInstant,
    /** NULL when the record does not say who decided; such an appeal cannot be decided here. */
    original_staff: staffRef.nullable(),
    member_user_id: id,
    created_at: isoInstant,
    outcome: AppealOutcome.nullable(),
    appeal_decided_at: isoInstant.nullable(),
    appeal_decided_by: staffRef.nullable(),
    /** False when the caller made the original decision, or nobody knows who did. */
    can_decide: z.boolean(),
    /** Rights-holder removals only: earlier rights notices on this member's content (FR-9). */
    earlier_rights_notices: count.nullable(),
  })
  .strict();
export type AdminAppeal = z.infer<typeof AdminAppeal>;

/**
 * `GET /admin/appeals/{id}`: the appeal with the member's own words. Private text, so it needs an
 * access reason and is audited, as a report case is; the list never carries it.
 */
export const AdminAppealCase = AdminAppeal.extend({
  /** NULL once the member's account is deleted. */
  reason: z.string().nullable(),
  /** The member's answer to the rights notice, when they sent one. */
  counter_notice: z
    .object({ text: z.string().nullable(), sent_at: isoInstant })
    .strict()
    .nullable(),
}).strict();
export type AdminAppealCase = z.infer<typeof AdminAppealCase>;

/** `GET /admin/appeals`: open first (oldest first), then the newest decided; at most 200. */
export const AdminAppealList = z.object({ data: z.array(AdminAppeal), open_count: count }).strict();
export type AdminAppealList = z.infer<typeof AdminAppealList>;

export const AdminAppealDecision = z.object({ outcome: AppealOutcome }).strict();
export type AdminAppealDecision = z.infer<typeof AdminAppealDecision>;

/**
 * What happened to the content. `restoring`: the worker is making the public copies again and then
 * puts it back. `restored_not_public`: the hold is gone, but the owner's project is not published
 * (publishing paused, or no photo is ready).
 */
export const AppealContentState = z.enum([
  'hidden',
  'restored',
  'restoring',
  'restored_not_public',
]);
export type AppealContentState = z.infer<typeof AppealContentState>;

export const AdminAppealDecisionResult = z
  .object({ id, outcome: AppealOutcome, content_state: AppealContentState })
  .strict();
export type AdminAppealDecisionResult = z.infer<typeof AdminAppealDecisionResult>;

/** `details.reason` of 409 `APPEAL_RESTORE_UNAVAILABLE`. */
export const AppealRestoreRefusal = z.enum([
  /** Nothing in the API can undo this kind of decision (a Tatva AI design, a library file). */
  'kind_not_restorable',
  /** The removal was made before Tatva recorded what it changed. */
  'state_not_recorded',
  /** The content or its original photo no longer exists. */
  'content_gone',
  /** Another decision still keeps it down, or is still being undone; try again in a few minutes. */
  'other_decision_stands',
]);
export type AppealRestoreRefusal = z.infer<typeof AppealRestoreRefusal>;

// ---------------------------------------------------------------------------------------------
// Staff: one queue for reports and removal requests (FR-7)

export const ModerationCasesQuery = z
  .object({
    kind: z.enum(['report', 'removal']).optional(),
    target_type: ModerationCaseTarget.optional(),
    /** A report reason or a removal kind (`other` is both). */
    reason: z.enum([...new Set([...ReportReason.options, ...RemovalKind.options])]).optional(),
    overdue: z.enum(['true', 'false']).optional(),
    cursor: z.string().max(600).optional(),
    limit: z.coerce.number().int().min(1).max(50).optional(),
  })
  .strict();
export type ModerationCasesQuery = z.infer<typeof ModerationCasesQuery>;

const caseBase = {
  id,
  target_id: id,
  received_at: isoInstant,
  due_at: isoInstant,
  overdue: z.boolean(),
  /** The member whose content it is; NULL when nobody is, or the content is gone. */
  subject_user_id: id.nullable(),
};
export const ModerationCase = z.discriminatedUnion('kind', [
  z
    .object({
      kind: z.literal('report'),
      ...caseBase,
      target_type: ReportTarget,
      reason: ReportReason,
      status: ReportStatus,
      severity: ReportSeverity,
      open_reports_on_target: z.number().int().min(1),
    })
    .strict(),
  z
    .object({
      kind: z.literal('removal'),
      ...caseBase,
      target_type: RemovalTargetKind,
      reason: RemovalKind,
      status: RemovalStatus,
      acknowledge_due_at: isoInstant.nullable(),
      counter_notice_at: isoInstant.nullable(),
      /** Rights-holder cases only: earlier rights notices on this member's content (FR-9). */
      earlier_rights_notices: count.nullable(),
    })
    .strict(),
]);
export type ModerationCase = z.infer<typeof ModerationCase>;

/** `GET /admin/moderation-queue`: the nearest clock first. */
export const ModerationCaseList = z
  .object({
    data: z.array(ModerationCase),
    next_cursor: z.string().nullable(),
    overdue_count: count,
  })
  .strict();
export type ModerationCaseList = z.infer<typeof ModerationCaseList>;
