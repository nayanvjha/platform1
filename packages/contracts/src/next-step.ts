import { z } from './zod';

/**
 * UX-04: the one next step Home shows for a project. The rule table lives in the API
 * (`next-step.rules.ts`) and reads records only; no model is called. The card says where the
 * suggestion came from ("Suggested by your project") and never claims to be from the assistant.
 */
export const HOME_NEXT_STEP_IDS = [
  'add_brief',
  'find_ideas',
  'create_concept',
  'find_professionals',
  'check_messages',
  'compare_quotes',
  'see_progress',
] as const;
export const HomeNextStepId = z.enum(HOME_NEXT_STEP_IDS);
export type HomeNextStepId = z.infer<typeof HomeNextStepId>;

/** How long "Not now" hides a step for the member who asked (hours). */
export const HOME_NEXT_STEP_DISMISS_HOURS = 24;

/** The label on the card (an inference from records, North Star P4). */
export const HOME_NEXT_STEP_REASON = 'Suggested by your project';

export const HomeNextStep = z
  .object({
    id: HomeNextStepId,
    title: z.string(),
    line: z.string(),
    action: z.object({ label: z.string(), route: z.string() }).strict(),
    reason: z.literal(HOME_NEXT_STEP_REASON),
  })
  .strict();
export type HomeNextStep = z.infer<typeof HomeNextStep>;

/** `GET /home-projects/{id}/next-step`: `step` is null when every step is hidden by "Not now". */
export const HomeNextStepResponse = z.object({ step: HomeNextStep.nullable() }).strict();
export type HomeNextStepResponse = z.infer<typeof HomeNextStepResponse>;

export const DismissHomeNextStep = z.object({ step_id: HomeNextStepId }).strict();
export type DismissHomeNextStep = z.infer<typeof DismissHomeNextStep>;

/**
 * UX-07 section 6: what a project's card says beside `GET /me/projects` (`GET /me/project-cards`), for
 * every project the caller can view. `rooms` counts the rooms of the current plan and is null while
 * there is no plan. `next` is the step of UX-04, for the owner and editors only (they can act on it);
 * null while its switch is off or every step was put off.
 */
export const ProjectCard = z
  .object({
    id: z.uuid(),
    rooms: z.number().int().min(0).nullable(),
    next: z.object({ id: HomeNextStepId, title: z.string() }).strict().nullable(),
  })
  .strict();
export type ProjectCard = z.infer<typeof ProjectCard>;

export const ProjectCardList = z.object({ data: z.array(ProjectCard) }).strict();
export type ProjectCardList = z.infer<typeof ProjectCardList>;
