import { LibraryDesign } from './studio';
import { RoomType } from './portfolio';
import { z } from './zod';

/**
 * PT-07 "Find this look" (`mvx_visual_search`, off everywhere). A member sends one photo (the phone
 * downsizes it to at most 512 px on the long edge first) and an optional crop; the server turns it
 * into a vector and returns the library designs that look alike. The photo is read in memory and
 * never kept.
 *
 * Only content library designs whose licence allows Tatva AI features are ever indexed or returned.
 * Professionals' portfolio photos are not. Nothing is indexed anywhere, library pictures included,
 * until counsel records D-SMC-11 and the founder records D-VD-02 (the model and its licence).
 *
 * With the switch on, only the accounts in `analytics.internal_user_ids` (our own) may use it, until
 * the switch row also says `"members": true` (FR-9). Own path and shapes.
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
/** FR-8: fewer indexed images than this, for the asked room, and search says it is still growing. */
export const VISUAL_SEARCH_MIN_INDEXED = 200;
/** The longest edge of the photo a client sends (FR-1). */
export const VISUAL_SEARCH_MAX_EDGE = 512;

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
    /** The room the person is looking for; results and the FR-8 count are then that room's. */
    room: RoomType.optional(),
  })
  .strict();
export type VisualSearchRequest = z.infer<typeof VisualSearchRequest>;

/** A value a person can narrow the results by (FR-5), from the design's stored tags. */
export const VisualChip = z.object({ slug: z.string(), name: z.string() }).strict();
export type VisualChip = z.infer<typeof VisualChip>;

/**
 * One look-alike: the library design as every Studio tile draws it, its order (a rank, never a
 * percentage, FR-2 and P8) and the values the chips narrow by. Library designs carry no style, so
 * there is no style chip.
 */
export const VisualSearchHit = z
  .object({
    rank: z.number().int().min(1),
    design: LibraryDesign,
    colours: z.array(VisualChip),
    materials: z.array(VisualChip),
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

/** `GET /ideas/visual-search`: answers only to a person who may use it (404 otherwise). */
export const VisualSearchStatus = z.object({ available: z.literal(true) }).strict();
export type VisualSearchStatus = z.infer<typeof VisualSearchStatus>;

/** The chips a person has picked; an absent kind narrows nothing. */
export interface VisualChipPick {
  room?: string;
  colour?: string;
  material?: string;
}

/**
 * FR-5: the same candidate set narrowed on the device, in the server's order, so a chip needs no
 * second photo upload. Ranks stay as the server gave them.
 */
export function narrowVisualHits(
  hits: readonly VisualSearchHit[],
  pick: VisualChipPick,
): VisualSearchHit[] {
  return hits.filter(
    (h) =>
      (!pick.room || h.design.room === pick.room) &&
      (!pick.colour || h.colours.some((c) => c.slug === pick.colour)) &&
      (!pick.material || h.materials.some((m) => m.slug === pick.material)),
  );
}

/** The words every screen uses (SCR-13). Results are "Looks similar", never "same" or "match". */
export const VISUAL_SEARCH_COPY = {
  title: 'Find this look',
  heading: 'Looks similar to your photo',
  not_ready: 'Visual search is still growing for this room.',
  not_ready_action: 'Search with words',
  nothing: 'No close matches. Try a cropped region or words.',
  rate_limited: 'Try again in a minute',
  camera: 'Camera',
  gallery: 'Gallery',
  camera_denied: 'Tatva cannot use the camera. Allow it in Settings, or choose from your gallery.',
  open_settings: 'Open Settings',
  choose_area: 'Drag the box over the part you want',
  whole_photo: 'Use whole photo',
  search: 'Search',
  searching: 'Looking for similar ideas',
  offline: 'You are offline. Connect to search with a photo.',
  failed: 'That search did not work. Your photo is still here.',
  retry: 'Try again',
  save_photo: 'Save this photo to my board',
  change_photo: 'Choose another photo',
} as const;

/** "1 idea that looks similar", "24 ideas that look similar": the announcement (section 6). */
export const visualCountLine = (n: number): string =>
  n === 1 ? '1 idea that looks similar' : `${n} ideas that look similar`;

/** The crop box every client draws (FR-1): its smallest side, and one keyboard or reader step. */
export const CROP_MIN_SIDE = 0.1;
export const CROP_STEP = 0.05;
export const CROP_START: VisualSearchCrop = { x: 0.1, y: 0.1, w: 0.8, h: 0.8 };
export type CropPart = 'tl' | 'tr' | 'bl' | 'br' | 'move';

/** The box after dragging `part` by a share of the photo; it never leaves the photo. */
export function dragRect(
  r: VisualSearchCrop,
  part: CropPart,
  dx: number,
  dy: number,
): VisualSearchCrop {
  const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
  const round = (n: number) => Math.round(n * 10_000) / 10_000;
  if (part === 'move') {
    return {
      x: round(clamp(r.x + dx, 0, 1 - r.w)),
      y: round(clamp(r.y + dy, 0, 1 - r.h)),
      w: r.w,
      h: r.h,
    };
  }
  let left = r.x;
  let top = r.y;
  let right = r.x + r.w;
  let bottom = r.y + r.h;
  if (part === 'tl' || part === 'bl') left = clamp(left + dx, 0, right - CROP_MIN_SIDE);
  else right = clamp(right + dx, left + CROP_MIN_SIDE, 1);
  if (part === 'tl' || part === 'tr') top = clamp(top + dy, 0, bottom - CROP_MIN_SIDE);
  else bottom = clamp(bottom + dy, top + CROP_MIN_SIDE, 1);
  return { x: round(left), y: round(top), w: round(right - left), h: round(bottom - top) };
}
