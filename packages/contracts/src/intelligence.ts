import { BedroomLookId } from './bedroom-looks';
import { PlanScene } from './plan';
import { z } from './zod';

const revision = z.number().int().min(1);
/**
 * A room as Tatva's room service hands it over. The body is that service's own plain JSON: here only
 * what the server relies on is named, and every new version is checked and priced again before it is
 * kept.
 */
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
const roomWords = z.string().trim().min(1).max(2_000);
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
    ]),
  })
  .strict()
  .refine((b) => b.job.do === 'start' || b.project !== null, 'no_project');
export type RoomStep = z.infer<typeof RoomStep>;
/** The room after the step. The page reads the rest of it; the API only passes it on. */
export const RoomStepDone = z
  .object({
    project: z.looseObject({ schema: z.literal('tatva-intelligence-project-1'), id: z.uuid() }),
    reply: z.looseObject({ kind: z.string().max(40), text: z.string() }),
  })
  .strict();
export type RoomStepDone = z.infer<typeof RoomStepDone>;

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

/** Designs to be priced and checked again before they are kept. */
export const RoomCheck = z
  .object({
    versions: z.array(IntelligenceVersion).max(500),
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
