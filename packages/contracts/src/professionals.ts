import { PortfolioProjectOwn } from './portfolio';
import { Category, Locality, Service } from './taxonomy';
import { z } from './zod';

const isoInstant = z.iso.datetime({ offset: false });

/** Profile text: trimmed by the API's normalisation; no control characters reach here. */
const DisplayName = z.string().min(2).max(80);
const BusinessName = z.string().min(2).max(120);
const Gstin = z.string().regex(/^[0-9]{2}[A-Z0-9]{13}$/, 'gstin_format');
const CoaNumber = z.string().min(1).max(40);
const Years = z.number().int().min(0).max(70);
const TeamSize = z.number().int().min(1).max(10_000);

export const OnboardingStep = z.enum(['P-01', 'P-02', 'P-03', 'P-04', 'P-05', 'P-06', 'P-07']);
export type OnboardingStep = z.infer<typeof OnboardingStep>;

/** REQ-PRO-008 completeness items; named items, never a percentage (REQ-PRO-010). */
export const MissingItem = z.enum([
  'business_name',
  'bio',
  'primary_category',
  'services',
  'localities',
  'portfolio_images',
  'verification_documents',
]);
export type MissingItem = z.infer<typeof MissingItem>;

export const PublicReason = z.enum([
  'not_verified',
  'verification_suspended',
  'account_suspended',
  'deletion_pending',
  'no_active_category',
]);
export type PublicReason = z.infer<typeof PublicReason>;

/**
 * GET /professionals/me (08 §2.6): the owner's full profile. Fields of features built later are
 * present and empty: verification documents (P7). `projects` are the owner's projects that are
 * publicly visible now; `own_projects` are all non-deleted projects (P6).
 */
export const ProfessionalSelf = z
  .object({
    id: z.uuid(),
    slug: z.string(),
    display_name: z.string(),
    business_name: z.string().nullable(),
    headline: z.string().nullable(),
    bio: z.string().nullable(),
    primary_category: Category,
    categories: z.array(Category),
    services: z.array(Service),
    localities: z.array(Locality),
    years_experience: z.number().int().nullable(),
    team_size: z.number().int().nullable(),
    /** The profile image (purpose `cover`), set only once it is clean and approved (08 §2.6). */
    cover_file_id: z.uuid().nullable(),
    /** For the owner: a 5-minute signed link to the display derivative; refetch rather than store. */
    cover_image_url: z.string().nullable(),
    verification: z
      .object({
        verified_at: isoInstant.nullable(),
        checked_doc_types: z.array(z.string()),
        coa_checked_at: isoInstant.nullable(),
      })
      .strict(),
    projects: z.array(PortfolioProjectOwn),
    gstin: z.string().nullable(),
    coa_registration_no: z.string().nullable(),
    coa_checked_at: isoInstant.nullable(),
    verification_status: z.enum([
      'not_started',
      'pending',
      'needs_more',
      'verified',
      'rejected',
      'suspended',
    ]),
    verified_at: isoInstant.nullable(),
    onboarding_step: OnboardingStep.nullable(),
    onboarding_completed_at: isoInstant.nullable(),
    profile_missing_items: z.array(MissingItem),
    publishing_suspended_at: isoInstant.nullable(),
    pending_changes: z.record(z.string(), z.unknown()),
    own_projects: z.array(PortfolioProjectOwn),
    public: z.boolean(),
    public_reason: PublicReason.nullable(),
  })
  .strict();
export type ProfessionalSelf = z.infer<typeof ProfessionalSelf>;

/** POST /professionals/me (P-02, first save). */
export const CreateProfessional = z
  .object({
    display_name: DisplayName.optional(),
    primary_category_id: z.uuid(),
    additional_category_ids: z.array(z.uuid()).max(3).optional(),
    years_experience: Years.optional(),
    team_size: TeamSize.optional(),
    business_name: BusinessName.optional(),
    gstin: Gstin.optional(),
    coa_registration_no: CoaNumber.optional(),
  })
  .strict();
export type CreateProfessional = z.infer<typeof CreateProfessional>;

/** PATCH /professionals/me. `cover_file_id`: own, purpose `cover`, clean and approved, or null. */
export const UpdateProfessional = z
  .object({
    display_name: DisplayName.optional(),
    business_name: BusinessName.nullable().optional(),
    headline: z.string().max(120).nullable().optional(),
    bio: z.string().max(400).nullable().optional(),
    years_experience: Years.nullable().optional(),
    team_size: TeamSize.nullable().optional(),
    gstin: Gstin.nullable().optional(),
    coa_registration_no: CoaNumber.nullable().optional(),
    cover_file_id: z.uuid().nullable().optional(),
    onboarding_step: OnboardingStep.optional(),
    onboarding_completed: z.literal(true).optional(),
  })
  .strict()
  .refine((v) => Object.keys(v).length > 0, 'at_least_one_field');
export type UpdateProfessional = z.infer<typeof UpdateProfessional>;

/** POST /professionals/me/categories: replaces the whole set. */
export const SetCategories = z
  .object({
    primary_category_id: z.uuid(),
    additional_category_ids: z.array(z.uuid()).max(3),
  })
  .strict();
export type SetCategories = z.infer<typeof SetCategories>;

export const SetLocalities = z.union([
  z.object({ locality_ids: z.array(z.uuid()).min(1).max(100) }).strict(),
  z.object({ all_gurugram: z.literal(true) }).strict(),
]);
export type SetLocalities = z.infer<typeof SetLocalities>;

export const SetServices = z.object({ service_ids: z.array(z.uuid()).max(100) }).strict();
export type SetServices = z.infer<typeof SetServices>;

export const ProfessionalUpdateResult = z
  .object({ professional: ProfessionalSelf, review_required: z.boolean() })
  .strict();
export type ProfessionalUpdateResult = z.infer<typeof ProfessionalUpdateResult>;

export const LocalitiesResult = z.object({ localities: z.array(Locality) }).strict();
export type LocalitiesResult = z.infer<typeof LocalitiesResult>;

export const ServicesResult = z.object({ services: z.array(Service) }).strict();
export type ServicesResult = z.infer<typeof ServicesResult>;

/**
 * GET /professionals/requirements (P-01): what verification will ask for, read from the
 * `verification.requirements` and `limits.professional` settings, so the intro screen lists
 * the current set rather than a copy in the app. Not personal; public and cacheable.
 */
export const VerificationRequirements = z
  .object({
    documents: z.array(
      z
        .object({
          doc_type: z.string(),
          one_of: z.array(z.string()).optional(),
          required: z.boolean(),
        })
        .strict(),
    ),
    references_required: z.number().int().min(0),
    min_portfolio_images: z.number().int().min(0),
  })
  .strict();
export type VerificationRequirements = z.infer<typeof VerificationRequirements>;

/**
 * HZ-01 (TATVA-MVP-EXPERIENCE): professional registration v2. Everything here is self-declared and
 * owner-only. `GET /professionals/me` is unchanged (older apps read it with a closed shape): the new
 * facts are read through `GET /professionals/me/registration` only. Behind
 * `features.mvx_pro_registration_v2` (404 while off).
 */
export const ProBudgetBand = z.enum(['under_5l', '5_to_15l', '15_to_40l', '40l_plus']);
export type ProBudgetBand = z.infer<typeof ProBudgetBand>;

/** ISO 639-1 codes of the languages a professional works in (HZ-01 FR-3). */
export const WorkLanguage = z.enum(['en', 'hi', 'mr', 'gu', 'ta', 'te', 'kn', 'ml', 'bn', 'pa']);
export type WorkLanguage = z.infer<typeof WorkLanguage>;

export const TravelLimitKm = z.union([z.literal(5), z.literal(10), z.literal(25), z.literal(50)]);
export type TravelLimitKm = z.infer<typeof TravelLimitKm>;

/** A six-digit Indian pincode; the first digit is 1 to 9. */
export const Pincode = z.string().regex(/^[1-9][0-9]{5}$/, 'pincode_format');

/** Localities plus pincodes together: at most 30 service areas (HZ-01 FR-2). */
export const MAX_SERVICE_AREAS = 30;
export const MAX_STYLE_TAGS = 5;

/** PUT /professionals/me/areas: replaces the localities and pincodes, and sets travel and remote. */
export const SetAreas = z
  .object({
    locality_ids: z.array(z.uuid()).max(MAX_SERVICE_AREAS),
    pincodes: z.array(Pincode).max(MAX_SERVICE_AREAS),
    travel_limit_km: TravelLimitKm.nullable(),
    remote_ok: z.boolean(),
  })
  .strict();
export type SetAreas = z.infer<typeof SetAreas>;

/** PUT /professionals/me/preferences: budget bands and languages (at least one each), up to 5 styles. */
export const SetPreferences = z
  .object({
    budget_bands: z.array(ProBudgetBand).min(1).max(4),
    languages: z.array(WorkLanguage).min(1).max(10),
    style_ids: z.array(z.uuid()).max(MAX_STYLE_TAGS),
  })
  .strict();
export type SetPreferences = z.infer<typeof SetPreferences>;

/** What registration v2 still needs. Separate from `MissingItem`, which older apps read closed. */
export const RegistrationMissing = z.enum([
  'primary_category',
  'service_area',
  'budget_bands',
  'languages',
]);
export type RegistrationMissing = z.infer<typeof RegistrationMissing>;

/** The v2 steps, in order (HZ-01 section 6): trade, areas, budget, languages, styles, business, rule. */
export const RegistrationStep = z.enum([
  'trade',
  'areas',
  'budget',
  'languages',
  'styles',
  'business',
  'listing_rule',
]);
export type RegistrationStep = z.infer<typeof RegistrationStep>;

/** GET /professionals/me/registration: the draft as saved, the next step and what is missing. */
export const RegistrationState = z.object({
  status: z.enum(['draft', 'complete']),
  primary_category_id: z.uuid(),
  additional_category_ids: z.array(z.uuid()),
  locality_ids: z.array(z.uuid()),
  pincodes: z.array(Pincode),
  travel_limit_km: TravelLimitKm.nullable(),
  remote_ok: z.boolean(),
  budget_bands: z.array(ProBudgetBand),
  languages: z.array(WorkLanguage),
  style_ids: z.array(z.uuid()),
  /** True when a held trade needs a registration number (COA for architects); self-declared. */
  registration_number_requested: z.boolean(),
  next_step: RegistrationStep.nullable(),
  missing: z.array(RegistrationMissing),
});
export type RegistrationState = z.infer<typeof RegistrationState>;

/**
 * HZ-03 verification v2: each claim a professional makes, with its evidence state. `verified` is
 * only ever set by a staff decision (the database refuses it otherwise). Homeowners see verified
 * claims only; a rejected claim is never shown publicly.
 */
export const ClaimKind = z.enum(['coa', 'gstin', 'qualification', 'experience_years', 'award']);
export type ClaimKind = z.infer<typeof ClaimKind>;
export const ClaimState = z.enum(['self_declared', 'submitted', 'verified', 'rejected']);
export type ClaimState = z.infer<typeof ClaimState>;
/** One value per professional for these kinds; qualifications and awards can be several. */
export const SINGLE_VALUE_CLAIMS: readonly ClaimKind[] = ['coa', 'gstin', 'experience_years'];

/** Council of Architecture registration, as printed: CA/<year>/<number>. */
export const COA_NUMBER_RE = /^CA\/(19|20)\d{2}\/\d{3,6}$/;
/** GSTIN: state code, PAN, entity number, Z, check character. */
export const GSTIN_RE = /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

/** The value is well formed for its kind (400 VALIDATION_FAILED otherwise). */
export function claimValueIssue(kind: ClaimKind, value: string): string | null {
  const v = value.trim();
  if (v.length < 1 || v.length > 200) return 'claim_value_length';
  if (kind === 'coa' && !COA_NUMBER_RE.test(v)) return 'coa_format';
  if (kind === 'gstin' && !GSTIN_RE.test(v)) return 'gstin_format';
  if (kind === 'experience_years' && !/^(0|[1-9]\d?)$/.test(v)) return 'experience_years_format';
  return null;
}

export const ProfessionalClaim = z
  .object({
    id: z.uuid(),
    kind: ClaimKind,
    value: z.string(),
    state: ClaimState,
    evidence_file_id: z.uuid().nullable(),
    decided_on: z.string().nullable(),
    reason_code: z.string().nullable(),
  })
  .strict();
export type ProfessionalClaim = z.infer<typeof ProfessionalClaim>;

/** `GET /professionals/me/claims`: the claims and which kinds the professional's trade requires. */
export const ProfessionalClaimList = z
  .object({ claims: z.array(ProfessionalClaim), required: z.array(ClaimKind) })
  .strict();
export type ProfessionalClaimList = z.infer<typeof ProfessionalClaimList>;

/** `PUT /professionals/me/claims`: declare or submit one claim (never verified by this route). */
export const PutClaim = z
  .object({
    kind: ClaimKind,
    value: z.string().min(1).max(200),
    submit: z.boolean().default(false),
    evidence_file_id: z.uuid().nullable().optional(),
  })
  .strict();
export type PutClaim = z.infer<typeof PutClaim>;

/** `POST /admin/verifications/:id/claims/:claimId/decision` (staff). */
export const ClaimDecision = z
  .object({
    decision: z.enum(['verified', 'needs_more', 'rejected']),
    reason_code: z.string().min(1).max(60).nullable().optional(),
    note: z.string().max(500).nullable().optional(),
    /** The value the staff member saw; 409 when the professional changed it since. */
    value_seen: z.string().min(1).max(200),
  })
  .strict();
export type ClaimDecision = z.infer<typeof ClaimDecision>;
