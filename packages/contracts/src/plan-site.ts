import { z } from 'zod';
import { ReviewEligibilitySetting } from './plan-review';

/**
 * BF-141 running DS-055 (0.103.0): site visits and execution approval. SD-10 option A (the plan's
 * reviewing professional records the visit) and SD-11 option B (homeowner and reviewing
 * professional both approve) were decided by delegation on 16 Nov 2026. Both switches stay off
 * until counsel reads the wording. Only the site visit submit path writes `site_verified`; no staff
 * member, job or AI writes a visit, a measurement or an approval.
 */

const isoInstant = z.iso.datetime({ offset: false });

export const SiteVisitStatus = z.enum([
  'requested',
  'in_progress',
  'submitted',
  'withdrawn',
  'expired',
]);
export type SiteVisitStatus = z.infer<typeof SiteVisitStatus>;

/** `plan_site_visit.eligibility` (seed 050): `reviewer` is SD-10 A; the DS-054 policies remain. */
export const SiteVisitEligibilitySetting = z
  .object({
    policy: z.enum(['nobody', 'reviewer']),
    /** For `reviewer`: the reviewer must also pass this DS-054 policy at submit. */
    reviewer_policy: ReviewEligibilitySetting.shape.policy.optional(),
  })
  .strict();
export type SiteVisitEligibilitySetting = z.infer<typeof SiteVisitEligibilitySetting>;

/** `limits.plan_site_visit` (seed 050, PROPOSED estimates; no published tolerance has been read). */
export const PlanSiteVisitLimitsSetting = z
  .object({
    tolerance_mm: z.number().int().min(1).max(500),
    photos_min_per_wall: z.number().int().min(0).max(10),
    photos_max_per_wall: z.number().int().min(1).max(10),
    visit_expiry_days: z.number().int().positive(),
  })
  .strict();
export type PlanSiteVisitLimitsSetting = z.infer<typeof PlanSiteVisitLimitsSetting>;

export const CreateSiteVisit = z
  .object({
    professional_id: z.uuid(),
    version: z.number().int().min(1),
    note: z.string().trim().min(1).max(500).optional(),
  })
  .strict();
export type CreateSiteVisit = z.infer<typeof CreateSiteVisit>;

/**
 * PS-03 (FR-1): what a site reading was measured between. `inside_face`: from the inside face of
 * the wall to the inside face of the wall at the other end, in one named room. `centre_line_legacy`:
 * node to node (every reading an older app sent). A reading with no basis is a legacy reading.
 */
export const SiteReadingBasis = z.enum(['inside_face', 'centre_line_legacy']);
export type SiteReadingBasis = z.infer<typeof SiteReadingBasis>;

export const SiteWallDifference = z
  .object({
    wall_id: z.string(),
    level_id: z.string(),
    drawn_mm: z.number().int(),
    measured_mm: z.number().int(),
    difference_mm: z.number().int(),
    within_tolerance: z.boolean(),
    photos: z.number().int().min(0),
    /**
     * PS-03: present only when `features.mvx_plan_site_inside_face` is on and the client lists
     * `site_basis` in `x-tatva-client-features` (older builds parse this object strictly). With an
     * inside-face basis, `drawn_mm` is the inside-face length of the wall in `room_id`.
     */
    basis: SiteReadingBasis.optional(),
    room_id: z.string().optional(),
  })
  .strict();
export type SiteWallDifference = z.infer<typeof SiteWallDifference>;

export const SiteVisitSummary = z
  .object({
    id: z.uuid(),
    plan_id: z.uuid(),
    version: z.number().int().min(1),
    status: SiteVisitStatus,
    visitor_name: z.string(),
    visitor_first_name: z.string(),
    request_note: z.string().nullable(),
    requested_at: isoInstant,
    submitted_at: isoInstant.nullable(),
    withdrawn_at: isoInstant.nullable(),
    expires_at: isoInstant,
    result_version: z.number().int().nullable(),
    tolerance_mm: z.number().int().nullable(),
    wall_count: z.number().int().min(0),
    measured_count: z.number().int().min(0),
    /** Per measured wall, largest difference first (after submit; empty before). */
    differences: z.array(SiteWallDifference),
  })
  .strict();
export type SiteVisitSummary = z.infer<typeof SiteVisitSummary>;

export const SiteVisitList = z.object({ items: z.array(SiteVisitSummary) }).strict();
export type SiteVisitList = z.infer<typeof SiteVisitList>;

/** Highest measured length accepted (the wall length limit in `plan.ts`). */
export const SITE_MEASURED_MAX_MM = 200_000;

export const SiteMeasurement = z
  .object({
    element_id: z.string().min(1).max(80),
    measured_mm: z.number().int().min(1).max(SITE_MEASURED_MAX_MM),
    note: z.string().trim().min(1).max(300).nullable().optional(),
    photo_file_ids: z.array(z.uuid()).max(10),
    /**
     * PS-03 (FR-1, FR-9): sent by a client only when the visit detail says
     * `measurement_basis_supported`; returned only when stored (older builds parse strictly).
     * Absent means centre to centre. `inside_face` needs `room_id`, a closed room the wall bounds.
     */
    basis: SiteReadingBasis.optional(),
    room_id: z.string().min(1).max(80).optional(),
  })
  .strict()
  .refine((m) => m.basis !== 'inside_face' || m.room_id !== undefined, {
    message: 'An inside-face reading names its room.',
    path: ['room_id'],
  })
  .refine((m) => m.room_id === undefined || m.basis === 'inside_face', {
    message: 'Only an inside-face reading names a room.',
    path: ['room_id'],
  });
export type SiteMeasurement = z.infer<typeof SiteMeasurement>;

export const PutSiteMeasurements = z
  .object({ measurements: z.array(SiteMeasurement).max(400) })
  .strict()
  .refine((b) => new Set(b.measurements.map((m) => m.element_id)).size === b.measurements.length, {
    message: 'Each wall once.',
  });
export type PutSiteMeasurements = z.infer<typeof PutSiteMeasurements>;

export const SiteVisitWall = z
  .object({
    wall_id: z.string(),
    level_id: z.string(),
    level_name: z.string(),
    rooms: z.array(z.string()),
    drawn_mm: z.number().int(),
    /**
     * PS-03 (FR-3, FR-8): the closed rooms the wall bounds, each with the wall's inside-face length
     * on that side (the room chips), and whether the wall is open (on no closed room: measure centre
     * to centre or skip). Present under the same rule as `SiteWallDifference.basis`.
     */
    room_options: z
      .array(
        z.object({ room_id: z.string(), name: z.string(), inside_mm: z.number().int() }).strict(),
      )
      .optional(),
    open_wall: z.boolean().optional(),
    /** PS-03 section 6: the wall's two ends on its floor, only for a client that lists `site_sketch`. */
    line: z
      .object({
        ax_mm: z.number().int(),
        ay_mm: z.number().int(),
        bx_mm: z.number().int(),
        by_mm: z.number().int(),
      })
      .strict()
      .optional(),
  })
  .strict();
export type SiteVisitWall = z.infer<typeof SiteVisitWall>;

export const SiteVisitDetail = z
  .object({
    visit: SiteVisitSummary,
    plan_title: z.string(),
    owner_first_name: z.string(),
    walls: z.array(SiteVisitWall),
    measurements: z.array(SiteMeasurement),
    limits: z
      .object({
        tolerance_mm: z.number().int(),
        photos_min_per_wall: z.number().int(),
        photos_max_per_wall: z.number().int(),
      })
      .strict(),
    /**
     * PS-03 (FR-9): `true` when this server stores a reading's basis and room; a client sends
     * `basis` and `room_id` only then. Present under the same rule as `SiteWallDifference.basis`.
     */
    measurement_basis_supported: z.literal(true).optional(),
  })
  .strict();
export type SiteVisitDetail = z.infer<typeof SiteVisitDetail>;

export const ConfirmBody = z.object({ confirm: z.literal(true) }).strict();
export type ConfirmBody = z.infer<typeof ConfirmBody>;

export const SiteVisitSubmitted = z
  .object({
    result_version: z.number().int().min(1),
    verified_count: z.number().int().min(0),
    outside_count: z.number().int().min(0),
    differences: z.array(SiteWallDifference),
    /**
     * Scenario 2 W1.07: locks the measured plan breaks (a site visit is never refused). Optional so
     * installed apps keep parsing; the server sends it once an app build that reads it has shipped.
     */
    lock_notices: z
      .array(z.object({ lock_id: z.string(), message: z.string() }).strict())
      .optional(),
  })
  .strict();
export type SiteVisitSubmitted = z.infer<typeof SiteVisitSubmitted>;

/** PS-03 (FR-7): what the plan owner reads and confirms before a site correction is applied. */
export const SITE_CORRECTION_OWNER_WARNING =
  'This changes the plan. A review or approval of the earlier version will not carry over.';

/** PS-03 (FR-4): one proposal per out-of-tolerance inside-face reading, worked out by the server. */
export const SiteCorrectionProposal = z
  .object({
    /** Stable: `<wall id>@<room id>`. */
    id: z.string(),
    wall_id: z.string(),
    room_id: z.string(),
    room_name: z.string(),
    measured_inside_mm: z.number().int(),
    drawn_inside_mm: z.number().int(),
    implied_centre_mm: z.number().int(),
    /** Measured minus drawn (negative when the room is smaller on site). */
    delta_mm: z.number().int(),
    outcome: z.enum(['apply_side_move', 'needs_redraw', 'ambiguous']),
    /** Only for `apply_side_move`: the room side that moves, as the plan's `move_room_side`. */
    move: z
      .object({
        side: z.enum(['north', 'east', 'south', 'west']),
        delta_mm: z.number().int(),
      })
      .strict()
      .nullable(),
    /** The words for the person, for example "Move the east side of Bedroom 6 mm out". */
    words: z.string(),
    reason: z.string(),
  })
  .strict();
export type SiteCorrectionProposal = z.infer<typeof SiteCorrectionProposal>;

export const SiteCorrectionPreview = z
  .object({
    visit_id: z.uuid(),
    plan_id: z.uuid(),
    /** The version the visit measured (proposals are worked out on its geometry). */
    measured_version: z.number().int().min(1),
    /** The version the visit's submit wrote; apply needs it to still be the current version. */
    result_version: z.number().int().min(1),
    current_version: z.number().int().min(1),
    /**
     * The plan moved on since the visit: apply would answer 409 `PLAN_SITE_VERSION_STALE`. Versions
     * that only applied this visit's own corrections do not count.
     */
    stale: z.boolean(),
    /** Only the plan owner may apply (FR-6). */
    can_apply: z.boolean(),
    owner_warning: z.literal(SITE_CORRECTION_OWNER_WARNING),
    proposals: z.array(SiteCorrectionProposal),
  })
  .strict();
export type SiteCorrectionPreview = z.infer<typeof SiteCorrectionPreview>;

export const ApplySiteCorrections = z
  .object({
    visit_id: z.uuid(),
    proposal_ids: z.array(z.string().min(1).max(170)).min(1).max(50),
    /** FR-7: the owner read `SITE_CORRECTION_OWNER_WARNING` and confirmed. */
    confirm: z.literal(true),
  })
  .strict()
  .refine((b) => new Set(b.proposal_ids).size === b.proposal_ids.length, {
    message: 'Each proposal once.',
  });
export type ApplySiteCorrections = z.infer<typeof ApplySiteCorrections>;

export const SiteCorrectionsApplied = z
  .object({
    plan_id: z.uuid(),
    version: z.number().int().min(1),
    applied: z.array(z.string()),
    note: z.string(),
  })
  .strict();
export type SiteCorrectionsApplied = z.infer<typeof SiteCorrectionsApplied>;

export const SiteVisitListQuery = z.object({ status: SiteVisitStatus.optional() }).strict();
export type SiteVisitListQuery = z.infer<typeof SiteVisitListQuery>;

/**
 * DS-055 item 11 and BF-141 item 8: the fixed approval wording. A DRAFT FOR COUNSEL, not final:
 * counsel must read it before `features.plan_execution_approval` is switched on.
 */
export const EXECUTION_APPROVAL_WORDING_VERSION = 'draft-counsel-2026-11-16';
export const EXECUTION_APPROVAL_WORDING =
  '[COUNSEL] Draft wording for counsel, not final. I approve this version of the plan for execution. I have read the check report and the professional review of this version. This approval is not a building approval, a structural sign-off, a contract, a quote or a payment.';
export const EXECUTION_APPROVAL_BUTTON = 'I approve this version for execution';

export const ExecutionApprovalParty = z
  .object({ name: z.string(), approved_at: isoInstant.nullable() })
  .strict();

export const ExecutionApprovalState = z
  .object({
    plan_id: z.uuid(),
    version: z.number().int().min(1),
    /** The ladder reached "Site verified" on this version. */
    ready: z.boolean(),
    enabled: z.boolean(),
    wording: z.literal(EXECUTION_APPROVAL_WORDING),
    wording_version: z.string(),
    owner: ExecutionApprovalParty,
    reviewer: ExecutionApprovalParty.nullable(),
    completed_at: isoInstant.nullable(),
    withdrawn_at: isoInstant.nullable(),
  })
  .strict();
export type ExecutionApprovalState = z.infer<typeof ExecutionApprovalState>;

export const ApproveExecution = z
  .object({ version: z.number().int().min(1), confirm: z.literal(true) })
  .strict();
export type ApproveExecution = z.infer<typeof ApproveExecution>;

export const WithdrawExecutionApproval = z.object({ version: z.number().int().min(1) }).strict();
export type WithdrawExecutionApproval = z.infer<typeof WithdrawExecutionApproval>;

export const ExecutionApprovalQuery = z
  .object({ version: z.coerce.number().int().min(1).max(100_000).optional() })
  .strict();
export type ExecutionApprovalQuery = z.infer<typeof ExecutionApprovalQuery>;
