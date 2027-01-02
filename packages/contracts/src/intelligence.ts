import { BedroomLookId } from './bedroom-looks';
import { HingeStep } from './counting-rules';
import { PlanScene } from './plan';
import { z } from './zod';

const rate = z.number().positive().lt(1_000_000);
const clear = z.number().int().min(300).max(2_000).optional();
/**
 * Tatva Intelligence projects kept by a firm, and the firm's rate book. Behind `lab_firms`. The body
 * of a project is the room service's own plain JSON: here only what the server
 * relies on is named, and the server prices every new version again before it keeps it.
 */
export const IntelligenceRateBook = z
  .object({
    name: z.string().trim().min(1).max(80),
    front_per_sq_ft: z
      .object({
        hinged: z.number().positive().lt(100_000),
        sliding: z.number().positive().lt(100_000),
        loft: z.number().positive().lt(100_000),
      })
      .strict(),
    /** Rupees for a running foot of the table's width. */
    table_per_running_ft: rate.optional(),
    /** Rupees for a square foot of the storage unit's front. */
    storage_per_sq_ft: rate.optional(),
    /** Rupees for a new bed, by size. */
    bed: z
      .object({
        single: rate.optional(),
        double: rate.optional(),
        queen: rate.optional(),
        king: rate.optional(),
      })
      .strict()
      .optional(),
    gst_percent: z.number().min(0).max(40),
    round_area_to: z.number().int().min(0).max(4).optional(),
    round_length_to: z.number().int().min(0).max(4).optional(),
    hinges: z.array(HingeStep).min(1).max(8).optional(),
    wardrobe_height_mm: z.number().int().min(1_800).max(2_400).optional(),
    section_mm: z
      .object({
        from: z.number().int().min(300).max(1_200),
        to: z.number().int().min(300).max(1_200),
      })
      .strict()
      .refine((x) => x.from <= x.to)
      .optional(),
    clear_mm: z
      .object({ door: clear, wardrobe: clear, table: clear, storage: clear, bed_side: clear })
      .strict()
      .optional(),
  })
  .strict();
export type IntelligenceRateBook = z.infer<typeof IntelligenceRateBook>;

const revision = z.number().int().min(1);
export const IntelligenceRates = z
  .object({ book: IntelligenceRateBook.nullable(), revision: revision.nullable() })
  .strict();
export type IntelligenceRates = z.infer<typeof IntelligenceRates>;
/** `revision` is the one last read, or null when there was no book. */
export const IntelligenceRatesPut = IntelligenceRates;
export type IntelligenceRatesPut = IntelligenceRates;

export const IntelligenceVersion = z.looseObject({
  n: z.number().int().min(1).max(500),
  title: z.string().max(400),
  scene: PlanScene,
  estimate: z.looseObject({ total_paise: z.number().int().min(0) }),
  options: z
    .object({
      bed_keep: z.boolean(),
      paint: z.boolean(),
      finish: z.string().max(40),
      rates: IntelligenceRateBook.optional(),
    })
    .strict(),
});
export type IntelligenceVersion = z.infer<typeof IntelligenceVersion>;
export const IntelligenceProject = z.looseObject({
  schema: z.literal('tatva-intelligence-project-1'),
  id: z.uuid(),
  title: z.string().trim().min(1).max(120),
  turns: z.array(z.looseObject({ text: z.string().max(8_000) })).max(1_000),
  facts: z.array(z.looseObject({ field: z.string().max(40) })).max(3_000),
  versions: z.array(IntelligenceVersion).max(500),
  current: z.number().int().nullable(),
  rates: IntelligenceRateBook.optional(),
});
export type IntelligenceProject = z.infer<typeof IntelligenceProject>;

/** What was said last about one thing in a room. */
const lastSaid = (p: Pick<IntelligenceProject, 'facts'>, field: string): unknown =>
  p.facts.findLast((f) => f.field === field)?.value;
/** The budget the person gave for a room, in paise. */
export function budgetSaid(p: Pick<IntelligenceProject, 'facts'>): number | null {
  const rupees = lastSaid(p, 'budget');
  return typeof rupees === 'number' && rupees > 0 ? Math.round(rupees * 100) : null;
}
/** The name of a room. One made from the size follows the size when the room is measured again. */
export function roomTitle(p: Pick<IntelligenceProject, 'facts' | 'title'>): string {
  if (p.title !== 'New bedroom' && !/^Bedroom, [\d.]+ by [\d.]+ feet$/.test(p.title))
    return p.title;
  const [w, d] = [lastSaid(p, 'room_width'), lastSaid(p, 'room_depth')];
  const ft = (mm: number) => Math.round((mm / 304.8) * 2) / 2;
  return typeof w === 'number' && w && typeof d === 'number' && d
    ? `Bedroom, ${ft(w)} by ${ft(d)} feet`
    : p.title;
}

export const IntelligenceProjectPut = z
  .object({
    project: IntelligenceProject,
    revision: revision.nullable(),
    /** The firm's job this room is for. Said at the first save; later it must be the same. */
    job_id: z.uuid().optional(),
  })
  .strict();
export type IntelligenceProjectPut = z.infer<typeof IntelligenceProjectPut>;
export const IntelligenceProjectSaved = z.object({ revision, saved_at: z.string() }).strict();
export type IntelligenceProjectSaved = z.infer<typeof IntelligenceProjectSaved>;
export const IntelligenceProjectRead = IntelligenceProjectSaved.extend({
  project: z.looseObject({ id: z.uuid() }),
  job_id: z.uuid().nullable(),
}).strict();
export type IntelligenceProjectRead = z.infer<typeof IntelligenceProjectRead>;
export const IntelligenceProjectQuery = z.object({ job: z.uuid().optional() }).strict();
export type IntelligenceProjectQuery = z.infer<typeof IntelligenceProjectQuery>;
export const IntelligenceProjectList = z
  .object({
    data: z.array(
      z
        .object({
          id: z.uuid(),
          title: z.string(),
          total_paise: z.number().int().nullable(),
          versions: z.number().int(),
          rates: z.string().nullable(),
          job_id: z.uuid().nullable(),
          saved_at: z.string(),
        })
        .strict(),
    ),
  })
  .strict();
export type IntelligenceProjectList = z.infer<typeof IntelligenceProjectList>;

const roomWords = z.string().trim().min(1).max(2_000);
const few = z.array(z.string().max(80)).max(40).nullable().optional();
/** What a designer may put right in a client's brief. Null: the client did not say it. */
const BriefChange = z
  .object({
    room_width: z.number().int().min(500).max(30_000).nullable(),
    room_depth: z.number().int().min(500).max(30_000).nullable(),
    room_height: z.number().int().min(500).max(10_000).nullable(),
    bed: z.enum(['none', 'single', 'double', 'queen', 'king']).nullable(),
    bed_keep: z.boolean().nullable(),
    budget: z.number().int().min(0).max(1_000_000_000).nullable(),
    doors: z.enum(['hinged', 'sliding']).nullable(),
    vastu: z.enum(['follow', 'practical', 'off']).nullable(),
    wardrobe_width: z.number().int().min(0).max(10_000).nullable(),
    drawers: z.number().int().min(0).max(30).nullable(),
  })
  .partial()
  .extend({
    pieces: few,
    holds: few,
    style: few,
    colours: few,
    people: few,
    keep: few,
    avoid: few,
  }) // prettier-ignore
  .strict();
const Wall = z.enum(['top', 'right', 'bottom', 'left']).nullable();

/** One step on a room: what they did, and the room it was done to. */
export const RoomStep = z
  .object({
    project: IntelligenceProject.nullable(),
    job: z.discriminatedUnion('do', [
      z.object({ do: z.literal('start'), words: roomWords }).strict(),
      z.object({ do: z.literal('say'), words: roomWords }).strict(),
      z.object({ do: z.literal('accept'), way: z.string().max(80).nullable() }).strict(),
      z.object({ do: z.literal('drop') }).strict(),
      z.object({ do: z.literal('choose'), id: z.string().max(80) }).strict(),
      z.object({ do: z.literal('open'), n: z.number().int().min(1).max(500) }).strict(),
      // Only with `lab_room_looks` too.
      z.object({ do: z.literal('look'), look: BedroomLookId }).strict(),
      z
        .object({
          do: z.literal('take'),
          words: z.string().trim().min(1).max(4_000),
          rates: IntelligenceRateBook.nullable().optional(),
        })
        .strict(),
      z
        .object({
          do: z.literal('correct'),
          change: BriefChange,
          walls: z.object({ door: Wall, window: Wall }).strict().optional(),
        })
        .strict(),
      z.object({ do: z.literal('design') }).strict(),
      z.object({ do: z.literal('read') }).strict(),
    ]),
  })
  .strict()
  .refine((b) => ['start', 'take'].includes(b.job.do) || b.project !== null, 'no_project');
export type RoomStep = z.infer<typeof RoomStep>;
/** The room after the step. The page reads the rest of it; the API only passes it on. */
export const RoomStepDone = z
  .object({
    project: z.looseObject({ schema: z.literal('tatva-intelligence-project-1'), id: z.uuid() }),
    reply: z.looseObject({ kind: z.string().max(40), text: z.string() }),
    /** A client's room only: its brief, line by line. */
    brief: z.looseObject({ rows: z.array(z.looseObject({ id: z.string() })) }).optional(),
  })
  .strict();
export type RoomStepDone = z.infer<typeof RoomStepDone>;

/**
 * The same `say` step with Tatva AI, one question to the model at a time. The API asks the
 * private engine service what to ask the model, asks it, and hands the answer back until the message
 * is done. `turn` is the engine's own record of a message in work; the API only carries it.
 */
export const RoomLiveAsk = z.union([
  z.object({ project: IntelligenceProject, words: roomWords }).strict(),
  z.object({ turn: z.looseObject({ project: IntelligenceProject }), answer: z.unknown() }).strict(),
]);
export type RoomLiveAsk = z.infer<typeof RoomLiveAsk>;
export const RoomLiveDone = z.discriminatedUnion('kind', [
  z
    .object({
      kind: z.literal('ask'),
      system: z.string(),
      text: z.string(),
      turn: z.looseObject({ project: IntelligenceProject }),
      /** The model got stuck: a stronger one goes on, where there is one. */
      stronger: z.literal(true).optional(),
    })
    .strict(),
  z
    .object({
      kind: z.literal('done'),
      result: RoomStepDone,
    })
    .strict(),
  /** Nothing came of it, so the built-in reader answers. */
  z.object({ kind: z.literal('none') }).strict(),
]);
export type RoomLiveDone = z.infer<typeof RoomLiveDone>;
/**
 * Who answered a message, in `reply.live` of `POST /room/step` while Tatva AI is on for this room:
 * the model, or the built-in reader because a limit is reached, because the service did not answer,
 * or because the person has not agreed to Tatva AI. Absent when Tatva AI has no part in the room.
 */
export const RoomLiveState = z.enum(['used', 'limit', 'away', 'consent']);
export type RoomLiveState = z.infer<typeof RoomLiveState>;

/** A room's plan and its finish, to be drawn in 3D. */
export const RoomDrawingAsk = z.object({ scene: PlanScene, finish: z.string().max(40) }).strict();
export type RoomDrawingAsk = z.infer<typeof RoomDrawingAsk>;
/**
 * The room as shapes and colours. `drawing` is null when this room has no 3D view. Its shapes are
 * read only by the 3D view, so the list is not described number by number here.
 */
export const RoomDrawingDone = z
  .object({
    drawing: z
      .looseObject({
        key: z.string(),
        pieces: z.array(z.string()),
        parts: z.array(z.looseObject({ id: z.string(), kind: z.string() })).max(2_000),
      })
      .nullable(),
  })
  .strict();
export type RoomDrawingDone = z.infer<typeof RoomDrawingDone>;

/** Three designs of the look of a planned bedroom, in the person's own words about it. */
export const RoomDesignsAsk = RoomDrawingAsk.extend({
  words: z.string().max(2_000),
  budget_paise: z.int().positive().nullable(),
  price_paise: z.int().positive().nullable(),
  /** The same ask gives the same designs; the next round gives other ones. */
  round: z.int().min(0).max(20),
  /** Also design furniture, lamps, a wall, the ceiling and the fan for this room (`lab_room_furnish`). */
  furnish: z.boolean().optional(),
}).strict();
export type RoomDesignsAsk = z.infer<typeof RoomDesignsAsk>;
/**
 * A design that was shown, as it was asked for. The same ask gives the same designs, so this is
 * enough to draw it again; `title` has to match, or nothing is made.
 */
export const RoomPicturedDesign = RoomDesignsAsk.omit({ scene: true, finish: true })
  .extend({
    pick: z.int().min(0).max(2),
    title: z.string().min(1).max(160),
    /** One of the ideas that `/room/ideas` gave, by the id that came with them, and not a design. */
    ideas: z.uuid().optional(),
  })
  .strict();
export type RoomPicturedDesign = z.infer<typeof RoomPicturedDesign>;
/** Ideas for the look of a planned room in the person's own words, written by Tatva AI (`lab_room_ideas`). */
export const RoomIdeasAsk = RoomDesignsAsk.omit({ round: true, furnish: true }).strict();
export type RoomIdeasAsk = z.infer<typeof RoomIdeasAsk>;
const IdeaLine = z.string().max(400);
export const RoomIdea = z
  .object({
    /** Its place in what was written, to ask for a picture of it. */
    pick: z.int().min(0).max(2),
    title: z.string().min(1).max(160),
    /** The one large thing that leads the room. */
    leads: IdeaLine,
    why: z.array(IdeaLine).max(6),
    colours: z.array(IdeaLine).max(6),
    things: z.array(IdeaLine).max(6),
    /** How it is kept in an Indian home. */
    care: z.array(IdeaLine).max(6),
  })
  .strict();
export type RoomIdea = z.infer<typeof RoomIdea>;
export const RoomIdeas = z
  .object({
    /** `closed`: not open to this person yet. Only with `ready` are there ideas. */
    state: z.enum(['ready', 'consent', 'limit', 'away', 'closed']),
    id: z.uuid().nullable(),
    ideas: z.array(RoomIdea).max(3),
  })
  .strict();
export type RoomIdeas = z.infer<typeof RoomIdeas>;
/** Kept on the run that wrote them, so that a picture can be drawn from the same ideas. */
export const ROOM_IDEAS_VERSION = 'room-ideas-1';
/** What the room service calls an idea that Tatva AI wrote; its own stand-ins are never shown. */
export const ROOM_IDEA_WRITTEN = 'written.';
/** The line under the ideas, on the web and the phone. */
export const ROOM_IDEAS_LINE =
  'Written by Tatva AI for the look only. Nothing here is in your plan or your price.';

/**
 * `ai.room_pictures` (seed 542): who may have pictures of a planned room, and how many are made.
 * They are counted in pictures, because what one costs is known only from the bill. Without a stored
 * row none is made.
 */
export const RoomPictureLimits = z
  .object({
    open_to: z.enum(['testers', 'everyone']),
    /** For one person, in this many days. */
    each: z.int().min(0).max(100),
    days: z.int().min(1).max(365),
    /** For everybody together, by the day and the month in India. */
    a_day: z.int().min(0).max(10_000),
    a_month: z.int().min(0).max(100_000),
  })
  .strict();
export type RoomPictureLimits = z.infer<typeof RoomPictureLimits>;

/**
 * A realistic picture of a planned bedroom, for the look only. Asked again with `make: false` while
 * it is being made; `make: true` starts one, unless this same room has one or is getting one.
 */
export const RoomPictureAsk = RoomDrawingAsk.extend({
  /** One of the designs shown for this room. Left out: the room as Tatva furnishes it. */
  design: RoomPicturedDesign.optional(),
  make: z.boolean(),
}).strict();
export type RoomPictureAsk = z.infer<typeof RoomPictureAsk>;
/** The line on every such picture, on the web and the phone. */
export const ROOM_PICTURE_LABEL = 'Tatva AI picture. Not measured against your plan';
export const ROOM_PICTURE_KIND = 'home_room_picture';
/** Bumped when the drawing or the words change, so an old picture is not given for the same room. */
export const ROOM_PICTURE_VERSION = 'home-room-picture-1';
export const RoomPictureState = z
  .object({
    /** `closed`: pictures are not open to this person yet. */
    state: z.enum(['none', 'making', 'ready', 'failed', 'closed']),
    file_id: z.uuid().nullable(),
    /** What the picture shows that is in neither the plan nor the price, and the line before it. */
    note: z.string().max(200),
    added: z.array(z.string().max(80)).max(20),
    /** Pictures left in the person's period; null without a limit. */
    left: z.number().int().min(0).nullable(),
    /** No more are made for anybody today, or this month. */
    full: z.boolean(),
    /** The pictures of designs of this same room, newest first. */
    designs: z
      .array(
        z
          .object({
            title: z.string().max(160),
            state: z.enum(['making', 'ready', 'failed']),
            file_id: z.uuid().nullable(),
            note: z.string().max(200),
            added: z.array(z.string().max(80)).max(20),
          })
          .strict(),
      )
      .max(20),
  })
  .strict();
export type RoomPictureState = z.infer<typeof RoomPictureState>;
/** What Tatva's room service gives the worker for it: two PNG drawings, and what to ask the model. */
export const RoomPictureToMake = z
  .object({
    picture: z
      .object({
        drawing: z.base64(),
        above: z.base64(),
        instruction: z.string().min(1).max(8_000),
        note: RoomPictureState.shape.note,
        added: RoomPictureState.shape.added,
      })
      .strict()
      .nullable(),
  })
  .strict();
export type RoomPictureToMake = z.infer<typeof RoomPictureToMake>;

/** The line under every drawing of a design, on the web and the phone. */
export const ROOM_DESIGN_LINE =
  'Drawn from your plan. Paint, cloth, rug, lamps and plants are ideas, and not in your price.';
/** The line in its place when furniture, walls and ceiling were designed too. */
export const ROOM_FURNISH_LINE =
  'Drawn from your plan. The furniture, door faces, lamps, walls, ceiling, paint and cloth are ideas, and not in your price. A maker has to confirm every piece, and a contractor the walls and ceiling.';
const DesignLine = z.string().max(400);
const DesignMm = z.number().positive().max(20_000);
export const RoomDesign = z
  .object({
    title: z.string().max(160),
    idea: DesignLine,
    /** The large colours and the accent. */
    colours: z
      .array(
        z
          .object({
            where: z.string().max(60),
            name: z.string().max(60),
            hex: z.string().regex(/^#[0-9A-Fa-f]{6}$/),
          })
          .strict(),
      )
      .max(12),
    materials: z.array(z.object({ where: z.string().max(60), what: DesignLine }).strict()).max(16),
    reasons: z
      .array(z.object({ topic: z.string().max(60), what: DesignLine, why: DesignLine }).strict())
      .max(20),
    light: z.array(z.object({ what: DesignLine, lumens: z.int().min(0) }).strict()).max(8),
    /** Said openly: where it falls short of what was asked. */
    weak: z.array(DesignLine).max(12),
    /** The room with this design, as a PNG drawn by code. Null when it cannot be drawn. */
    drawing: z.base64().nullable(),
    /** Only when asked for with `furnish`: furniture and lamps designed for this room. */
    pieces: z
      .array(
        z
          .object({
            what: DesignLine,
            size_mm: z.object({ width: DesignMm, depth: DesignMm, height: DesignMm }).strict(),
            /** Why it works in daily use, in a few words each. */
            why: z.array(DesignLine).max(8),
          })
          .strict(),
      )
      .max(16)
      .optional(),
    /** Only when asked for with `furnish`: what is done to the wall, the ceiling and the fan. */
    surfaces: z
      .array(z.object({ where: z.string().max(60), what: DesignLine }).strict())
      .max(6)
      .optional(),
  })
  .strict();
export type RoomDesign = z.infer<typeof RoomDesign>;
/** None when this room cannot be read; `open` is what was not known while designing. */
export const RoomDesigns = z
  .object({
    designs: z.array(RoomDesign).max(3),
    open: z.array(DesignLine).max(12),
    /** Only when true: anybody who signs in can have a design made into a realistic picture. */
    pictures: z.literal(true).optional(),
  })
  .strict();
export type RoomDesigns = z.infer<typeof RoomDesigns>;

/** Designs to be priced and checked again before they are kept. */
export const RoomCheck = z
  .object({
    versions: z.array(IntelligenceVersion).max(500),
    /** A firm's rate book, to be told whether it can price a room. */
    book: IntelligenceRateBook.optional(),
  })
  .strict();
export type RoomCheck = z.infer<typeof RoomCheck>;
/** Only the designs that cannot be kept, and why. */
export const RoomCheckDone = z
  .object({
    wrong: z.array(
      z
        .object({ n: z.number().int(), why: z.enum(['price', 'does_not_fit', 'not_readable']) })
        .strict(),
    ),
    /** Only when a book was sent. */
    book_usable: z.boolean().optional(),
  })
  .strict();
export type RoomCheckDone = z.infer<typeof RoomCheckDone>;

/**
 * A member's own room, kept in one of their projects with its plan. `revision` is the one
 * last read, or null for a room not kept before; only then does `project_id` say where it goes, and
 * without it the room gets a project of its own.
 */
export const HomeRoomPut = z
  .object({
    project: IntelligenceProject,
    revision: revision.nullable(),
    project_id: z.uuid().optional(),
  })
  .strict();
export type HomeRoomPut = z.infer<typeof HomeRoomPut>;
export const HomeRoomSaved = z
  .object({ project_id: z.uuid(), plan_id: z.uuid(), revision, saved_at: z.string() })
  .strict();
export type HomeRoomSaved = z.infer<typeof HomeRoomSaved>;
export const HomeRoomRead = HomeRoomSaved.extend({
  project: z.looseObject({ schema: z.literal('tatva-intelligence-project-1'), id: z.uuid() }),
  /** The plan was changed in the Plan Studio after this room last wrote it. */
  plan_edited: z.boolean(),
}).strict();
export type HomeRoomRead = z.infer<typeof HomeRoomRead>;
export const HomeRoomQuery = z.object({ project_id: z.uuid() }).strict();
export type HomeRoomQuery = z.infer<typeof HomeRoomQuery>;
export const HomeRoomList = z
  .object({
    data: z.array(
      z
        .object({
          id: z.uuid(),
          plan_id: z.uuid(),
          total_paise: z.number().int(),
          version: z.number().int(),
          saved_at: z.string(),
        })
        .strict(),
    ),
  })
  .strict();
export type HomeRoomList = z.infer<typeof HomeRoomList>;
