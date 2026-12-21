import { Idea, IdeaList, IdeasQuery } from './ideas';
import { StudioDesign } from './studio';
import { z } from './zod';

/**
 * The one Canvas feed (Track C Part 2, D-TC-01, D-TC-09 to D-TC-11). Ideas and curated Studio
 * designs in one scroll: the Ideas feed's photos, in its published order, with a published design
 * standing in place of its own photo, so no photo appears twice. `GET /ideas` and its shapes are
 * unchanged for installed builds (D-FO-06); this route is new and answers 404 unless both
 * `features.canvas` and `features.studio` are on.
 */

const slug = z
  .string()
  .min(1)
  .max(100)
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/);

/** GET /canvas/feed: the `GET /ideas` filters plus a Studio category (D-TC-11). */
export const CanvasFeedQuery = IdeasQuery.extend({
  /** Only photos with a published design in this active Studio category. */
  studio_category: slug.optional(),
  /**
   * PT-02 (`mvx_feed_personalise`): `0` asks for the published order. Signed in with the switch on,
   * the unfiltered feed is ordered by the member's picks unless this is `0`; ignored otherwise.
   */
  personalise: z.enum(['0', '1']).optional(),
}).strict();
export type CanvasFeedQuery = z.infer<typeof CanvasFeedQuery>;

/** One tile: a plain idea, or a curated design over its idea. */
export const CanvasFeedItem = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('idea'), idea: Idea }).strict(),
  z.object({ kind: z.literal('design'), design: StudioDesign }).strict(),
]);
export type CanvasFeedItem = z.infer<typeof CanvasFeedItem>;

/** A page of the one feed; `meta` is the Ideas feed's own (thin supply, styles, preferences). */
export const CanvasFeedList = z
  .object({
    data: z.array(CanvasFeedItem),
    next_cursor: z.string().nullable(),
    meta: IdeaList.shape.meta,
  })
  .strict();
export type CanvasFeedList = z.infer<typeof CanvasFeedList>;

/**
 * PT-02 (TATVA-MVP-EXPERIENCE): "Why am I seeing this" for one tile, from the member's own picks
 * only (`GET /canvas/feed/why/{ideaId}`). At most two reasons, or "Something different". 404 while
 * `features.mvx_feed_personalise` is off.
 */
export const FeedWhyCode = z.enum(['style', 'room', 'followed', 'city', 'different']);
export type FeedWhyCode = z.infer<typeof FeedWhyCode>;

export const FeedWhy = z
  .object({
    idea_id: z.uuid(),
    /** False for a member with no picks: the feed is in the published order. */
    personalised: z.boolean(),
    reasons: z
      .array(
        z.object({ code: FeedWhyCode, value: z.string().nullable(), label: z.string() }).strict(),
      )
      .max(2),
    /** FR-9: the ordering rule in words. */
    rule: z.string(),
  })
  .strict();
export type FeedWhy = z.infer<typeof FeedWhy>;

/** PT-02 FR-4: the four "See fewer like this" answers. */
export const SeeFewerReason = z.enum([
  'not_my_style',
  'wrong_room',
  'too_expensive',
  'already_seen',
]);
export type SeeFewerReason = z.infer<typeof SeeFewerReason>;

export const SeeFewerBody = z.object({ reason: SeeFewerReason }).strict();
export type SeeFewerBody = z.infer<typeof SeeFewerBody>;

/** What a "See fewer" recorded, so the app can name it and undo it. */
export const SeeFewerResult = z
  .object({
    reason: SeeFewerReason,
    /** The style slugs or the room now seen fewer of; empty for the two that hide one tile. */
    styles: z.array(z.string()),
    room: z.string().nullable(),
    /** The tile itself is hidden from the feed (every answer hides it). */
    hidden: z.literal(true),
  })
  .strict();
export type SeeFewerResult = z.infer<typeof SeeFewerResult>;
