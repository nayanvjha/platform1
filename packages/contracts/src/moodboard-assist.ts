import { RoomType } from './portfolio';
import { z } from './zod';

const id = z.uuid();
const hex = z.string().regex(/^#[0-9a-f]{6}$/);

/** The colours a person can ask to leave out; code drops a suggested colour close to one of them. */
export const ASSIST_AVOID_COLOURS = [
  { hex: '#b3261e', name: 'Red' },
  { hex: '#e07b39', name: 'Orange' },
  { hex: '#e3b505', name: 'Yellow' },
  { hex: '#3f7d4e', name: 'Green' },
  { hex: '#2f5d9b', name: 'Blue' },
  { hex: '#7a4a91', name: 'Purple' },
  { hex: '#e39bb0', name: 'Pink' },
  { hex: '#8a8a8a', name: 'Grey' },
  { hex: '#1c1c1c', name: 'Black' },
] as const;

/**
 * MB-08 (`mvx_moodboard_assist`): "Suggest with Tatva AI" on a moodboard. The person edits a short
 * brief and picks up to 12 saves; Tatva AI proposes colours, materials and furniture directions
 * (words and colour values only, the existing moodboard capability); code picks the items.
 */
export const MoodboardAssistBody = z
  .object({
    brief: z
      .object({
        room: RoomType,
        style: z.string().trim().max(60).optional(),
        avoid_colours: z.array(hex).max(5).optional(),
        note: z.string().trim().max(200).optional(),
      })
      .strict(),
    /** Board item ids of the person's own saves; at most 12. */
    save_item_ids: z.array(id).max(12).default([]),
  })
  .strict();
export type MoodboardAssistBody = z.infer<typeof MoodboardAssistBody>;

export const MoodboardAssistStarted = z.object({ run_id: id }).strict();
export type MoodboardAssistStarted = z.infer<typeof MoodboardAssistStarted>;

export const MoodboardAssistDirection = z
  .object({
    name: z.string(),
    palette: z
      .array(z.object({ hex, name: z.string() }).strict())
      .min(1)
      .max(6),
    materials: z.array(z.string()).max(5),
    furniture: z.array(z.string()).max(4),
    /** Written by code from the brief words, never by the model. */
    why: z.string(),
    picks: z
      .object({
        saves: z.array(id).max(6),
        products: z.array(id).max(4),
      })
      .strict(),
  })
  .strict();
export type MoodboardAssistDirection = z.infer<typeof MoodboardAssistDirection>;

export const MoodboardAssistState = z
  .object({
    run_id: id,
    /** What was asked, so the sheet opens again as it was. */
    brief: MoodboardAssistBody.shape.brief,
    status: z.enum(['working', 'done', 'failed', 'blocked']),
    /** The honest line for the status; on failure it says nothing was used. */
    message: z.string(),
    notice: z.literal(
      'Suggestions only. Colours and picks come from your saves and the Tatva catalogue.',
    ),
    directions: z.array(MoodboardAssistDirection).max(3),
    applied_direction: z.number().int().min(0).max(2).nullable(),
  })
  .strict();
export type MoodboardAssistState = z.infer<typeof MoodboardAssistState>;

/** `GET /canvas/documents/{id}/assist`: the person's own last run here, for a day; no new run. */
export const MoodboardAssistLatest = z.object({ run: MoodboardAssistState.nullable() }).strict();
export type MoodboardAssistLatest = z.infer<typeof MoodboardAssistLatest>;

/** What a direction would add, in canvas units from its own top left corner. Nothing is written. */
export const MoodboardAssistPreview = z
  .object({
    items: z.array(
      z
        .object({
          x: z.number(),
          y: z.number(),
          w: z.number(),
          h: z.number(),
          name: z.string(),
          hex: z.string().nullable(),
          /** A short private address of a small picture. */
          picture_url: z.string().nullable(),
        })
        .strict(),
    ),
  })
  .strict();
export type MoodboardAssistPreview = z.infer<typeof MoodboardAssistPreview>;

export const MoodboardAssistApplyBody = z
  .object({ direction: z.number().int().min(0).max(2), base_version: z.number().int().min(1) })
  .strict();
export type MoodboardAssistApplyBody = z.infer<typeof MoodboardAssistApplyBody>;
