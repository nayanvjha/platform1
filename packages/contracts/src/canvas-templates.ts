import {
  CanvasArtboard,
  CanvasElement,
  CanvasOpResult,
  CanvasFrameBrief,
  MoodboardPageSize,
} from './canvas-documents';
import { RoomType } from './portfolio';
import { z } from './zod';

const id = z.uuid();
const isoInstant = z.iso.datetime({ offset: false });
const title = z.string().trim().min(1).max(120);

/**
 * SMC-02 (TATVA-DOCS/50): board templates. A template is a canvas document of its own kind that only
 * staff make and no member route returns as a document; a member gets an independent copy of it.
 * Behind `features.smc_templates` (404 FEATURE_OFF). No answer here carries a price.
 */
export const CANVAS_TEMPLATE_CATEGORIES = [
  'living',
  'bedroom',
  'kitchen',
  'bathroom',
  'dining',
  'home_office',
  'commercial',
  'furniture',
  'lighting',
  'material_palette',
  'architecture',
  'client_presentation',
  'full_home',
] as const;
export const CanvasTemplateCategory = z.enum(CANVAS_TEMPLATE_CATEGORIES);
export type CanvasTemplateCategory = z.infer<typeof CanvasTemplateCategory>;

const named = z.object({ slug: z.string(), name: z.string() }).strict();
const card = {
  id,
  title: z.string(),
  category: CanvasTemplateCategory,
  styles: z.array(named),
  room_types: z.array(RoomType),
  /** The first page of the template, or null when it has no named page. */
  page: CanvasArtboard.nullable(),
  slot_count: z.number().int().min(0),
};

export const CanvasTemplate = z
  .object({
    ...card,
    /** Only with `board_id`: what this template shares with that board, worked out by code. */
    matches: z
      .object({ styles: z.array(z.string()), rooms: z.array(RoomType) })
      .strict()
      .optional(),
  })
  .strict();
export type CanvasTemplate = z.infer<typeof CanvasTemplate>;

/** `GET /canvas/templates`: with `board_id`, the ones closest to that board first. */
export const CanvasTemplateQuery = z
  .object({
    category: CanvasTemplateCategory.optional(),
    style: z.string().max(60).optional(),
    room: RoomType.optional(),
    board_id: id.optional(),
    page_size: MoodboardPageSize.optional(),
    /** MB-02: the id of a ready palette (`GET /canvas/palettes`): templates in those colours. */
    palette: z.string().max(60).optional(),
  })
  .strict();
export type CanvasTemplateQuery = z.infer<typeof CanvasTemplateQuery>;

export const CanvasTemplateList = z.object({ data: z.array(CanvasTemplate) }).strict();
export type CanvasTemplateList = z.infer<typeof CanvasTemplateList>;

/** One template with what it is made of, for the preview. */
export const CanvasTemplateFull = z
  .object({ template: CanvasTemplate, elements: z.array(CanvasElement) })
  .strict();
export type CanvasTemplateFull = z.infer<typeof CanvasTemplateFull>;

/** `POST /canvas/templates/{id}/apply`: a new canvas in the member's project, theirs to change. */
export const CanvasTemplateApply = z
  .object({
    title: title.optional(),
    home_project_id: id,
    /** MB-02 (`mvx_moodboard_brief`): kept on the new moodboard's first page. */
    brief: CanvasFrameBrief.optional(),
  })
  .strict();
export type CanvasTemplateApply = z.infer<typeof CanvasTemplateApply>;

/**
 * `POST /canvas/documents/{id}/fill-from-board`: which board item goes in which empty slot. Nothing is
 * written until `apply` is true.
 */
export const CanvasSlotFill = z.object({ board_id: id, apply: z.boolean() }).strict();
export type CanvasSlotFill = z.infer<typeof CanvasSlotFill>;

export const CanvasSlotFillResult = z
  .object({
    assignments: z.array(z.object({ slot_id: id, item_id: id }).strict()),
    /** Empty slots with no item of their kind on the board. */
    slots_left: z.number().int().min(0),
    /** The write, only when `apply` was true and something was placed. */
    result: CanvasOpResult.nullable(),
  })
  .strict();
export type CanvasSlotFillResult = z.infer<typeof CanvasSlotFillResult>;

// ---- staff --------------------------------------------------------------------------------------

/** What stops a template being published; worked out on every read. */
export const CANVAS_TEMPLATE_PROBLEMS = [
  'no_page',
  'no_slot',
  'element_not_allowed',
  'picture_without_licence',
] as const;

export const AdminCanvasTemplate = z
  .object({
    ...card,
    status: z.enum(['draft', 'published']),
    problems: z.array(z.enum(CANVAS_TEMPLATE_PROBLEMS)),
    published_at: isoInstant.nullable(),
    updated_at: isoInstant,
  })
  .strict();
export type AdminCanvasTemplate = z.infer<typeof AdminCanvasTemplate>;

export const AdminCanvasTemplateList = z.object({ data: z.array(AdminCanvasTemplate) }).strict();
export type AdminCanvasTemplateList = z.infer<typeof AdminCanvasTemplateList>;

export const AdminCanvasTemplateFull = z
  .object({ template: AdminCanvasTemplate, elements: z.array(CanvasElement) })
  .strict();
export type AdminCanvasTemplateFull = z.infer<typeof AdminCanvasTemplateFull>;

/**
 * `settings.canvas.template_author` (seed 220): the one member account whose canvases staff may copy
 * into templates. Null until staff set it, so no member's private canvas can ever be imported.
 */
export const CanvasTemplateAuthorSetting = z.object({ user_id: id.nullable() }).strict();
export type CanvasTemplateAuthorSetting = z.infer<typeof CanvasTemplateAuthorSetting>;

const about = {
  title,
  category: CanvasTemplateCategory,
  style_slugs: z.array(z.string().max(60)).max(9),
  room_types: z.array(RoomType).max(13),
};

/** `POST /admin/canvas/templates/import`: a frozen copy of a canvas the author account made. */
export const AdminCanvasTemplateImport = z.object({ document_id: id, ...about }).strict();
export type AdminCanvasTemplateImport = z.infer<typeof AdminCanvasTemplateImport>;

export const AdminCanvasTemplatePatch = z
  .object(about)
  .partial()
  .strict()
  .refine((b) => Object.keys(b).length > 0, { message: 'Give something to change' });
export type AdminCanvasTemplatePatch = z.infer<typeof AdminCanvasTemplatePatch>;
