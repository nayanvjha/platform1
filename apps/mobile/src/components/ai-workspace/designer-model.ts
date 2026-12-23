/*
 * AI-01 (TATVA-MVP-EXPERIENCE): "Redesign my room" on the phone, behind `mvx_ai_designer_entry`. The
 * steps, words and defaults are shared with the web (`designer-flow.ts` in contracts, FR-9); only the
 * phone's own draft and the switch check live here, so they are tested without a screen.
 */

import {
  DESIGNER_JOBS,
  DESIGNER_STEPS,
  type DesignerJob,
  type DesignerStep,
} from '@tatva/contracts';
import { z } from 'zod';
import { featureOn, type Features } from '@/lib/features';

export {
  applyJob,
  assumptions,
  assumptionsLine,
  briefFromParam,
  canLeave,
  canSkip,
  DESIGNER_COPY,
  DESIGNER_DRAFT_TTL_MS,
  DESIGNER_JOBS,
  DESIGNER_SENTENCE_MAX,
  DESIGNER_STEPS,
  draftLive,
  FURNISH_LEVELS,
  furnishLevelOf,
  jobOf,
  jobSuggestion,
  MAIN_JOBS,
  MORE_JOBS,
  nextStep,
  previousStep,
  stepNumber,
  surprise,
  twoStepJob,
  withBrief,
  withSentence,
  type DesignerJob,
  type DesignerStep,
  type FurnishLevel,
} from '@tatva/contracts';

// ---- the draft kept on the phone (FR-8) ------------------------------------------------------

/** The phone's draft: which design and where the person stopped. The settings stay on the server. */
export const DesignerDraft = z
  .object({
    project_id: z.string().uuid(),
    step: z.enum(DESIGNER_STEPS),
    job: z.enum(DESIGNER_JOBS),
  })
  .strict();
export type DesignerDraft = z.infer<typeof DesignerDraft>;

/** The cache key (per person: the offline cache is scoped to the signed-in member). */
export const DESIGNER_DRAFT_KEY = 'ai-designer-draft';

/** The draft to keep at a step, or null when there is nothing to resume (no photo yet). */
export function draftAt(
  projectId: string | null,
  step: DesignerStep,
  job: DesignerJob,
): DesignerDraft | null {
  if (!projectId || step === 'photo') return null;
  return { project_id: projectId, step, job };
}

/** The door shows only while Tatva AI, the room designer and this flow are all on. */
export function designerOn(f: Features): boolean {
  return (
    featureOn(f, 'ai') && featureOn(f, 'ai_workspace') && featureOn(f, 'mvx_ai_designer_entry')
  );
}
