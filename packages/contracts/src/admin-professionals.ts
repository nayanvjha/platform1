import { AdminPhoneMasked } from './admin-ops';
import { UserStatus } from './auth';
import { AdminQualification, ProfessionalRate } from './professional-extras';
import { ProfileMinimumCode } from './professionals';
import {
  ProfessionalVerificationStatus,
  RevocationReasonCode,
  VerificationReasonCode,
} from './verification';
import { z } from './zod';

/**
 * The staff register of professionals (TATVA-DOCS/51-PROFESSIONAL-MARKETPLACE, build spec C). Staff
 * session only, ops and super admin. A name never travels in a URL (10 C-5): the register is a POST
 * body. The record is audited with an access reason before it is returned. Notes are internal: no
 * member or public answer has a field for them.
 */

const isoInstant = z.iso.datetime({ offset: false });
const id = z.uuid();
const count = z.number().int().min(0);
const named = z.object({ id, name: z.string() }).strict();

/**
 * The register's filters, each a question to the live rows. They overlap on purpose: an approved
 * professional may also be live or hidden, and a suspended account keeps its verification stage.
 */
export const AdminProfessionalStage = z.enum([
  'incomplete',
  'pending',
  'under_review',
  'corrections',
  'approved',
  'live',
  'hidden',
  'rejected',
  'suspended',
]);
export type AdminProfessionalStage = z.infer<typeof AdminProfessionalStage>;

/** Counts only, no names: not audited. */
export const AdminProfessionalSummary = z
  .object({
    registered: count,
    incomplete: count,
    pending: count,
    under_review: count,
    corrections: count,
    approved: count,
    live: count,
    hidden: count,
    rejected: count,
    suspended: count,
    generated_at: isoInstant,
  })
  .strict();
export type AdminProfessionalSummary = z.infer<typeof AdminProfessionalSummary>;

export const AdminProfessionalSearch = z
  .object({
    /** Part of the person's, display or business name; case does not matter. */
    name: z.string().trim().min(2).max(80).optional(),
    stage: AdminProfessionalStage.optional(),
    category_id: id.optional(),
    locality_id: id.optional(),
    /** HZ-02: only profiles that miss this item of the published minimum, worked out live. */
    missing: ProfileMinimumCode.optional(),
    cursor: z.string().min(1).max(512).optional(),
    limit: z.number().int().min(1).max(50).optional(),
  })
  .strict();
export type AdminProfessionalSearch = z.infer<typeof AdminProfessionalSearch>;

export const AdminProfessionalListItem = z
  .object({
    id,
    display_name: z.string(),
    business_name: z.string().nullable(),
    primary_category: named,
    /** Up to three area names; `area_count` is the full number. */
    areas: z.array(z.string()).max(3),
    area_count: count,
    /** The one stage the row shows: what staff would act on first. */
    stage: AdminProfessionalStage,
    live: z.boolean(),
    /** A labelled staging sample, never a real registration. */
    is_sample: z.boolean(),
    registered_at: isoInstant,
    /** The open case, when one waits for staff or for the professional. */
    open_case: z.object({ id, submitted_at: isoInstant }).strict().nullable(),
  })
  .strict();
export type AdminProfessionalListItem = z.infer<typeof AdminProfessionalListItem>;

export const AdminProfessionalList = z
  .object({
    data: z.array(AdminProfessionalListItem),
    next_cursor: z.string().min(1).max(512).nullable(),
  })
  .strict();
export type AdminProfessionalList = z.infer<typeof AdminProfessionalList>;

/** Every reason a professional is not in the marketplace now; an empty list means live. */
export const AdminListingBlocker = z.enum([
  'account_suspended',
  'account_closing',
  'account_not_active',
  'not_submitted',
  'waiting_for_review',
  'corrections_needed',
  'rejected',
  'verification_suspended',
  'listing_hidden',
  'no_active_category',
]);
export type AdminListingBlocker = z.infer<typeof AdminListingBlocker>;

export const AdminProfessionalNote = z
  .object({
    id,
    body: z.string(),
    staff_name: z.string().nullable(),
    created_at: isoInstant,
  })
  .strict();
export type AdminProfessionalNote = z.infer<typeof AdminProfessionalNote>;

export const AdminProfessionalRecord = z
  .object({
    id,
    /** Opens ADM-25 for the account (phone, sessions, account suspension). */
    user_id: id,
    slug: z.string(),
    display_name: z.string(),
    business_name: z.string().nullable(),
    headline: z.string().nullable(),
    bio: z.string().nullable(),
    years_experience: z.number().int().nullable(),
    team_size: z.number().int().nullable(),
    phone_masked: AdminPhoneMasked.nullable(),
    account_status: UserStatus,
    is_sample: z.boolean(),
    registered_at: isoInstant,
    onboarding_completed_at: isoInstant.nullable(),
    missing_items: z.array(z.string()),
    /**
     * HZ-02: what the profile misses from the published minimum, worked out live. Sent only to a
     * client that lists `profile_minimum`.
     */
    minimum_missing: z.array(ProfileMinimumCode).optional(),
    stage: AdminProfessionalStage,
    verification_status: ProfessionalVerificationStatus,
    verified_at: isoInstant.nullable(),
    verification_suspension: z
      .object({
        at: isoInstant,
        reason_code: RevocationReasonCode,
        staff_name: z.string().nullable(),
        /** The person who suspended cannot reinstate (D-P7-13). */
        by_you: z.boolean(),
      })
      .strict()
      .nullable(),
    listing: z
      .object({
        live: z.boolean(),
        blockers: z.array(AdminListingBlocker),
        hidden_at: isoInstant.nullable(),
        hidden_by: z.string().nullable(),
      })
      .strict(),
    primary_category: named,
    additional_categories: z.array(named),
    services: z.array(named),
    areas: z.array(named),
    coa_registration_no: z.string().nullable(),
    coa_checked_at: isoInstant.nullable(),
    projects: z.array(
      z
        .object({
          id,
          title: z.string(),
          status: z.enum(['draft', 'published', 'hidden', 'held_for_review']),
          photos: count,
          ready_photos: count,
          moderation_hidden: z.boolean(),
        })
        .strict(),
    ),
    /** Newest first. Documents are opened on the case page only, where each look is audited. */
    cases: z.array(
      z
        .object({
          id,
          kind: z.enum(['initial', 're_review']),
          status: z.enum(['pending', 'needs_more', 'verified', 'rejected', 'withdrawn']),
          submitted_at: isoInstant,
          review_started_at: isoInstant.nullable(),
          decided_at: isoInstant.nullable(),
          decided_by: z.string().nullable(),
          decision_reason_code: VerificationReasonCode.nullable(),
        })
        .strict(),
    ),
    /** A file of purpose `cover`, opened like the profile image (staff file link, audited). */
    logo_file_id: id.nullable(),
    qualifications: z.array(AdminQualification),
    /** What the professional typed about their own work, in paise. */
    rates: z.array(ProfessionalRate),
    /** Newest first. Empty: every submission came from an app version that does not ask for it. */
    declarations: z.array(
      z.object({ version: z.string(), accepted_at: isoInstant, case_id: id.nullable() }).strict(),
    ),
    notes: z.array(AdminProfessionalNote),
    /** What was done, by whom and why, from the audit log; looks at the record are left out. */
    history: z.array(
      z
        .object({
          action: z.string(),
          actor: z.enum(['staff', 'member', 'system']),
          staff_name: z.string().nullable(),
          reason: z.string().nullable(),
          created_at: isoInstant,
        })
        .strict(),
    ),
  })
  .strict();
export type AdminProfessionalRecord = z.infer<typeof AdminProfessionalRecord>;

export const AddProfessionalNote = z.object({ body: z.string().trim().min(1).max(2000) }).strict();
export type AddProfessionalNote = z.infer<typeof AddProfessionalNote>;

export const ProfessionalListingAction = z.object({ action: z.enum(['hide', 'show']) }).strict();
export type ProfessionalListingAction = z.infer<typeof ProfessionalListingAction>;

/** A C2 reason both ways; reinstating is never by the person who revoked. */
export const ProfessionalVerificationAction = z.discriminatedUnion('action', [
  z.object({ action: z.literal('revoke'), reason_code: RevocationReasonCode }).strict(),
  z.object({ action: z.literal('reinstate') }).strict(),
]);
export type ProfessionalVerificationAction = z.infer<typeof ProfessionalVerificationAction>;

/** The standing after a listing or verification action, read back from the live rows. */
export const ProfessionalStandingResult = z
  .object({
    professional_id: id,
    verification_status: ProfessionalVerificationStatus,
    listing_hidden_at: isoInstant.nullable(),
    live: z.boolean(),
    blockers: z.array(AdminListingBlocker),
  })
  .strict();
export type ProfessionalStandingResult = z.infer<typeof ProfessionalStandingResult>;
