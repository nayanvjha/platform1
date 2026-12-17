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
