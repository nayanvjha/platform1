import { z } from './zod';

/**
 * PT-07 "Find this look" (`mvx_visual_search`, off everywhere). A member sends one photo (the phone
 * downsizes it to at most 512 px on the long edge first) and an optional crop; the server turns it
 * into a vector and returns the ideas that look alike. The photo is read in memory and never kept.
 *
 * GATES (see TATVA-MVP-EXPERIENCE/EVIDENCE/PT-07/INVESTIGATION.md): no image model is wired
 * (D-VD-02 open), no image is indexed (D-SMC-11 open; pgvector not yet enabled), so every real
 * environment answers 503 `SERVICE_UNAVAILABLE` with reason `index_not_ready` and the FR-8 words.
 * Own path and shapes: installed phones never read these.
 */

/** Accepted photo types, checked against the file's own first bytes, not only this label. */
export const VISUAL_SEARCH_MIME = ['image/jpeg', 'image/png', 'image/webp'] as const;
export const VisualSearchMime = z.enum(VISUAL_SEARCH_MIME);
export type VisualSearchMime = z.infer<typeof VisualSearchMime>;

/**
 * The decoded photo may be at most this many bytes. The phone sends at most 512 px on the long
 * edge, which is far below it; the body limit for this one route is sized from it.
 */
export const VISUAL_SEARCH_MAX_BYTES = 1_048_576;
/** At most this many results (FR-2). */
export const VISUAL_SEARCH_MAX_RESULTS = 24;
/** FR-7: per member, per minute and per day. Settings `limits.rate` may lower or raise them. */
export const VISUAL_SEARCH_PER_MINUTE = 6;
export const VISUAL_SEARCH_PER_DAY = 40;

/** A rectangle as fractions of the photo (0 to 1), so it is independent of the photo's size. */
export const VisualSearchCrop = z
  .object({
    x: z.number().min(0).max(1),
    y: z.number().min(0).max(1),
    w: z.number().gt(0).max(1),
    h: z.number().gt(0).max(1),
  })
  .strict()
  .refine((c) => c.x + c.w <= 1.000001 && c.y + c.h <= 1.000001, {
    message: 'crop must stay inside the photo',
  });
export type VisualSearchCrop = z.infer<typeof VisualSearchCrop>;

export const VisualSearchRequest = z
  .object({
    mime: VisualSearchMime,
    /** The photo, base64 (standard alphabet). Never stored, never logged. */
    image_base64: z
      .string()
      .min(16)
      // Loose on purpose: the body limit (1.5 MB) bounds it, and the route answers 413 itself
      // when the decoded photo is over VISUAL_SEARCH_MAX_BYTES.
      .max(2_000_000)
      .regex(/^[A-Za-z0-9+/]+={0,2}$/),
    crop: VisualSearchCrop.optional(),
  })
  .strict();
export type VisualSearchRequest = z.infer<typeof VisualSearchRequest>;

/** One look-alike: the idea's image and its order. A rank, never a percentage (FR-2, P8). */
export const VisualSearchHit = z
  .object({
    portfolio_image_id: z.uuid(),
    rank: z.number().int().min(1),
  })
  .strict();
export type VisualSearchHit = z.infer<typeof VisualSearchHit>;

export const VisualSearchResult = z
  .object({
    data: z.array(VisualSearchHit).max(VISUAL_SEARCH_MAX_RESULTS),
    /** The encoder that produced the query vector, for the staff view (section 9). */
    model_version: z.string(),
  })
  .strict();
export type VisualSearchResult = z.infer<typeof VisualSearchResult>;

/** The words every screen uses (SCR-13). Results are "Looks similar", never "same" or "match". */
export const VISUAL_SEARCH_COPY = {
  heading: 'Looks similar to your photo',
  not_ready: 'Visual search is still growing for this room.',
  not_ready_action: 'Search with words',
  nothing: 'No close matches. Try a cropped region or words.',
  rate_limited: 'Try again in a minute',
} as const;
