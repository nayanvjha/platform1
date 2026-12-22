import { z } from './zod';

/**
 * MB-07 (`mvx_moodboard_notes`): `GET /canvas/documents/{id}/notes-summary`. The sticky notes and the
 * open comment threads of a moodboard in reading order (top to bottom, then left to right), one line
 * each, written by code from what people typed. Never Tatva AI. Copyable as an enquiry draft.
 */
export const MoodboardNoteLine = z
  .object({
    kind: z.enum(['note', 'comment']),
    element_id: z.uuid().nullable(),
    thread_id: z.uuid().nullable(),
    /** The item's name, or "Moodboard" for a note or comment placed on empty space. */
    name: z.string(),
    text: z.string(),
    /** The line as it reads when copied: `<name>: <text>`. */
    line: z.string(),
  })
  .strict();
export type MoodboardNoteLine = z.infer<typeof MoodboardNoteLine>;

export const MoodboardNotesSummary = z
  .object({ lines: z.array(MoodboardNoteLine).max(200) })
  .strict();
export type MoodboardNotesSummary = z.infer<typeof MoodboardNotesSummary>;
