import { ConceptSimilarReason } from './workspace-rr';
import { z } from './zod';

/**
 * AI-09 (FR-10, AC-5) with AI-11: staff read which listed products "Shop the look" suggested for a
 * Tatva AI concept (`concept_shop_views`, ids and reasons only) and say whether each is similar in
 * style or material. No member name, project name or picture is in the answer: the concept picture
 * opens only through the recorded file read with a reason.
 */
const id = z.uuid();
const count = z.number().int().min(0);

export const AdminMatchToReview = z
  .object({
    output_id: id,
    product: z
      .object({
        id,
        name: z.string(),
        maker: z.string(),
        styles: z.array(z.string()),
        materials: z.array(z.string()),
      })
      .strict(),
    /** The kind of item it was suggested for, in words ("Sofas"). */
    item: z.string(),
    /** What the concept is described as having, so a match can be judged without its picture. */
    concept: z.object({ style: z.string().nullable(), materials: z.array(z.string()) }).strict(),
    /** Why the match was made: the same style, the same material, or both. */
    reasons: z.array(ConceptSimilarReason).min(1).max(2),
    /**
     * The concept picture's file, opened with an access reason. Null when it is gone, or when this
     * staff member may not open it (`GET /admin/files/{id}` decides; this list never widens it).
     */
    picture_file_id: id.nullable(),
    shown_at: z.iso.datetime({ offset: false }),
  })
  .strict();
export type AdminMatchToReview = z.infer<typeof AdminMatchToReview>;

/** `GET /admin/ai/match-reviews`: the next match this staff member has not judged, and the counts. */
export const AdminMatchReviews = z
  .object({
    next: AdminMatchToReview.nullable(),
    /** Matches this staff member can still judge. */
    left: count,
    /** Everything staff have judged so far, with its counts (never a rate without them). */
    totals: z
      .object({
        shown: count,
        reviewed: count,
        raters: count,
        ratings: count,
        similar: count,
        similar_rate: z.number().min(0).max(1).nullable(),
      })
      .strict(),
    by_reason: z.array(
      z.object({ reason: ConceptSimilarReason, ratings: count, similar: count }).strict(),
    ),
  })
  .strict();
export type AdminMatchReviews = z.infer<typeof AdminMatchReviews>;

/** `POST /admin/ai/match-reviews`: one judgement per staff member and match. */
export const AdminMatchReviewRequest = z
  .object({ output_id: id, product_id: id, similar: z.boolean() })
  .strict();
export type AdminMatchReviewRequest = z.infer<typeof AdminMatchReviewRequest>;
