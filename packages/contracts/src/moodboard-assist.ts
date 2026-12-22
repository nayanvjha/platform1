import { RoomType } from './portfolio';
import { z } from './zod';

const id = z.uuid();
const hex = z.string().regex(/^#[0-9a-f]{6}$/);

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

export const MoodboardAssistApplyBody = z
  .object({ direction: z.number().int().min(0).max(2), base_version: z.number().int().min(1) })
  .strict();
export type MoodboardAssistApplyBody = z.infer<typeof MoodboardAssistApplyBody>;
