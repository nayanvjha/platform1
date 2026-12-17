import { z } from 'zod';
import { AiRunErrorCode, AiRunStatus } from './ai';
import { DesignSceneAny } from './design';

/**
 * Room to real (RR): a Tatva AI visual idea of a designed room. Code controls the geometry, Claude
 * the design choices, Gemini the realism. A run carries a frozen copy of the stored room; the worker
 * draws it exactly (`@tatva/design` render), asks for design direction from closed lists, asks the
 * image model to make that drawing look real, and then measures the picture against the drawing. The
 * picture is never a source of sizes: the room's own 3D model is. One `plan_render` run through J-30
 * with `params.kind = 'room_visual'`; behind the `room_visualise` switch (404 while off).
 */
export const ROOM_VISUAL_KIND = 'room_visual';
export const ROOM_VISUAL_LABEL = 'Tatva AI visual idea';
/** The `plan_render` row with the fixed words, and the two Claude rows (seed 210). */
export const ROOM_VISUAL_PROMPT_VERSION = 'room.v1';
export const ROOM_DIRECTION_PROMPT_VERSION = 'room.v1';
export const ROOM_VISUAL_CHECK_PROMPT_VERSION = 'room.v1';
export const ROOM_CHANGE_PROMPT_VERSION = 'change.v1';
/** The exact drawing sent to the image model (3:2). */
export const ROOM_VISUAL_SIZE = { width_px: 1536, height_px: 1024 } as const;
/** Bumped when the drawing or the words change, so an old picture is not replayed as the same. */
export const ROOM_VISUAL_ENGINE = 'room-visual@1';
/** Pictures made for one request at most: the first and one correction. */
export const ROOM_VISUAL_MAX_PICTURES = 2;
/**
 * Picture calls one request can be charged for at most: each picture may time out once and be asked
 * for again, and the first call may still be charged. The API holds this much before the run starts.
 */
export const ROOM_VISUAL_MAX_PAID_CALLS = ROOM_VISUAL_MAX_PICTURES * 2;

const hex64 = z.string().regex(/^[0-9a-f]{64}$/);
const line = (max: number) => z.string().trim().min(1).max(max);

export const RoomCameraId = z.enum([
  'door',
  'top_left',
  'top_right',
  'bottom_left',
  'bottom_right',
  'above',
  'free',
]);
export type RoomCameraId = z.infer<typeof RoomCameraId>;

const v3 = z.tuple([z.number(), z.number(), z.number()]);
/** Millimetres: x east, y south, z up from the floor. */
export const RoomCameraView = z
  .object({
    id: RoomCameraId,
    label: line(60),
    eye: v3,
    target: v3,
    fov_deg: z.number().min(10).max(120),
  })
  .strict();
export type RoomCameraView = z.infer<typeof RoomCameraView>;

export const RoomLight = z.enum(['daylight', 'evening', 'warm_indirect', 'soft_overcast']);
export type RoomLight = z.infer<typeof RoomLight>;
export const ROOM_LIGHT_LABEL: Record<RoomLight, string> = {
  daylight: 'Daylight',
  evening: 'Evening',
  warm_indirect: 'Warm, indirect',
  soft_overcast: 'Soft, cloudy day',
};

/** The stages a person sees, in order (`ai_runs.progress.stage`). */
export const ROOM_VISUAL_STAGES = [
  'understanding',
  'measuring',
  'building',
  'styling',
  'generating',
  'checking',
] as const;
export type RoomVisualStage = (typeof ROOM_VISUAL_STAGES)[number];
export const ROOM_VISUAL_STAGE_LABEL: Record<RoomVisualStage, string> = {
  understanding: 'Understanding your room',
  measuring: 'Validating measurements',
  building: 'Building your 3D space',
  styling: 'Applying your design preferences',
  generating: 'Generating realistic visualisation',
  checking: 'Checking layout consistency',
};

export const RoomVisualRequest = z
  .object({
    /** The saved version the picture is of; or the version a layout card was made from. */
    version: z.number().int().min(1),
    /**
     * A layout from Talk it through that is not saved yet. The room itself (size, doors, windows,
     * structure) must be the saved room's; only pieces, finishes and ceiling may differ.
     */
    layout: DesignSceneAny.optional(),
    /** Left out: the view that shows most of the room. */
    camera: RoomCameraView.optional(),
    /** Left out: Tatva AI chooses. */
    light: RoomLight.optional(),
    /** "Regenerate": make a new picture even though nothing changed. */
    again: z.boolean().default(false),
  })
  .strict();
export type RoomVisualRequest = z.infer<typeof RoomVisualRequest>;

/** One material choice. `applied` is true only where the room had none recorded. */
export const RoomMaterialChoice = z
  .object({
    /** A piece id, or `floor`, `wall`, `ceiling`. */
    target: line(80),
    target_label: line(80),
    material_id: line(60),
    material_label: line(80),
    why: z.string().max(200),
    applied: z.boolean(),
  })
  .strict();
export type RoomMaterialChoice = z.infer<typeof RoomMaterialChoice>;

export const RoomDirection = z
  .object({
    /** `code` when Tatva AI could not answer and Tatva's fixed choices were used. */
    source: z.enum(['tatva_ai', 'code']),
    title: line(80),
    summary: line(400),
    light: RoomLight,
    light_why: z.string().max(200),
    materials: z.array(RoomMaterialChoice).max(40),
    concerns: z.array(line(240)).max(6),
    camera_id: RoomCameraId.nullable(),
    camera_why: z.string().max(200),
  })
  .strict();
export type RoomDirection = z.infer<typeof RoomDirection>;

/** What Claude answers for a direction (checked again by code against the room's own lists). */
export const RoomDirectionAnswer = z
  .object({
    title: line(80),
    summary: line(400),
    light: RoomLight,
    light_why: z.string().max(200),
    materials: z
      .array(
        z.object({ target: line(80), material_id: line(60), why: z.string().max(200) }).strict(),
      )
      .max(40),
    concerns: z.array(line(240)).max(6),
    camera_id: RoomCameraId.nullable(),
    camera_why: z.string().max(200),
  })
  .strict();
export type RoomDirectionAnswer = z.infer<typeof RoomDirectionAnswer>;

/** `ai_runs.params.source` of a room picture: everything the worker needs, frozen. */
export const RoomVisualSource = z
  .object({
    engine: line(40),
    design_id: z.uuid(),
    version: z.number().int().min(1),
    /** True for a layout card that was not the saved room when it was asked for. */
    unsaved: z.boolean(),
    scene_hash: hex64,
    scene: DesignSceneAny,
    camera: RoomCameraView,
    light: RoomLight.nullable(),
    /** Same room, view, light and engine: the same key, so a repeat is free. */
    visual_key: hex64,
    /** Finishes chosen earlier for surfaces with none recorded, so every view shows the same room. */
    carried: z.record(z.string().max(80), z.string().max(60)),
    direction: RoomDirection.nullable(),
  })
  .strict();
export type RoomVisualSource = z.infer<typeof RoomVisualSource>;

export const RoomPartState = z.enum([
  'in_place',
  'moved',
  'missing',
  'changed',
  'unclear',
  'out_of_view',
]);
export type RoomPartState = z.infer<typeof RoomPartState>;

/** One door, window or piece, as measured in the picture. */
export const RoomPartCheck = z
  .object({
    id: line(80),
    label: line(80),
    kind: z.enum(['door', 'window', 'piece']),
    state: RoomPartState,
    /** Share of its outline found where it should be, by code; null when too little shows. */
    outline_match: z.number().min(0).max(1).nullable(),
    /** The same share for an outline put in the wrong place: the score by chance. */
    chance_match: z.number().min(0).max(1).nullable(),
    /** How far its outline fits better elsewhere, as a share of the picture's width. */
    shift: z.number().min(0).max(1).nullable(),
    seen_by: z.enum(['code', 'tatva_ai', 'both']),
    note: z.string().max(200),
  })
  .strict();
export type RoomPartCheck = z.infer<typeof RoomPartCheck>;

export const RoomVisualVerdict = z.enum(['close', 'loose', 'not_checked']);
export type RoomVisualVerdict = z.infer<typeof RoomVisualVerdict>;

export const RoomVisualChecks = z
  .object({
    method: line(40),
    verdict: RoomVisualVerdict,
    /** The exact drawing reached the image model. */
    render_delivered: z.boolean(),
    /** Walls, corners and ceiling lines. */
    structure: z
      .object({
        state: z.enum(['in_place', 'changed', 'unclear']),
        outline_match: z.number().min(0).max(1).nullable(),
        chance_match: z.number().min(0).max(1).nullable(),
        note: z.string().max(200),
      })
      .strict(),
    parts: z.array(RoomPartCheck).max(80),
    /** Things in the picture that are not in the room. */
    extras: z.array(line(160)).max(12),
    materials: z.array(line(200)).max(12),
    /** Whether Tatva AI's own look at the picture ran, beside the measuring by code. */
    looked: z.boolean(),
    /** Pictures made for this run, the first included. */
    pictures: z.number().int().min(1).max(5),
  })
  .strict();
export type RoomVisualChecks = z.infer<typeof RoomVisualChecks>;

/** What Claude answers when it compares the picture with the exact drawing. */
export const RoomVisualLook = z
  .object({
    same_camera: z.boolean(),
    walls_same: z.boolean(),
    walls_note: z.string().max(200),
    parts: z
      .array(
        z
          .object({
            id: line(80),
            state: z.enum(['in_place', 'moved', 'missing', 'changed', 'out_of_view']),
            note: z.string().max(200),
          })
          .strict(),
      )
      .max(80),
    extras: z.array(line(160)).max(12),
    materials_wrong: z.array(line(200)).max(12),
  })
  .strict();
export type RoomVisualLook = z.infer<typeof RoomVisualLook>;

/** `ai_run_outputs.checks` of a room picture. */
export const RoomVisualOutputChecks = z
  .object({
    room_visual: RoomVisualChecks,
    reference_file_id: z.uuid().nullable(),
  })
  .strict();
export type RoomVisualOutputChecks = z.infer<typeof RoomVisualOutputChecks>;

export const RoomVisualItem = z
  .object({
    run_id: z.uuid(),
    status: AiRunStatus,
    error_code: AiRunErrorCode.nullable(),
    stage: z.enum(ROOM_VISUAL_STAGES).nullable(),
    created_at: z.string(),
    version: z.number().int().min(1),
    unsaved: z.boolean(),
    camera: RoomCameraView,
    light: RoomLight.nullable(),
    label: z.literal(ROOM_VISUAL_LABEL),
    output_id: z.uuid().nullable(),
    /** The picture and the exact drawing it was made from; private files. */
    file_id: z.uuid().nullable(),
    reference_file_id: z.uuid().nullable(),
    direction: RoomDirection.nullable(),
    checks: RoomVisualChecks.nullable(),
    /** Sizes that are estimates or assumptions in this room, in plain words. */
    assumptions: z.array(line(200)).max(12),
    /** Kept by the member, so it is not cleared after the usual time. */
    saved: z.boolean(),
    /** False when the saved room has changed since. */
    current: z.boolean(),
  })
  .strict();
export type RoomVisualItem = z.infer<typeof RoomVisualItem>;

export const RoomVisualList = z
  .object({
    version: z.number().int().min(0),
    items: z.array(RoomVisualItem).max(40),
    /** Pictures left in this period; null when there is no limit. */
    left: z.number().int().min(0).nullable(),
  })
  .strict();
export type RoomVisualList = z.infer<typeof RoomVisualList>;

export const RoomVisualResult = z
  .object({ run_id: z.uuid(), status: AiRunStatus, replayed: z.boolean() })
  .strict();
export type RoomVisualResult = z.infer<typeof RoomVisualResult>;

// ---------------------------------------------------------------------------------------------
// Changes in the member's own words

export const RoomChangeRequest = z
  .object({
    base_version: z.number().int().min(1),
    text: z.string().trim().min(2).max(400),
    camera: RoomCameraView.optional(),
    /** The request this one answers, when Tatva AI asked a question back. */
    earlier: z
      .object({ text: z.string().trim().min(2).max(400), reply: z.string().trim().min(1).max(400) })
      .strict()
      .optional(),
  })
  .strict();
export type RoomChangeRequest = z.infer<typeof RoomChangeRequest>;

/**
 * What Claude may answer. It names things; it never gives a coordinate or a size. Code works out
 * where a piece goes, checks the room and saves it, or refuses with the reason.
 */
export const RoomChangeStep = z.discriminatedUnion('do', [
  z.object({ do: z.literal('material'), target: line(80), material_id: line(60) }).strict(),
  z
    .object({
      do: z.literal('move'),
      piece: line(80),
      /** An opening id, a piece id, a wall, a corner or the middle of the room. */
      to: line(80),
      how: z.enum(['closer', 'away', 'against', 'middle']),
    })
    .strict(),
  z.object({ do: z.literal('turn'), piece: line(80), by: z.enum(['90', '180', '270']) }).strict(),
  z.object({ do: z.literal('swap'), piece: line(80), catalog_id: line(60) }).strict(),
  z.object({ do: z.literal('add'), catalog_id: line(60) }).strict(),
  z.object({ do: z.literal('remove'), piece: line(80) }).strict(),
  z.object({ do: z.literal('light'), light: RoomLight }).strict(),
  z.object({ do: z.literal('view'), camera_id: RoomCameraId }).strict(),
]);
export type RoomChangeStep = z.infer<typeof RoomChangeStep>;

export const RoomChangeAnswer = z
  .object({
    steps: z.array(RoomChangeStep).max(6),
    /** One plain sentence; or the question to ask when the words could mean two things. */
    reply: line(300),
    unclear: z.boolean(),
  })
  .strict();
export type RoomChangeAnswer = z.infer<typeof RoomChangeAnswer>;

export const RoomChangeResult = z
  .object({
    /** `changed`: a new version was saved. `view`: only the light or the view. */
    outcome: z.enum(['changed', 'view', 'refused', 'unclear']),
    reply: line(600),
    /** What was done, one line each, written by code. */
    done: z.array(line(200)).max(8),
    /** Rules of the room this would break or now touches. */
    findings: z.array(line(300)).max(8),
    version: z.number().int().min(1),
    light: RoomLight.nullable(),
    camera_id: RoomCameraId.nullable(),
  })
  .strict();
export type RoomChangeResult = z.infer<typeof RoomChangeResult>;

// ---------------------------------------------------------------------------------------------
// The shapes sent with each Claude call (the rows of seed 210 hold the words only)

const answerSchema = (s: z.ZodType) => {
  const out = JSON.parse(
    JSON.stringify(z.toJSONSchema(s)).replaceAll('"oneOf"', '"anyOf"'),
  ) as Record<string, unknown>;
  delete out.$schema;
  return out;
};
export const ROOM_DIRECTION_JSON_SCHEMA = answerSchema(RoomDirectionAnswer);
export const ROOM_LOOK_JSON_SCHEMA = answerSchema(RoomVisualLook);
export const ROOM_CHANGE_JSON_SCHEMA = answerSchema(RoomChangeAnswer);
