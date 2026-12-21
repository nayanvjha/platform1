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
