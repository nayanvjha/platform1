import { RoomType } from './portfolio';
import { ProBudgetBand } from './professionals';
import { BrainEvidence, BrainSource } from './project-brain';
import { z } from './zod';

/**
 * INT-01: the project context every tool reads, so nobody is asked again for what the project
 * already holds. A read-only summary built from the Project Brain, the project's links and the
 * answers the homeowner chose to keep. Nothing is stored and no model is called.
 *
 * Two audiences on `GET /home-projects/{id}/context`:
 * - `self`: a member of the project, everything they can already see.
 * - `tatva_ai`: the only shape project data may enter a Tatva AI prompt in. No project, room or
 *   person's name, no phone number, email, address, pincode or record id; texts capped.
 * A professional in an enquiry is not an audience here: they never learn the home project's id, and
 * read what was shared with them through `GET /conversations/{id}/project-shares/{shareId}`.
 *
 * Objects are NOT strict, unlike most contracts: an older app must ignore a field added later.
 * Every field but `context_version` and `project` is optional: absent means "not known".
 */
export const PROJECT_CONTEXT_VERSION = 1;
/** The longest text the `tatva_ai` audience carries. */
export const PROJECT_CONTEXT_AI_TEXT_MAX = 200;

export const ProjectContextAudience = z.enum(['self', 'tatva_ai']);
export type ProjectContextAudience = z.infer<typeof ProjectContextAudience>;

export const ProjectContextQuery = z
  .object({ for: ProjectContextAudience.default('self') })
  .strict();
export type ProjectContextQuery = z.infer<typeof ProjectContextQuery>;

/**
 * The answers kept on the project (`home_projects.request_brief`, HZ-09 FR-2), under the names they
 * are stored with. Used to prefill a request as they are; never derived from the plan brief, whose
 * budget words and plot size mean something else.
 */
export const ProjectRequestBrief = z.object({
  room_focus: RoomType.optional(),
  area_sqft: z.number().int().min(20).max(100000).optional(),
  budget_band: ProBudgetBand.optional(),
  timeline: z.enum(['within_1_month', '1_to_3_months', '3_to_6_months', 'exploring']).optional(),
  locality_id: z.uuid().optional(),
  pincode: z
    .string()
    .regex(/^[1-9][0-9]{5}$/)
    .optional(),
});
export type ProjectRequestBrief = z.infer<typeof ProjectRequestBrief>;

/** A room on the current plan. `size_label` and `area_sqft` are absent while it has no size. */
export const ProjectContextRoom = z.object({
  /** Absent for `tatva_ai`. */
  id: z.string().max(80).optional(),
  /** The room's own name; for `tatva_ai` the plain word for its type. */
  name: z.string().min(1).max(120),
  type: RoomType,
  size_label: z.string().max(80).optional(),
  area_sqft: z.number().int().min(1).optional(),
  evidence: BrainEvidence,
});
export type ProjectContextRoom = z.infer<typeof ProjectContextRoom>;

/** How many of a kind are on the project, and up to 50 ids, newest first (none for `tatva_ai`). */
export const ProjectContextLinks = z.object({
  count: z.number().int().min(0),
  ids: z.array(z.uuid()).max(50),
});
export type ProjectContextLinks = z.infer<typeof ProjectContextLinks>;

export const ProjectContextLine = z.object({
  text: z.string().min(1).max(300),
  evidence: BrainEvidence,
});
export type ProjectContextLine = z.infer<typeof ProjectContextLine>;

export const ProjectContext = z.object({
  context_version: z.literal(PROJECT_CONTEXT_VERSION),
  project: z.object({
    /** `id` and `name` are absent for `tatva_ai`: a home is often named after a person. */
    id: z.uuid().optional(),
    name: z.string().min(1).max(120).optional(),
    kind: z.literal('project'),
  }),
  place: z
    .object({
      city: z.string().max(120).optional(),
      /** The first three digits of the pincode only. */
      pincode_area: z
        .string()
        .regex(/^[1-9][0-9]{2}$/)
        .optional(),
    })
    .optional(),
  /** Owner and editors only. For `tatva_ai` without the pincode and the locality. */
  request_brief: ProjectRequestBrief.optional(),
  rooms: z.array(ProjectContextRoom).max(300).optional(),
  /** Style keys the owner picked as interests; only when the owner is the one reading. */
  style_hints: z.array(z.string().max(80)).max(20).optional(),
  linked: z
    .object({
      boards: ProjectContextLinks,
      concepts: ProjectContextLinks,
      plans: ProjectContextLinks,
      products: ProjectContextLinks,
    })
    .optional(),
  /** What a person confirmed, never a suggestion. */
  decisions: z.array(ProjectContextLine).max(60).optional(),
  open_questions: z.array(ProjectContextLine).max(60).optional(),
  sources: z
    .array(z.union([BrainSource, z.enum(['request_brief', 'interests', 'links'])]))
    .max(20)
    .optional(),
  generated_at: z.iso.datetime({ offset: false }).optional(),
});
export type ProjectContext = z.infer<typeof ProjectContext>;

/** What a consultation request can take from the project, never asked again (HZ-09 FR-2). */
export type ConsultationPrefill = Pick<
  ProjectRequestBrief,
  'area_sqft' | 'budget_band' | 'timeline' | 'locality_id' | 'pincode'
> & { room_type?: RoomType };

/**
 * HZ-09 FR-2: the request's answers the project already holds. The kept answers come first; a plan
 * gives the room only when it has a single one, and an area only for the one room of that type.
 * `room` is the room chosen on the form, so another room never takes the kept room's area.
 */
export function consultationPrefill(
  context: ProjectContext,
  room?: RoomType | null,
): ConsultationPrefill {
  const kept = context.request_brief ?? {};
  const rooms = context.rooms ?? [];
  const known = kept.room_focus ?? (rooms.length === 1 ? rooms[0]?.type : undefined);
  const chosen = room ?? known;
  const same = rooms.filter((r) => r.type === chosen);
  const planned = same.length === 1 ? same[0]?.area_sqft : undefined;
  const keptArea =
    kept.room_focus === undefined || kept.room_focus === chosen ? kept.area_sqft : undefined;
  const area = keptArea ?? (planned !== undefined && planned >= 20 ? planned : undefined);
  return {
    ...(known ? { room_type: known } : {}),
    ...(area !== undefined ? { area_sqft: area } : {}),
    ...(kept.budget_band ? { budget_band: kept.budget_band } : {}),
    ...(kept.timeline ? { timeline: kept.timeline } : {}),
    ...(kept.locality_id ? { locality_id: kept.locality_id } : {}),
    ...(kept.pincode ? { pincode: kept.pincode } : {}),
  };
}
