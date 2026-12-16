import { PublicImage } from './refs';
import { z } from './zod';

/**
 * Sign-up additions, "extras" (TATVA-DOCS/51-PROFESSIONAL-MARKETPLACE/08): the logo, qualifications
 * and typical prices of a professional. They live on their own routes because installed apps parse the
 * existing profile answers strictly (D-PM-06). Every part is optional for the professional. Prices are
 * the professional's own figures about their own work, in paise (D-PM-09).
 */

const isoInstant = z.iso.datetime({ offset: false });
const id = z.uuid();

export const PROFESSIONAL_EXTRAS_LIMITS = {
  qualifications_max: 10,
  rates_max: 8,
  text_max: 120,
  year_min: 1950,
  year_max: 2100,
  /** 10 crore rupees, the cap of a quotation line (a sanity limit, not a price rule). */
  amount_paise_max: 10_000_000_000,
} as const;
const LIMIT = PROFESSIONAL_EXTRAS_LIMITS;

export const QualificationKind = z.enum([
  'degree',
  'diploma',
  'certificate',
  'licence',
  'training',
]);
export type QualificationKind = z.infer<typeof QualificationKind>;

/** What an amount is for. Which of them suit a trade is in `@tatva/core` (`rateBasesFor`). */
export const ProfessionalRateBasis = z.enum([
  'design_fee_sqft',
  'per_sqft',
  'per_running_ft',
  'per_room',
  'per_piece',
  'per_point',
  'per_visit',
  'per_hour',
  'per_day',
  'per_project',
]);
export type ProfessionalRateBasis = z.infer<typeof ProfessionalRateBasis>;

const Text = z.string().trim().min(2).max(LIMIT.text_max);
const Year = z.number().int().min(LIMIT.year_min).max(LIMIT.year_max);
const Amount = z.number().int().min(0).max(LIMIT.amount_paise_max);

const stated = {
  kind: QualificationKind,
  title: z.string(),
  institution: z.string().nullable(),
  year: z.number().int().nullable(),
};

export const ProfessionalRate = z
  .object({
    basis: ProfessionalRateBasis,
    amount_min_paise: z.number().int().min(0),
    /** Null: one amount, or "from" the minimum. */
    amount_max_paise: z.number().int().min(0).nullable(),
    note: z.string().nullable(),
  })
  .strict();
export type ProfessionalRate = z.infer<typeof ProfessionalRate>;

/** The owner's qualification. `checked` is Tatva's; editing the words takes it away. */
export const OwnQualification = z.object({ id, ...stated, checked: z.boolean() }).strict();
export type OwnQualification = z.infer<typeof OwnQualification>;

/** GET /professionals/me/extras, and the answer of every write below. */
export const ProfessionalExtrasSelf = z
  .object({
    /** `url`: a 5-minute signed link, null when staff removed the image. Refetch, do not store. */
    logo: z.object({ file_id: id, url: z.string().nullable() }).strict().nullable(),
    qualifications: z.array(OwnQualification),
    rates: z.array(ProfessionalRate),
    /** The bases allowed for the trades held now, in list order. */
    rate_bases: z.array(ProfessionalRateBasis),
  })
  .strict();
export type ProfessionalExtrasSelf = z.infer<typeof ProfessionalExtrasSelf>;

/** PUT /professionals/me/logo: own file, purpose `cover`, clean and approved, not the cover; or null. */
export const SetProfessionalLogo = z.object({ file_id: id.nullable() }).strict();
export type SetProfessionalLogo = z.infer<typeof SetProfessionalLogo>;

/** The two pictures that are used by themselves once Tatva has approved them (0202). */
export const WaitingPhotoKind = z.enum(['profile_photo', 'logo']);
export type WaitingPhotoKind = z.infer<typeof WaitingPhotoKind>;

const WaitingPhoto = z.object({ file_id: id }).strict().nullable();

/** GET and PUT /professionals/me/photo-checks: what Tatva has not finished checking. */
export const ProfessionalPhotoChecks = z
  .object({
    profile_photo: WaitingPhoto,
    logo: WaitingPhoto,
    /** Project photos: approved, still being checked, and how many a finished profile needs. */
    project_photos: z
      .object({
        ready: z.number().int().min(0),
        waiting: z.number().int().min(0),
        needed: z.number().int().min(0),
      })
      .strict(),
  })
  .strict();
export type ProfessionalPhotoChecks = z.infer<typeof ProfessionalPhotoChecks>;

/** PUT /professionals/me/photo-checks/{kind}: own `cover` file, sent or being sent, or null to forget it. */
export const SetWaitingPhoto = z.object({ file_id: id.nullable() }).strict();
export type SetWaitingPhoto = z.infer<typeof SetWaitingPhoto>;

/** One item of the whole list. Send `id` for one that is kept, so Tatva's check can stay with it. */
export const QualificationInput = z
  .object({
    id: id.optional(),
    kind: QualificationKind,
    title: Text,
    institution: Text.nullable().optional(),
    year: Year.nullable().optional(),
  })
  .strict();
export type QualificationInput = z.infer<typeof QualificationInput>;

/** PUT /professionals/me/qualifications: replaces the whole list, in the order sent. */
export const SetQualifications = z
  .object({ items: z.array(QualificationInput).max(LIMIT.qualifications_max) })
  .strict()
  .superRefine((body, ctx) => {
    const seen = new Set<string>();
    body.items.forEach((item, i) => {
      if (item.id && seen.has(item.id)) {
        ctx.addIssue({ code: 'custom', path: ['items', i, 'id'], message: 'qualification_twice' });
      }
      if (item.id) seen.add(item.id);
    });
  });
export type SetQualifications = z.infer<typeof SetQualifications>;

export const RateInput = z
  .object({
    basis: ProfessionalRateBasis,
    amount_min_paise: Amount,
    amount_max_paise: Amount.nullable().optional(),
    note: z.string().trim().min(1).max(LIMIT.text_max).nullable().optional(),
  })
  .strict()
  .refine((r) => r.amount_max_paise == null || r.amount_max_paise >= r.amount_min_paise, {
    message: 'max_below_min',
    path: ['amount_max_paise'],
  });
export type RateInput = z.infer<typeof RateInput>;

/** PUT /professionals/me/rates: replaces the whole list, in the order sent. */
export const SetRates = z.object({ items: z.array(RateInput).max(LIMIT.rates_max) }).strict();
export type SetRates = z.infer<typeof SetRates>;

/** GET /professionals/{slug}/extras: public, the same 404 as the profile for every cause. */
export const ProfessionalExtras = z
  .object({
    logo: PublicImage.nullable(),
    /** `checked` false: stated by the professional, not checked by Tatva. */
    qualifications: z.array(z.object({ ...stated, checked: z.boolean() }).strict()),
    rates: z.array(ProfessionalRate),
  })
  .strict();
export type ProfessionalExtras = z.infer<typeof ProfessionalExtras>;

/** A qualification on the staff record. */
export const AdminQualification = z
  .object({
    id,
    ...stated,
    checked_at: isoInstant.nullable(),
    checked_by: z.string().nullable(),
    updated_at: isoInstant,
  })
  .strict();
export type AdminQualification = z.infer<typeof AdminQualification>;

/**
 * POST /admin/professionals/{id}/qualifications/{qualificationId}/check (C1). Send the `updated_at`
 * staff saw as `if_updated_at` (as the taxonomy writes do): when the professional changed the entry
 * since, the answer is 409 INVALID_STATE and nothing is marked, so words nobody read are never shown
 * as checked. Optional: a write without it is not compared.
 */
export const CheckQualification = z
  .object({ checked: z.boolean(), if_updated_at: isoInstant.optional() })
  .strict();
export type CheckQualification = z.infer<typeof CheckQualification>;
