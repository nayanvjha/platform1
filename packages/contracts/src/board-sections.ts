import { BoardItemKind } from './boards';
import { ProfessionalCard } from './discovery';
import { IdeaList } from './ideas';
import { RoomType } from './portfolio';
import { PublicImage } from './refs';
import { LibraryDesign } from './studio';
import { z } from './zod';

/**
 * SMC-01: the named sections of a board, search inside one board, and what else on Tatva shares the
 * board's styles and rooms. Everything here has its own path and shape, because installed phones
 * parse `BoardItem`, `BoardCard` and `BoardDetail` strictly (D-FO-06). Sections answer 404 while
 * `smc_board_sections` is off; ideas and professionals while `smc_board_discovery` is off.
 */

const id = z.uuid();
const slug = z.string().min(1).max(80);
const SectionName = z.string().trim().min(1).max(60);

/** The most sections one board may have (PT-05 FR-7). */
export const BOARD_SECTIONS_MAX = 12;
/** Boards made before the limit was 12 keep what they have, up to this many. */
export const BOARD_SECTIONS_KEPT_MAX = 40;

export const BoardSection = z
  .object({
    id,
    name: z.string().min(1).max(60),
    /** Set when the section was made from a room of the home project. */
    room_type: RoomType.nullable(),
    /** In the board's own order. */
    item_ids: z.array(id),
  })
  .strict();
export type BoardSection = z.infer<typeof BoardSection>;

/** `GET /boards/{id}/sections`, and the answer to every change, so a screen never guesses. */
export const BoardSections = z
  .object({
    board_id: id,
    sections: z.array(BoardSection),
    /** Items in no section, shown last as "Unsorted". */
    unsorted_item_ids: z.array(id),
    /** Rooms of the board's home project that are not sections yet; 0 hides "Add room sections". */
    rooms_to_add: z.number().int().min(0),
    /**
     * The cover as a collage: the first pictures in section order, the large one first. Each names
     * its section, or null for an unsorted one. Empty when the board has no picture.
     */
    collage: z
      .array(
        z.object({ item_id: id, image: PublicImage, section_name: z.string().nullable() }).strict(),
      )
      .max(4),
  })
  .strict();
export type BoardSections = z.infer<typeof BoardSections>;

export const BoardSectionCreate = z
  .object({ name: SectionName, room_type: RoomType.optional() })
  .strict();
export type BoardSectionCreate = z.infer<typeof BoardSectionCreate>;

export const BoardSectionPatch = z
  .object({
    name: SectionName.optional(),
    /** The section's new place, counted from 0. */
    position: z.number().int().min(0).optional(),
  })
  .strict()
  .refine((b) => Object.keys(b).length > 0, { message: 'nothing to change', path: ['(root)'] });
export type BoardSectionPatch = z.infer<typeof BoardSectionPatch>;

/** Items go before `before_item_id`, which must be in the target section, else to its end. */
export const BoardItemsMove = z
  .object({
    item_ids: z
      .array(id)
      .min(1)
      .max(200)
      .refine((v) => new Set(v).size === v.length, { message: 'an item is named twice' }),
    /** Null is "Unsorted". */
    section_id: id.nullable(),
    before_item_id: id.optional(),
  })
  .strict()
  .refine((b) => !b.before_item_id || !b.item_ids.includes(b.before_item_id), {
    message: 'an item cannot go before itself',
    path: ['before_item_id'],
  });
export type BoardItemsMove = z.infer<typeof BoardItemsMove>;

/**
 * PT-04 save flow v2 (`mvx_save_v2`, with `smc_board_sections`): the section a saved idea goes into,
 * proposed from its room. `GET /boards/{id}/sections/suggest?room_type=`.
 */
export const SectionSuggestionQuery = z.object({ room_type: RoomType }).strict();
export type SectionSuggestionQuery = z.infer<typeof SectionSuggestionQuery>;

const SectionRef = z.object({ id, name: z.string().min(1).max(60) }).strict();

/**
 * The board's section for that room (made from the room, or named as it), or the name a new one
 * would take (`create_name`); both null when the board already has `BOARD_SECTIONS_MAX` sections.
 */
export const SectionSuggestion = z
  .object({ section: SectionRef.nullable(), create_name: z.string().min(1).max(60).nullable() })
  .strict();
export type SectionSuggestion = z.infer<typeof SectionSuggestion>;

/**
 * `POST /boards/{id}/sections/file-item`: puts one item of the board at the end of the room's
 * section, making the section first when the board has none for that room (PT-04 FR-4).
 */
export const FileItemInRoom = z.object({ item_id: id, room_type: RoomType }).strict();
export type FileItemInRoom = z.infer<typeof FileItemInRoom>;

export const FiledItem = z.object({ section: SectionRef, created: z.boolean() }).strict();
export type FiledItem = z.infer<typeof FiledItem>;

/** The text is in the body, never in the address, and is never logged (MVP-D-077). */
export const BoardSearchBody = z
  .object({
    q: z.string().trim().min(1).max(100).optional(),
    kinds: z.array(BoardItemKind).max(12).optional(),
    /** Null is "Unsorted". */
    section_ids: z
      .array(id.nullable())
      .max(BOARD_SECTIONS_KEPT_MAX + 1)
      .optional(),
    colour_families: z.array(slug).max(20).optional(),
    materials: z.array(slug).max(20).optional(),
  })
  .strict();
export type BoardSearchBody = z.infer<typeof BoardSearchBody>;

/** Items that match everything asked for, in board order. The screen already holds the items. */
export const BoardSearchResult = z.object({ board_id: id, item_ids: z.array(id) }).strict();
export type BoardSearchResult = z.infer<typeof BoardSearchResult>;

/** PT-06 FR-8: at most this many boards and this many items of each in one answer. */
export const BOARDS_SEARCH_MAX = 20;
export const BOARDS_SEARCH_ITEMS = 3;
/** `POST /boards/search`: every board the member may open. The text stays in the body. */
export const BoardsSearchBody = z.object({ q: z.string().trim().min(2).max(100) }).strict();
export type BoardsSearchBody = z.infer<typeof BoardsSearchBody>;

/** Where the words were found on an item. */
export const BoardMatch = z.enum(['note', 'title', 'section', 'liked']);
export type BoardMatch = z.infer<typeof BoardMatch>;

export const BoardsSearchItem = z
  .object({
    item_id: id,
    kind: BoardItemKind,
    matched: BoardMatch,
    /** What matched: the note (cut), the title, the section's name or what was liked. */
    text: z.string().min(1).max(200),
  })
  .strict();
export type BoardsSearchItem = z.infer<typeof BoardsSearchItem>;

export const BoardsSearchResult = z
  .object({
    data: z
      .array(
        z
          .object({
            board_id: id,
            board_name: z.string(),
            /** Someone else's board that the member was invited to. */
            shared: z.boolean(),
            /** The board's own name holds the words; it may then have no matching item. */
            name_matched: z.boolean(),
            total_items: z.number().int().min(0),
            items: z.array(BoardsSearchItem).max(BOARDS_SEARCH_ITEMS),
          })
          .strict(),
      )
      .max(BOARDS_SEARCH_MAX),
  })
  .strict();
export type BoardsSearchResult = z.infer<typeof BoardsSearchResult>;

export const BoardFacetView = z
  .object({
    slug,
    label: z.string().min(1).max(80),
    count: z.number().int().min(1),
    item_ids: z.array(id),
  })
  .strict();
export type BoardFacetView = z.infer<typeof BoardFacetView>;

/** What the board is about, counted by code from its own items. */
export const BoardFacets = z
  .object({
    board_id: id,
    styles: z.array(BoardFacetView),
    rooms: z.array(BoardFacetView),
    colour_families: z.array(BoardFacetView),
    materials: z.array(BoardFacetView),
  })
  .strict();
export type BoardFacets = z.infer<typeof BoardFacets>;

export const BoardIdeasQuery = z
  .object({ cursor: z.string().min(1).max(2048).optional() })
  .strict();
export type BoardIdeasQuery = z.infer<typeof BoardIdeasQuery>;

export const BoardIdeas = z
  .object({
    board_id: id,
    /** What was asked of Ideas. Both empty: the board has no style or room, so there are no ideas. */
    applied: z.object({ styles: z.array(slug), rooms: z.array(RoomType) }).strict(),
    ideas: IdeaList.shape.data,
    /** Library designs for the same rooms (they hold no style); first page only. */
    designs: z.array(LibraryDesign),
    next_cursor: z.string().nullable(),
  })
  .strict();
export type BoardIdeas = z.infer<typeof BoardIdeas>;

export const BoardProfessionals = z
  .object({
    board_id: id,
    data: z.array(
      z
        .object({
          professional: ProfessionalCard,
          /** Names of the board's styles and rooms in this person's published work; never empty. */
          reasons: z
            .object({ styles: z.array(z.string()), rooms: z.array(RoomType) })
            .strict()
            .refine((r) => r.styles.length + r.rooms.length > 0, { message: 'no reason' }),
        })
        .strict(),
    ),
    /** Always null today: a home project holds no city, so the list covers everyone on Tatva. */
    narrowed_to_city: z.string().nullable(),
  })
  .strict();
export type BoardProfessionals = z.infer<typeof BoardProfessionals>;

/** The words every screen uses, so web and phone say the same. */
export const BOARD_SECTION_WORDS = {
  unsorted: 'Unsorted',
  addRooms: 'Add room sections',
  ideasHeading: "Ideas that share this board's styles and rooms",
  noIdeas: "No ideas share this board's styles yet",
  noProfessionals: 'No verified professionals match yet',
  allPlaces: 'From everywhere on Tatva. This project has no city yet.',
} as const;
