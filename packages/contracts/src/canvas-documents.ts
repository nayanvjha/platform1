import { CropInsets } from './canvas';
import { DeclaredAi } from './provenance';
import { RoomType } from './portfolio';
import { StyleSlug } from './style-specs';
import { z } from './zod';

const isoInstant = z.iso.datetime({ offset: false });
const id = z.uuid();
const num = z.number().finite();

/**
 * G-13 (0.146.0, D-G-05 Option A, 09_CANVAS, API_PLAN section 5): Creative Canvas documents. Every
 * element is a row; writes are batches of ops against the document's version, merged field by field
 * (409 `CANVAS_VERSION_CONFLICT` only for the same field of the same element). Behind
 * `features.canvas_web` (404 FEATURE_OFF) and `projectAccess` (view to read, edit to write).
 */
export const CANVAS_ELEMENT_TYPES = [
  'image',
  'text',
  'shape',
  'line',
  'frame',
  'group',
  'sticky',
  'swatch',
  'product',
  'plan_snapshot',
  'video',
] as const;
export const CanvasElementType = z.enum(CANVAS_ELEMENT_TYPES);
export type CanvasElementType = z.infer<typeof CanvasElementType>;

/** Token names only: colours come from the design tokens, never free hex in props. */
export const CanvasColour = z.enum([
  'ink',
  'muted',
  'accent',
  'sage',
  'clay',
  'sand',
  'sky',
  'rose',
  'white',
  'none',
]);
/** MB-05: a fill is a named canvas colour, or the hex a recolour took from a palette. */
export const CanvasFill = z.union([CanvasColour, z.string().regex(/^#[0-9a-f]{6}$/)]);
export type CanvasFill = z.infer<typeof CanvasFill>;
const text = (max: number) => z.string().max(max);

/** G-14: where an imported element came from (for credit, Edit in Studio and the live rights re-check). */
export const CanvasSourceRef = z
  .object({
    kind: z.enum([
      'upload',
      'project_asset',
      'collection_item',
      'redesign_version',
      'board_item',
      'catalogue_product',
      'plan',
      // MB-03: a colour of the catalogue.
      'catalogue_finish',
      // MB-03: a Tatva AI picture made from this board's brief (its run output).
      'ai_output',
    ]),
    id,
    project_id: id.optional(),
    /** MB-03 (`mvx_moodboard_imports`): what it was called where it came from. */
    title: text(120).optional(),
  })
  .strict();
export type CanvasSourceRef = z.infer<typeof CanvasSourceRef>;

/** G-14 (002 spec 2.2): the four match labels a product card from a design carries. Never a price. */
export const CanvasMatchLabel = z.enum(['exact', 'similar', 'ai_approximation', 'custom_concept']);
export type CanvasMatchLabel = z.infer<typeof CanvasMatchLabel>;

/**
 * Scenario 2 W2.03: the marker on a Tatva AI room picture and its frame. The server writes it from the
 * run's own facts on import and checks it on every create and change (a client cannot set, change or
 * clear it); the editor renders it with the Tatva AI concept label and the Level 1 badge.
 */
export const CanvasGenerated = z
  .object({
    ai_run_output_id: id,
    run_id: id,
    brief_run_id: id,
    brief_version: z.number().int().min(1),
    element_ids: z.array(id).max(50),
    copied_reference: z.boolean(),
  })
  .strict();
export type CanvasGenerated = z.infer<typeof CanvasGenerated>;

/** SMC-02: named page sizes for a frame (`ARTBOARD_PRESETS` in `@tatva/core` holds the sizes). */
export const CANVAS_ARTBOARD_PRESETS = [
  'r16x9',
  'a4',
  'a3',
  'square',
  'r4x5',
  'r2x3',
  'r9x16',
  'cm_25x20',
  'custom',
] as const;
/** SMC-02: a frame that is a page. Kept only while `smc_templates` is on. */
export const CanvasArtboard = z
  .object({
    preset: z.enum(CANVAS_ARTBOARD_PRESETS),
    width_mm: z.number().min(50).max(2000),
    height_mm: z.number().min(50).max(2000),
  })
  .strict();
export type CanvasArtboard = z.infer<typeof CanvasArtboard>;

/** MB-02: the three page shapes a moodboard starts from. */
export const MoodboardPageSize = z.enum(['4_3', 'a4', '9_16']);
export type MoodboardPageSize = z.infer<typeof MoodboardPageSize>;
/** MB-02: the starting brief kept on the first page. Private: a shared link never carries it. */
export const CanvasFrameBrief = z
  .object({
    room: RoomType.optional(),
    style: StyleSlug.optional(),
    palette: z
      .array(z.string().regex(/^#[0-9a-f]{6}$/i))
      .max(6)
      .optional(),
  })
  .strict();
export type CanvasFrameBrief = z.infer<typeof CanvasFrameBrief>;

/** SMC-02: what a place in a template waits for. */
export const CANVAS_SLOT_HINTS = [
  'image',
  'product',
  'colour_swatch',
  'material_swatch',
  'text',
  'plan_snapshot',
] as const;
export const CanvasSlot = z
  .object({
    kind_hint: z.enum(CANVAS_SLOT_HINTS),
    text_role: z.enum(['heading', 'body', 'caption']).optional(),
    order: z.number().int().min(0).max(500),
    /** True while what is in the slot only stands in for the member's own. */
    placeholder: z.boolean().optional(),
  })
  .strict();
export type CanvasSlot = z.infer<typeof CanvasSlot>;

/** SMC-04: the picture turned over (its words, marks and credit are not). */
const mirrored = { flip_x: z.boolean().optional(), flip_y: z.boolean().optional() };
/** SMC-04: 0 to 1. The "Made with Tatva AI" mark and the credit always stay solid. */
const fading = { opacity: z.number().min(0).max(1).optional() };

/** MB-08, MB-09: taken from a Tatva AI suggestion. An edit cannot clear it; every output labels it. */
const suggested = { suggested: z.literal('tatva_ai').optional() };

/** Props per element type (validated by the API; stored as `props` jsonb, 16 KB at most). */
export const CANVAS_PROPS = {
  image: z
    .object({
      file_id: id.nullable().optional(),
      alt: text(300).optional(),
      /** SMC-04: shares of the picture cut from each side; the file is never changed. */
      crop: CropInsets.nullable().optional(),
      ...mirrored,
      ...fading,
      made_with_ai: z.boolean().optional(),
      board_item_id: id.optional(),
      caption: z.boolean().optional(),
      status: z.enum(['uploading', 'ready', 'failed']).optional(),
      failure: text(120).optional(),
      credit: text(300).optional(),
      credit_locked: z.boolean().optional(),
      source: CanvasSourceRef.optional(),
      ...suggested,
      generated: CanvasGenerated.optional(),
    })
    .strict(),
  text: z
    .object({
      text: text(5000),
      font: z.enum(['body', 'display', 'mono']).optional(),
      size: z.string().max(8).optional(),
      colour: z.string().max(16).optional(),
      align: z.enum(['left', 'centre', 'center', 'right']).optional(),
      ...fading,
    })
    .strict(),
  shape: z
    .object({
      shape: z.enum(['rectangle', 'ellipse']),
      fill: CanvasFill.optional(),
      stroke: CanvasColour.optional(),
      stroke_width: z.number().min(0).max(32).optional(),
      ...fading,
    })
    .strict(),
  line: z
    .object({
      points: z.array(num).min(4).max(400),
      arrow: z.boolean().optional(),
      stroke: CanvasColour.optional(),
      stroke_width: z.number().min(0).max(32).optional(),
    })
    .strict(),
  frame: z
    .object({
      name: text(120).optional(),
      clip: z.boolean().optional(),
      fill: CanvasFill.optional(),
      generated: CanvasGenerated.optional(),
      artboard: CanvasArtboard.optional(),
      brief: CanvasFrameBrief.optional(),
      slot: CanvasSlot.optional(),
    })
    .strict(),
  /** `callout_for` (MB-07): this group is a note with a line to that item. */
  group: z.object({ name: text(120).optional(), callout_for: id.optional() }).strict(),
  sticky: z
    .object({
      text: text(2000),
      colour: CanvasColour.optional(),
      source: CanvasSourceRef.optional(),
    })
    .strict(),
  swatch: z
    .object({
      name: text(120),
      hex: z.string().regex(/^#[0-9a-f]{6}$/i),
      family: text(60).optional(),
      ...suggested,
      finish_id: id.optional(),
      source: CanvasSourceRef.optional(),
      /** MB-05: the real finish this colour stands for. Its colour is a sample, never a paint match. */
      finish: z
        .object({
          finish_id: text(60),
          name: text(80),
          family: text(60),
          surface: z.enum(['floor', 'wall', 'ceiling', 'furniture']),
        })
        .strict()
        .optional(),
      ...fading,
    })
    .strict(),
  product: z
    .object({
      product_id: id.optional(),
      file_id: id.nullable().optional(),
      board_item_id: id.optional(),
      /** SMC-04: shares of the picture cut from each side; the file is never changed. */
      crop: CropInsets.nullable().optional(),
      ...mirrored,
      ...fading,
      caption: z.boolean().optional(),
      name: text(120).optional(),
      /** G-14 gap: the maker's name, shown under the product name. */
      maker: text(120).optional(),
      size_line: text(120).optional(),
      /** MB-06: the chosen size variant of the product (only set by the variant route). */
      variant_id: id.optional(),
      /** MB-06: the finish of that size the person chose, in words ("Walnut"). */
      finish: text(60).optional(),
      /** MB-06: a room tag the person gave, for the list of what is on the moodboard. */
      room: text(60).optional(),
      match: CanvasMatchLabel.optional(),
      ...suggested,
      from: z.enum(['design', 'catalogue']).optional(),
      source: CanvasSourceRef.optional(),
    })
    .strict(),
  plan_snapshot: z
    .object({
      plan_id: id,
      version: z.number().int().min(0),
      file_id: id.optional(),
      title: text(120).optional(),
      source: CanvasSourceRef.optional(),
    })
    .strict(),
  video: z.object({ video_job_id: id }).strict(),
} as const;

const box = {
  x: num,
  y: num,
  w: z.number().min(0).max(1_000_000),
  h: z.number().min(0).max(1_000_000),
  rotation: z.number().min(-360).max(360),
};

export const CanvasElement = z
  .object({
    id,
    type: CanvasElementType,
    parent_id: id.nullable(),
    z: num,
    ...box,
    props: z.record(z.string(), z.unknown()),
    locked: z.boolean(),
    /** Hidden layer: not drawn, left out of exports and the shared viewer. Sent only when true. */
    hidden: z.boolean().optional(),
    version: z.number().int().min(1),
    file_id: id.nullable(),
  })
  .strict();
export type CanvasElement = z.infer<typeof CanvasElement>;

export const CanvasDocument = z
  .object({
    id,
    project_id: id.nullable(),
    title: z.string(),
    kind: z.enum(['infinite', 'board_a4']),
    source_board_id: id.nullable(),
    version: z.number().int().min(1),
    role: z.enum(['owner', 'editor', 'commenter', 'viewer']),
    element_count: z.number().int().min(0),
    updated_at: isoInstant,
  })
  .strict();
export type CanvasDocument = z.infer<typeof CanvasDocument>;

/**
 * G-14 gap: product cards whose source changed after they were placed. `product_retired`: the
 * product left the catalogue ("No longer listed"); `picture_withdrawn`: the maker withdrew the
 * picture's permission ("Picture no longer available"). Worked out on every read; never stored.
 */
export const CanvasElementNotice = z
  .object({
    element_id: id,
    /** `source_removed` (MB-03) goes only to a client that sends `source_removed`; the item stays. */
    reason: z.enum(['product_retired', 'picture_withdrawn', 'source_removed']),
  })
  .strict();
export type CanvasElementNotice = z.infer<typeof CanvasElementNotice>;

export const CanvasDocumentFull = z
  .object({
    document: CanvasDocument,
    elements: z.array(CanvasElement),
    notices: z.array(CanvasElementNotice).optional(),
    /** SMC-07 C: the pictures on this canvas whose own file says AI was used. */
    declared_ai: z.array(z.object({ file_id: id, value: DeclaredAi }).strict()).optional(),
  })
  .strict();
export type CanvasDocumentFull = z.infer<typeof CanvasDocumentFull>;

export const CanvasDocumentList = z.object({ data: z.array(CanvasDocument) }).strict();
export type CanvasDocumentList = z.infer<typeof CanvasDocumentList>;

/**
 * MB-02 (`mvx_moodboard_brief`): a starting brief for a new moodboard. The server writes a removable
 * label ("Living room, Japandi") and a row of swatches from the colour story, so web and phone agree.
 * Ignored while the switch is off. Room values are the board rooms; styles are the 15 style slugs.
 */
export const CanvasStartBrief = z
  .object({
    room: RoomType.optional(),
    style: StyleSlug.optional(),
    /** The colour story, up to 6 colours; absent with a style, the style's swatch colours. */
    palette: z
      .array(z.string().regex(/^#[0-9a-f]{6}$/i))
      .max(6)
      .optional(),
    /** A page of this shape with the label and colours on it; absent, an open canvas. */
    page_size: MoodboardPageSize.optional(),
  })
  .strict();
export type CanvasStartBrief = z.infer<typeof CanvasStartBrief>;

/** W0.03: every new canvas belongs to a home project (the client defaults to the current one). */
export const CanvasDocumentCreate = z
  .object({
    title: z.string().trim().min(1).max(120),
    home_project_id: id,
    brief: CanvasStartBrief.optional(),
  })
  .strict();
export type CanvasDocumentCreate = z.infer<typeof CanvasDocumentCreate>;

/**
 * `PATCH /canvas/documents/{id}`: rename, and (Scenario 2 W2.01) move into a home project. Moving
 * needs the canvas owner who may edit the project; a project member without that gets 403.
 */
export const CanvasDocumentPatch = z
  .object({
    title: z.string().trim().min(1).max(120).optional(),
    home_project_id: id.optional(),
  })
  .strict()
  .refine((b) => b.title !== undefined || b.home_project_id !== undefined, {
    message: 'Give a title or a home project',
  });
export type CanvasDocumentPatch = z.infer<typeof CanvasDocumentPatch>;

export const CanvasElementCreate = z
  .object({
    id,
    type: CanvasElementType,
    parent_id: id.nullable(),
    z: num,
    ...box,
    props: z.record(z.string(), z.unknown()),
    locked: z.boolean(),
    hidden: z.boolean().optional(),
  })
  .strict();
export type CanvasElementCreate = z.infer<typeof CanvasElementCreate>;

export const CanvasOp = z.discriminatedUnion('op', [
  z.object({ op: z.literal('create'), element: CanvasElementCreate }).strict(),
  z
    .object({
      op: z.literal('update'),
      id,
      fields: z
        .object({
          parent_id: id.nullable(),
          z: num,
          ...box,
          props: z.record(z.string(), z.unknown()),
          locked: z.boolean(),
          hidden: z.boolean(),
        })
        .partial()
        .strict()
        .refine((f) => Object.keys(f).length > 0, 'no_fields'),
    })
    .strict(),
  z.object({ op: z.literal('delete'), id }).strict(),
  z.object({ op: z.literal('reorder'), id, z: num }).strict(),
]);
export type CanvasOp = z.infer<typeof CanvasOp>;

/** `POST /canvas/documents/{id}/ops`: a batch against the version the client last saw. */
export const CanvasOpBatch = z
  .object({ base_version: z.number().int().min(1), ops: z.array(CanvasOp).min(1).max(500) })
  .strict();
export type CanvasOpBatch = z.infer<typeof CanvasOpBatch>;

export const CanvasOpResult = z
  .object({
    version: z.number().int().min(1),
    merged: z.boolean(),
    elements: z.array(CanvasElement),
  })
  .strict();
export type CanvasOpResult = z.infer<typeof CanvasOpResult>;

/** `POST /canvas/documents/{id}/import`: an uploaded file or a project asset becomes an image element. */
export const CanvasImport = z.discriminatedUnion('source', [
  z
    .object({
      source: z.literal('file'),
      file_id: id,
      x: num,
      y: num,
      parent_id: id.nullable().optional(),
    })
    .strict(),
  z
    .object({
      source: z.literal('project_asset'),
      asset_id: id,
      x: num,
      y: num,
      parent_id: id.nullable().optional(),
    })
    .strict(),
  // G-14 (`features.canvas_interior_tools`): the rest of the import panel.
  z
    .object({
      source: z.literal('collection_item'),
      item_id: id,
      x: num,
      y: num,
      parent_id: id.nullable().optional(),
    })
    .strict(),
  z
    .object({
      source: z.literal('redesign_version'),
      version_id: id,
      x: num,
      y: num,
      parent_id: id.nullable().optional(),
    })
    .strict(),
  z
    .object({
      source: z.literal('board_item'),
      item_id: id,
      x: num,
      y: num,
      parent_id: id.nullable().optional(),
    })
    .strict(),
  z
    .object({
      source: z.literal('catalogue_product'),
      product_id: id,
      match: CanvasMatchLabel.optional(),
      x: num,
      y: num,
      parent_id: id.nullable().optional(),
    })
    .strict(),
  z
    .object({
      source: z.literal('catalogue_finish'),
      finish_id: id,
      x: num,
      y: num,
      parent_id: id.nullable().optional(),
    })
    .strict(),
  z
    .object({
      source: z.literal('plan_snapshot'),
      plan_id: id,
      file_id: id,
      x: num,
      y: num,
      parent_id: id.nullable().optional(),
    })
    .strict(),
  // Scenario 2 W2.03: a Tatva AI room picture from this canvas's board brief, placed in a new frame.
  z
    .object({
      source: z.literal('ai_output'),
      output_id: id,
      x: num,
      y: num,
      parent_id: id.nullable().optional(),
    })
    .strict(),
  z
    .object({
      source: z.literal('palette'),
      file_id: id,
      x: num,
      y: num,
      parent_id: id.nullable().optional(),
    })
    .strict(),
]);

/** G-14: the import panel's lists (one page of each source the caller may use). */
export const CanvasImportCandidate = z
  .object({
    source: z.enum([
      'collection_item',
      'redesign_version',
      'board_item',
      'catalogue_product',
      'catalogue_finish',
      'plan',
      'project_asset',
      'upload',
    ]),
    id,
    title: z.string(),
    file_id: id.nullable(),
    hex: z.string().nullable(),
    credit: z.string().nullable(),
    made_with_ai: z.boolean(),
  })
  .strict();
export type CanvasImportCandidate = z.infer<typeof CanvasImportCandidate>;
/** MB-03: `GET /canvas/documents/{id}/import-candidates/{source}/{itemId}/thumb`: what has a picture. */
export const CanvasCandidateSource = z.enum([
  'collection_item',
  'redesign_version',
  'board_item',
  'catalogue_product',
  'project_asset',
  'upload',
]);
export type CanvasCandidateSource = z.infer<typeof CanvasCandidateSource>;
/** G-14: `GET /canvas/documents/{id}/files/{fileId}?variant=`. */
export const CanvasFileVariant = z.enum(['display', 'thumb']).default('display');
export type CanvasFileVariant = z.infer<typeof CanvasFileVariant>;
/** MB-03: words to look for on the saved and product tabs; other tabs ignore them. */
export const CanvasImportSearch = z.string().trim().max(80).optional();
/** MB-08: on the saved tab, this room's saves first and the newest first; other tabs ignore it. */
export const CanvasImportRoom = RoomType.optional();
export const CanvasImportTab = z.enum([
  'collections',
  'studio',
  'uploads',
  'catalogue',
  'plans',
  'project_assets',
  'boards',
]);
export type CanvasImportTab = z.infer<typeof CanvasImportTab>;
export const CanvasImportList = z
  .object({ tab: CanvasImportTab, data: z.array(CanvasImportCandidate) })
  .strict();
export type CanvasImportList = z.infer<typeof CanvasImportList>;
export type CanvasImport = z.infer<typeof CanvasImport>;

/** `canvas.limits` (seed 075, targets): elements per document, ops per batch, props bytes. */
export const CanvasLimitsSetting = z
  .object({
    elements_per_document: z.number().int().min(10).max(100_000),
    ops_per_batch: z.number().int().min(1).max(500),
    props_bytes: z.number().int().min(256).max(16_384),
  })
  .strict();
export type CanvasLimitsSetting = z.infer<typeof CanvasLimitsSetting>;
