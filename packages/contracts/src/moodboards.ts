import { CanvasDocumentList } from './canvas-documents';
import { RoomType } from './portfolio';
import { z } from './zod';

const id = z.uuid();
const isoInstant = z.iso.datetime({ offset: false });

/**
 * MB-01 (`mvx_moodboard_entry`): one Moodboard entry. A moodboard is always a `canvas_documents` row;
 * an old board (boards v1 with a saved A4 page) that has not been turned into one yet is listed as a
 * stub beside the documents and becomes one on first open (`POST /canvas/documents/from-board`).
 */
export const MoodboardBoardStub = z
  .object({
    kind: z.literal('board_stub'),
    board_id: id,
    title: z.string(),
    room_type: RoomType.nullable(),
    /** Items on the board (its saved ideas), not only those placed on the page. */
    item_count: z.number().int().min(0),
    updated_at: isoInstant,
  })
  .strict();
export type MoodboardBoardStub = z.infer<typeof MoodboardBoardStub>;

/**
 * `GET /canvas/documents?include=boards`: the plain list plus `board_stubs`. Without `include` the
 * answer is exactly `CanvasDocumentList` (installed apps parse it strictly).
 */
export const MoodboardPreview = z
  .object({
    document_id: id,
    /** Up to four pictures on the moodboard, top first, for the card (read through the file route). */
    file_ids: z.array(id).max(4),
    /** Up to five swatch colours on it, for a card with no picture. */
    swatches: z.array(z.string().regex(/^#[0-9a-f]{6}$/i)).max(5),
    /** A picture on it was made with Tatva AI. Only for a client that names `moodboard_cards`. */
    tatva_ai: z.boolean().optional(),
  })
  .strict();
export type MoodboardPreview = z.infer<typeof MoodboardPreview>;

export const MoodboardList = CanvasDocumentList.extend({
  board_stubs: z.array(MoodboardBoardStub).optional(),
  previews: z.array(MoodboardPreview).optional(),
}).strict();
export type MoodboardList = z.infer<typeof MoodboardList>;

export const MoodboardListInclude = z.enum(['boards']).optional();
export type MoodboardListInclude = z.infer<typeof MoodboardListInclude>;

/** `POST /canvas/documents/from-board`: the board's moodboard, made once. */
export const MoodboardFromBoard = z.object({ board_id: id }).strict();
export type MoodboardFromBoard = z.infer<typeof MoodboardFromBoard>;

export const MoodboardFromBoardResult = z
  .object({
    document_id: id,
    /** False when the board had been turned into a moodboard before (a retry, another device). */
    created: z.boolean(),
    /**
     * Placements left out: `item_gone` when the item has left the board, `unavailable` when its
     * source may not be shown any more (taken down, licence ended). Empty on a repeat.
     */
    skipped: z.array(
      z
        .object({
          placement_id: z.string(),
          reason: z.enum(['item_gone', 'unavailable']),
          /** The name the board shows for it, if any. Only for a client that names `moodboard_cards`. */
          title: z.string().max(200).optional(),
        })
        .strict(),
    ),
  })
  .strict();
export type MoodboardFromBoardResult = z.infer<typeof MoodboardFromBoardResult>;

/**
 * MB-05 (`mvx_moodboard_palette`): `POST /canvas/documents/{id}/elements/{elementId}/palette`. Up to
 * five colours of one picture on the moodboard, heaviest first, near colours merged (delta E 8),
 * each named after its nearest colour family. Measured by code, never by Tatva AI.
 */
export const MoodboardPalette = z
  .object({
    colours: z
      .array(
        z
          .object({
            hex: z.string().regex(/^#[0-9a-f]{6}$/),
            weight: z.number().min(0).max(1),
            family: z.string(),
          })
          .strict(),
      )
      .max(5),
    /** `stored`: from the picture's measured colours; `measured`: read from a small copy now. */
    from: z.enum(['stored', 'measured']),
  })
  .strict();
export type MoodboardPalette = z.infer<typeof MoodboardPalette>;
