/*
 * AI-01 (TATVA-MVP-EXPERIENCE): "Redesign my room", the five-step guided Tatva AI flow on the phone,
 * behind `mvx_ai_designer_entry`. Pure logic only (steps, defaults, the summary of what was assumed,
 * the job choice and the phone draft), so it is tested without a screen. The settings themselves are
 * the project's own `WorkspaceSettings` (saved by the existing PATCH); nothing here adds a key.
 */

import {
  applyJob,
  DESIGNER_JOBS,
  FURNISH_LEVELS,
  furnishLevelOf,
  JOB_COPY,
  jobOf,
  jobSuggestion,
  MAIN_JOBS,
  MORE_JOBS,
  twoStepJob,
  WORKSPACE_ROOM_TYPE_LABELS,
  type DesignerJob,
  type FurnishLevel,
  type WorkspaceRoomType,
  type WorkspaceSettings,
} from '@tatva/contracts';
import { z } from 'zod';
import { featureOn, type Features } from '@/lib/features';

export const DESIGNER_STEPS = ['photo', 'room', 'job', 'look', 'go'] as const;
export type DesignerStep = (typeof DESIGNER_STEPS)[number];

export { MAIN_JOBS, MORE_JOBS, DESIGNER_JOBS, type DesignerJob };

/** The one sentence on the Look step (FR-2: up to 200 characters). */
export const DESIGNER_SENTENCE_MAX = 200;

export const DESIGNER_COPY = {
  entryTitle: 'Redesign my room',
  entryBody: 'Take or choose a photo. Tatva AI shows your room in a new look in about a minute.',
  resumeTitle: 'Resume your redesign',
  resumeBody: (step: number) => `You stopped at step ${step} of 5. Your choices are kept.`,
  stepOf: (n: number) => `Step ${n} of 5`,
  /** The step bar's short names (prototype step bar, 05c). */
  stepNames: {
    photo: 'Photo',
    room: 'Room',
    job: 'Job',
    look: 'Look',
    go: 'Go',
  } satisfies Record<DesignerStep, string>,
  titles: {
    photo: 'Start with a photo of your room',
    room: 'Which room is this?',
    job: 'What should Tatva AI do?',
    look: 'Choose a look',
    go: 'Ready to design',
  } satisfies Record<DesignerStep, string>,
  bodies: {
    photo: 'Stand in a corner and take in as much of the room as you can. Photos stay private.',
    room: 'We picked what we could see. Change it if it is wrong.',
    job: 'Tatva AI keeps your walls, windows and doors where they are.',
    look: 'Pick a style, or let Tatva AI choose. Add one sentence if you like.',
    go: 'This is what Tatva AI will use.',
  } satisfies Record<DesignerStep, string>,
  jobs: JOB_COPY.jobs,
  moreWays: JOB_COPY.moreWays,
  fewerWays: JOB_COPY.fewerWays,
  emptyQuestion: JOB_COPY.emptyQuestion,
  emptyYes: JOB_COPY.emptyYes,
  emptyNo: JOB_COPY.emptyNo,
  furnishedWarning: JOB_COPY.furnishedWarning,
  switchToRedesign: JOB_COPY.switchToRedesign,
  furnishTitle: JOB_COPY.furnishTitle,
  furnishLevels: JOB_COPY.furnishLevels,
  picturesLabel: JOB_COPY.picturesLabel,
  twoStepCost: JOB_COPY.twoStepCost,
  surprise: 'Surprise me',
  surpriseBody: 'Tatva AI picks a look that suits the room.',
  sentenceLabel: 'In one sentence (optional)',
  sentenceHint: 'For example: warm and calm, with space for kids',
  next: 'Next',
  skip: 'Skip',
  go: 'Design my room',
  back: 'Back',
  close: 'Close',
  needPhoto: 'Add a photo to go on.',
  offline: 'Connect to the internet to design your room. Your choices are kept.',
  label: 'Tatva AI concept, not measured',
  planNote: 'A picture is an idea, not a plan. Sizes are never read from it.',
  assumedTitle: 'We will use',
  startFailed: 'The design did not start. Your choices are kept. Try again.',
  saveFailed: 'Your choices were not saved. Check the connection and try again.',
  loadFailed: 'Your redesign could not be opened. Check the connection, or start again.',
  newPhoto: 'Start with a new photo',
} as const;

/** 1-based number of a step, for "Step n of 5". */
export const stepNumber = (step: DesignerStep) => DESIGNER_STEPS.indexOf(step) + 1;

export function nextStep(step: DesignerStep): DesignerStep {
  const i = DESIGNER_STEPS.indexOf(step);
  return DESIGNER_STEPS[Math.min(i + 1, DESIGNER_STEPS.length - 1)]!;
}

export function previousStep(step: DesignerStep): DesignerStep | null {
  const i = DESIGNER_STEPS.indexOf(step);
  return i <= 0 ? null : DESIGNER_STEPS[i - 1]!;
}

/**
 * FR-3: a step can be passed once there is a photo (the project exists); every later step has a
 * default, so Go is reachable after the photo alone. Step 1 cannot be skipped.
 */
export function canLeave(step: DesignerStep, hasProject: boolean): boolean {
  return step === 'photo' ? hasProject : true;
}

/** Steps 2 to 4 offer "Skip" (keeps the default); the photo and Go do not. */
export const canSkip = (step: DesignerStep) => step === 'room' || step === 'job' || step === 'look';

export {
  applyJob,
  furnishLevelOf,
  jobOf,
  jobSuggestion,
  twoStepJob,
  FURNISH_LEVELS,
  type FurnishLevel,
};

/** The Look step's sentence, trimmed to the step's limit (FR-2). */
export function withSentence(s: WorkspaceSettings, text: string): WorkspaceSettings {
  const clean = text.slice(0, DESIGNER_SENTENCE_MAX);
  const { prompt: _was, ...rest } = s;
  return clean.trim() ? { ...rest, prompt: clean } : rest;
}

/**
 * UX-04 FR-4: the sentence typed on Home ("Describe the room you want") arrives as `?brief=`. It
 * is cleaned (control characters become spaces, runs of space collapse) and cut to the Look
 * step's limit. Nothing is sent to Tatva AI here: it only fills the step 4 sentence, and the
 * person still chooses Go.
 */
export function briefFromParam(raw: string | string[] | undefined): string | null {
  const v = Array.isArray(raw) ? raw[0] : raw;
  if (!v) return null;
  const spaced = Array.from(v, (ch) => {
    const code = ch.charCodeAt(0);
    return code < 32 || code === 127 ? ' ' : ch;
  }).join('');
  const clean = spaced.replace(/\s+/g, ' ').trim().slice(0, DESIGNER_SENTENCE_MAX).trim();
  return clean || null;
}

/** The brief fills the sentence only when the person has not written one already. */
export function withBrief(s: WorkspaceSettings, brief: string | null): WorkspaceSettings | null {
  if (!brief || s.prompt?.trim()) return null;
  return withSentence(s, brief);
}

/** "Surprise me": the style goes back to Auto. */
export function surprise(s: WorkspaceSettings): WorkspaceSettings {
  return { ...s, style_id: null };
}

const roomWords = (r: WorkspaceRoomType | undefined) =>
  !r || r === 'auto' ? 'Tatva AI reads it from the photo' : WORKSPACE_ROOM_TYPE_LABELS[r];

/**
 * FR-3: the summary on step 5 says what was assumed, one line per choice, in the order of the steps.
 * `styleName` is the chosen style's display name (null for Auto).
 */
export function assumptions(
  s: WorkspaceSettings,
  input: { styleName: string | null; job: DesignerJob },
): { label: string; value: string }[] {
  const rows = [
    { label: 'Room', value: roomWords(s.room_type) },
    { label: 'Job', value: DESIGNER_COPY.jobs[input.job].name },
    { label: 'Style', value: input.styleName ?? 'Auto, chosen by Tatva AI' },
    {
      label: 'Keep',
      value: s.keep_furniture ? 'Walls, windows, doors and furniture' : 'Walls, windows and doors',
    },
  ];
  if (s.prompt?.trim()) rows.push({ label: 'Your words', value: s.prompt.trim() });
  return rows;
}

/** The same summary as one sentence, for TalkBack and the accessible name of Go. */
export const assumptionsLine = (rows: readonly { label: string; value: string }[]) =>
  rows.map((r) => `${r.label}: ${r.value}`).join('. ') + '.';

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

/** A draft is offered only while it is newer than 24 hours (the cache also drops it then). */
export const DESIGNER_DRAFT_TTL_MS = 24 * 60 * 60 * 1000;

export function draftLive(savedAt: string, now = Date.now()): boolean {
  const t = Date.parse(savedAt);
  return Number.isFinite(t) && now - t <= DESIGNER_DRAFT_TTL_MS;
}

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
