import { z } from './zod';

const id = z.uuid();
const isoInstant = z.iso.datetime({ offset: false });

/**
 * HZ-08: a project's shortlist of professionals and a facts-only compare. Behind `mvx_shortlist`
 * (every route answers 404 while it is off). The list belongs to the project: any member reads it,
 * a member with edit rights writes it. A professional is never told who shortlisted them, and
 * nothing here is returned to a professional. There is no score, no rank and no winner: the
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
    note: z.string().max(SHORTLIST_NOTE_MAX).nullable(),
  })
  .strict();
export type ShortlistCompareColumn = z.infer<typeof ShortlistCompareColumn>;

export const ShortlistCompare = z
  .object({ columns: z.array(ShortlistCompareColumn).min(SHORTLIST_COMPARE_MIN) })
  .strict();
export type ShortlistCompare = z.infer<typeof ShortlistCompare>;
