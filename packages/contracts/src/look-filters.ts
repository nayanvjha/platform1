import { ProfessionalCard } from './discovery';
import { ProBudgetBand } from './professionals';
import { PublicImage } from './refs';
import { z } from './zod';

/**
 * INT-03 "Find professionals for this look": `POST /professionals/for-look`, behind
 * `mvx_look_search` (404 while off). A look is a board, a portfolio photo or a Tatva AI concept turned into plain
 * filters. City and trade exclude; style and budget only order. Nothing is sent to anyone, and no
 * project, address or pincode is accepted here.
 */
export const LOOK_STYLE_MAX = 5;
export const LOOK_PAGE_MAX = 20;
export const LOOK_DEFAULT_TRADE = 'interior-designers';
/** FR-8: with fewer than this many in the chosen city, nearby cities are looked at too. */
export const LOOK_FEW = 3;
/** Shown only with `widened`, and always followed by the cities it names. */
export const LOOK_WIDENED_LINE =
  'Few professionals match yet. We widened the search to nearby cities.';
export const LOOK_SORT_LINE =
  'Sorted by: style match, then budget match, then recent published work. No one pays to appear higher.';

const id = z.uuid();
const slug = z.string().regex(/^[a-z0-9-]{1,80}$/);

export const LookQuery = z
  .object({
    /** The member's own board (or one they collaborate on). Signed-in members only. */
    board_id: id.optional(),
    /** A public portfolio photo (an idea). */
    portfolio_image_id: id.optional(),
    /**
     * A Tatva AI concept: a kept room design version of the member's own, or one saved on a home
     * project they are on. A room design's own id stands for the version its owner approved. The
     * style is the one the concept was made with. Signed-in members only.
     */
    concept_id: id.optional(),
    trade: slug.optional(),
    city: slug.optional(),
    /** When present, replaces the styles read from the board or photo (chips the member kept). */
    style_ids: z.array(id).max(LOOK_STYLE_MAX).optional(),
    budget_band: ProBudgetBand.optional(),
    offset: z.number().int().min(0).max(500).optional(),
    limit: z.number().int().min(1).max(LOOK_PAGE_MAX).optional(),
  })
  .strict()
  .refine((q) => [q.board_id, q.portfolio_image_id, q.concept_id].filter((v) => v).length <= 1, {
    message: 'one_source',
  });
export type LookQuery = z.infer<typeof LookQuery>;

export const LookResult = z
  .object({
    card: ProfessionalCard,
    /** Recorded facts only, at most three; never empty. */
    reasons: z.array(z.string()).min(1).max(3),
    /** Up to three public photos, matching styles first. */
    photos: z.array(PublicImage).max(3),
  })
  .strict();
export type LookResult = z.infer<typeof LookResult>;

export const LookUnmatched = z.enum(['style', 'budget_band']);
export type LookUnmatched = z.infer<typeof LookUnmatched>;

export const LookResults = z
  .object({
    results: z.array(LookResult),
    total: z.number().int().min(0),
    /** The `offset` of the next page, or null. */
    next_offset: z.number().int().min(1).nullable(),
    /** Cities where at least one listed professional of this trade works, for the city picker. */
    cities: z.array(z.object({ slug: z.string(), name: z.string() }).strict()),
    /** The photo of the look, the one a member may send with an enquiry. */
    look_image: z.object({ image_id: id, image: PublicImage }).strict().nullable(),
    applied: z
      .object({
        trade: z.object({ slug: z.string(), name: z.string() }).strict(),
        city: z.object({ slug: z.string(), name: z.string() }).strict().nullable(),
        styles: z.array(z.object({ id, name: z.string() }).strict()).max(LOOK_STYLE_MAX),
        budget_band: ProBudgetBand.nullable(),
      })
      .strict(),
    /** Asked for, but nobody shown matches it. */
    unmatched: z.array(LookUnmatched),
    /**
     * FR-8: too few people work in the chosen city, so people from these nearby cities are shown
     * after them. Only for a client that says it reads it (`look_nearby`), and only when somebody
     * was added.
     */
    widened: z
      .object({ cities: z.array(z.object({ slug: z.string(), name: z.string() }).strict()).min(1) })
      .strict()
      .optional(),
    sorted_by: z.string(),
    ranking_version: z.literal(1),
  })
  .strict();
export type LookResults = z.infer<typeof LookResults>;

/** `GET /conversations/:id/look`: its own route, so strict conversation parsers are unchanged. */
export const EnquiryLook = z
  .object({
    source: z.enum(['board', 'idea', 'concept']),
    styles: z.array(z.string()),
    image: PublicImage.nullable(),
    /** Whose work the photo is. */
    credit: z.string().nullable(),
  })
  .strict();
export type EnquiryLook = z.infer<typeof EnquiryLook>;
