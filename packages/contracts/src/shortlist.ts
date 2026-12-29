import { PublicImage } from './refs';
import { z } from './zod';

const id = z.uuid();
const isoInstant = z.iso.datetime({ offset: false });

/**
 * HZ-08: a project's shortlist of professionals and a facts-only compare. Behind `mvx_shortlist`
 * (every route answers 404 while it is off). The list belongs to the household: owner, editor,
 * commenter and viewer read it (the professional role does not), members with edit rights write it
 * and see the notes. A professional is never told who shortlisted them. There is no score, no rank and no winner: the
 * compare shows stored facts side by side (P3, P8).
 */
export const SHORTLIST_LIMIT = 10;
export const SHORTLIST_NOTE_MAX = 200;
export const SHORTLIST_COMPARE_MIN = 2;
export const SHORTLIST_COMPARE_MAX = 3;
/** The aggregate "saved by N homeowners" for a professional is hidden below this count (privacy choice). */
export const SHORTLIST_AGGREGATE_MIN = 5;

export const ShortlistEntry = z
  .object({
    professional_id: id,
    /** False once the professional is hidden, suspended or gone: the note stays, the facts go. */
    available: z.boolean(),
    slug: z.string().nullable(),
    display_name: z.string().nullable(),
    business_name: z.string().nullable(),
    trade: z.string().nullable(),
    note: z.string().max(SHORTLIST_NOTE_MAX).nullable(),
    added_at: isoInstant,
  })
  .strict();
export type ShortlistEntry = z.infer<typeof ShortlistEntry>;

export const ShortlistList = z
  .object({
    entries: z.array(ShortlistEntry),
    limit: z.literal(SHORTLIST_LIMIT),
    /** Whether the caller may add, edit a note or remove (edit rights on the project). */
    can_edit: z.boolean(),
  })
  .strict();
export type ShortlistList = z.infer<typeof ShortlistList>;

/**
 * HZ-08 section 6: the photo and rating of the professionals on a list, read beside it (`GET
 * /home-projects/{id}/shortlist/faces`, `GET /me/saved-professionals/faces`) because installed apps
 * read an entry strictly. Someone no longer available is left out. While reviews are off both
 * numbers are null; `rating_avg` is also null below the review minimum.
 */
export const ShortlistFaces = z
  .object({
    faces: z.array(
      z
        .object({
          professional_id: id,
          photo: PublicImage.nullable(),
          rating_avg: z.number().min(1).max(5).nullable(),
          review_count: z.number().int().min(0).nullable(),
          /** A sample profile. Only for a client that sent `CLIENT_FEATURE.shortlistSample`. */
          is_sample: z.boolean().optional(),
        })
        .strict(),
    ),
  })
  .strict();
export type ShortlistFaces = z.infer<typeof ShortlistFaces>;

/** `PUT /home-projects/{id}/shortlist/{professionalId}`: add, or change the note. `null` clears it. */
export const ShortlistPut = z
  .object({ note: z.string().trim().min(1).max(SHORTLIST_NOTE_MAX).nullable().optional() })
  .strict();
export type ShortlistPut = z.infer<typeof ShortlistPut>;

/** `?ids=a,b,c`: two or three shortlisted professional ids, checked by the service. */
export const ShortlistCompareQuery = z.object({ ids: z.string().min(1).max(200) }).strict();
export type ShortlistCompareQuery = z.infer<typeof ShortlistCompareQuery>;

export const ShortlistClaimLabel = z.enum([
  'COA registration checked',
  'GST registration checked',
  'Qualification checked',
  'Experience checked',
  'Award checked',
]);
export type ShortlistClaimLabel = z.infer<typeof ShortlistClaimLabel>;

/** What Tatva staff checked, in words (HZ-03). Only verified claims are listed. */
export const SHORTLIST_CLAIM_LABELS = {
  coa: 'COA registration checked',
  gstin: 'GST registration checked',
  qualification: 'Qualification checked',
  experience_years: 'Experience checked',
  award: 'Award checked',
} as const satisfies Record<string, ShortlistClaimLabel>;

/** One column of the compare. Facts that have no stored value are null or empty, never guessed. */
export const ShortlistCompareColumn = z
  .object({
    professional_id: id,
    available: z.boolean(),
    slug: z.string().nullable(),
    display_name: z.string().nullable(),
    business_name: z.string().nullable(),
    trade: z.string().nullable(),
    /** Locality names the professional serves. */
    areas: z.array(z.string()),
    /** HZ-01 budget band codes, in the order stored. */
    budget_bands: z.array(z.string()),
    /** ISO 639-1 codes. */
    languages: z.array(z.string()),
    years_experience: z.number().int().min(0).nullable(),
    first_reply_median_s: z.number().int().min(0).nullable(),
    verified_claims: z.array(ShortlistClaimLabel),
    published_projects: z.number().int().min(0),
    /** Jobs on Tatva with this professional that reached handover. */
    completed_jobs: z.number().int().min(0),
    /** Both null while reviews are off; `rating_avg` is null with no published review. */
    rating_avg: z.number().min(1).max(5).nullable(),
    review_count: z.number().int().min(0).nullable(),
    /** The lowest published typical price and what it is per. */
    price_from_paise: z.number().int().min(0).nullable(),
    price_basis: z.string().nullable(),
    note: z.string().max(SHORTLIST_NOTE_MAX).nullable(),
  })
  .strict();
export type ShortlistCompareColumn = z.infer<typeof ShortlistCompareColumn>;

export const ShortlistCompare = z
  .object({
    columns: z.array(ShortlistCompareColumn).min(SHORTLIST_COMPARE_MIN),
    /** Whether the caller may remove from the shortlist. */
    can_edit: z.boolean(),
  })
  .strict();
export type ShortlistCompare = z.infer<typeof ShortlistCompare>;
