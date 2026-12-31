import { AI_CONCEPT_LABEL } from './ai-label';
import { JOB_COPY, type DesignerJob } from './workspace-jobs';
import { WORKSPACE_ROOM_TYPE_LABELS, WorkspaceRoomType } from './room-types';
import type { WorkspaceBudgetBand, WorkspaceSettings } from './workspace';
import { z } from './zod';

/**
 * AI-01 "Redesign my room" (`mvx_ai_designer_entry`): the five steps, their words, the defaults and
 * the summary of what was assumed, shared by the phone and the web so both say the same thing
 * (FR-9). Pure logic: the settings are the design's own `WorkspaceSettings`, nothing here adds a key.
 */

export const DESIGNER_STEPS = ['photo', 'room', 'job', 'look', 'go'] as const;
export type DesignerStep = (typeof DESIGNER_STEPS)[number];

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
    room: 'Tatva AI picks the room when your photo makes it clear. Change it if it is wrong.',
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
  sentenceHint: 'For example: warm, calm, kid friendly',
  next: 'Next',
  skip: 'Skip',
  go: 'Design my room',
  back: 'Back',
  close: 'Close',
  needPhoto: 'Add a photo to go on.',
  offline: 'Connect to the internet to design your room. Your choices are kept.',
  label: AI_CONCEPT_LABEL,
  planNote: 'A picture is an idea, not a plan. Sizes are never read from it.',
  assumedTitle: 'We will use',
  startFailed: 'The design did not start. Your choices are kept. Try again.',
  saveFailed: 'Your choices were not saved. Check the connection and try again.',
  loadFailed: 'Your redesign could not be opened. Check the connection, or start again.',
  newPhoto: 'Start with a new photo',
  /** QA-02 AC-8: every read or send that fails can be asked again where it failed. */
  tryAgain: 'Try again',
  ideaFailed: 'The idea did not load, so its look is not used yet.',
  allowanceFailed: 'We could not read how many designs you have left.',
  tooSmall: 'This photo is too small. Try one that shows the whole room.',
  /** FR-7: signed out, a sample room and every choice; only making the design asks for sign-in. */
  guestPhoto: 'Try it with a sample room. Sign in to use a photo of your own room.',
  guestSignIn: 'Sign in',
  guestGo: 'Sign in to design',
  guestGoNote:
    'Your sample room and choices are kept while you sign in. Nothing has been sent yet.',
  guestKeptTitle: 'Your choices are kept',
  guestKeptBody: (room: string) =>
    `Go on with the sample room "${room}", or use a photo of your own room below.`,
  guestUse: 'Use this sample room',
  fromIdeaTitle: 'Started from an idea',
  /** The maker's picture is theirs, so it is never sent to a provider. */
  fromIdeaBody: (title: string, maker: string) =>
    `"${title}" by ${maker}. We set the room and the look from it. The picture itself is not sent to Tatva AI.`,
  ideaDoor: 'Redesign with Tatva AI',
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
 * AI-03 (FR-5, FR-7; `mvx_ai_looks`): the Look step's three one-line choices and their words, the
 * same as in the settings of a design. A budget feel is a word, never an amount.
 */
export const LOOK_OPTION_COPY = {
  mood: 'Colour mood',
  furnishing: 'Furnishing',
  budget: 'Budget feel',
  vastu: 'Vastu guidance',
  auto: 'Auto',
  notSet: 'Not set',
  on: 'On',
  off: 'Off',
  change: 'Change',
  done: 'Done',
  /** Signed out there is no design yet, so the direction is asked after sign-in. */
  vastuLater: 'You can say which way the wall faces once you have signed in.',
} as const;

const MOOD_WORDS = {
  warm_neutrals: 'Warm neutrals',
  cool_neutrals: 'Cool neutrals',
  earthy: 'Earthy',
  light_airy: 'Light and airy',
  deep_moody: 'Deep and moody',
  bold_accents: 'Bold accents',
} as const satisfies Record<Exclude<WorkspaceSettings['colour_mood'], 'auto' | undefined>, string>;
const FURNISHING_WORDS = {
  empty: 'Empty',
  minimal: 'Minimal',
  moderate: 'Moderate',
  full: 'Full',
} as const satisfies Record<Exclude<WorkspaceSettings['furnishing'], 'auto' | undefined>, string>;
export const BUDGET_FEEL_WORDS = {
  simple: 'Simple',
  mid: 'Mid',
  premium: 'Premium',
} as const satisfies Record<WorkspaceBudgetBand, string>;

export const moodWord = (s: WorkspaceSettings): string =>
  s.colour_mood && s.colour_mood !== 'auto' ? MOOD_WORDS[s.colour_mood] : LOOK_OPTION_COPY.auto;
export const budgetFeelWord = (band: WorkspaceBudgetBand | null): string =>
  band ? BUDGET_FEEL_WORDS[band] : LOOK_OPTION_COPY.notSet;
export const vastuWord = (s: WorkspaceSettings): string =>
  s.vastu === 'on' ? LOOK_OPTION_COPY.on : LOOK_OPTION_COPY.off;

/** FR-5: what a room preset filled is said too; a choice left at Auto, or off, has no line. */
function lookRows(
  s: WorkspaceSettings,
  band: WorkspaceBudgetBand | null,
): { label: string; value: string }[] {
  const rows: { label: string; value: string }[] = [];
  if (s.colour_mood && s.colour_mood !== 'auto')
    rows.push({ label: LOOK_OPTION_COPY.mood, value: moodWord(s) });
  if (s.furnishing && s.furnishing !== 'auto')
    rows.push({ label: LOOK_OPTION_COPY.furnishing, value: FURNISHING_WORDS[s.furnishing] });
  if (band) rows.push({ label: LOOK_OPTION_COPY.budget, value: BUDGET_FEEL_WORDS[band] });
  if (s.vastu === 'on') rows.push({ label: LOOK_OPTION_COPY.vastu, value: LOOK_OPTION_COPY.on });
  return rows;
}

/**
 * FR-3: the summary on step 5 says what was assumed, one line per choice, in the order of the steps.
 * `styleName` is the chosen style's display name (null for Auto). `looks` is given only while
 * `mvx_ai_looks` is on: then the mood, furnishing, budget feel and Vastu are said as well.
 */
export function assumptions(
  s: WorkspaceSettings,
  input: {
    styleName: string | null;
    job: DesignerJob;
    looks?: { band: WorkspaceBudgetBand | null } | undefined;
  },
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
  if (input.looks) rows.push(...lookRows(s, input.looks.band));
  if (s.prompt?.trim()) rows.push({ label: 'Your words', value: s.prompt.trim() });
  return rows;
}

/** The same summary as one sentence, for TalkBack and the accessible name of Go. */
export const assumptionsLine = (rows: readonly { label: string; value: string }[]) =>
  rows.map((r) => `${r.label}: ${r.value}`).join('. ') + '.';

// ---- the sample rooms (`GET /workspace/samples`) ---------------------------------------------

/** The four Tatva-owned sample rooms, bundled with the phone app and served by the web host. */
export const WORKSPACE_SAMPLE_ROOMS = [
  { id: 'living-evening-window', label: 'Living room wall', room_type: 'living' },
  { id: 'bedroom-panelled-headboard', label: 'Bedroom wall', room_type: 'bedroom_master' },
  { id: 'living-panelled-cove', label: 'Panelled wall', room_type: 'living' },
  { id: 'living-arch-serene', label: 'Arched living wall', room_type: 'living' },
] as const satisfies readonly { id: string; label: string; room_type: WorkspaceRoomType }[];
export const WorkspaceSampleId = z.enum(WORKSPACE_SAMPLE_ROOMS.map((s) => s.id));
export type WorkspaceSampleId = z.infer<typeof WorkspaceSampleId>;

/** The sample with this file name ("living-evening-window.jpg"), or null. */
export const sampleRoomOf = (file: string | null | undefined) =>
  WORKSPACE_SAMPLE_ROOMS.find((s) => `${s.id}.jpg` === file) ?? null;

/** The sha256 of each sample file, in the order above: the same bytes on the phone and the web. */
const SAMPLE_ROOM_SHA256: readonly string[] = [
  'da36e5e311649c07b661c84dbcfb0933be35e65f41db581d230f5739af181723',
  'e3a2fd8c14815da4e278151705024fd572915ec604e609ee833f70efe4b01c47',
  'dc40af4e7400e776233dd21bfd475fdf6dd5856bd46280f938d6c9d46eb9ab24',
  '5d5da3cba2e593165307c47809d650654a585c1c4a5bc09b6bde704dbdf4e266',
];
/** Whether a photo is a built-in sample itself, by its bytes, never by what an app says it is. */
export const isSampleRoomPhoto = (sha256: string | null | undefined): boolean =>
  !!sha256 && SAMPLE_ROOM_SHA256.includes(sha256);

/** `GET /workspace/samples` (public): pure data, readable signed out. */
export const WorkspaceSampleList = z
  .object({
    items: z.array(
      z
        .object({
          id: WorkspaceSampleId,
          label: z.string(),
          room_type: WorkspaceRoomType,
          /** The picture's path on the public web host. */
          image_path: z.string(),
        })
        .strict(),
    ),
  })
  .strict();
export type WorkspaceSampleList = z.infer<typeof WorkspaceSampleList>;

export const workspaceSampleList = (): WorkspaceSampleList => ({
  items: WORKSPACE_SAMPLE_ROOMS.map((s) => ({ ...s, image_path: `/wall-samples/${s.id}.jpg` })),
});

// ---- where a design started (`source` on `POST /workspace/projects`) --------------------------

export const WorkspaceDesignSource = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('idea'), id: z.uuid() }).strict(),
  z.object({ kind: z.literal('moodboard'), id: z.uuid() }).strict(),
  z.object({ kind: z.literal('sample'), id: WorkspaceSampleId }).strict(),
]);
export type WorkspaceDesignSource = z.infer<typeof WorkspaceDesignSource>;

/** New designs a member can start in 24 hours while the guided flow is on (section 8). */
export const DESIGNS_PER_DAY = 20;

// ---- the photo (FR-4) --------------------------------------------------------------------------

/**
 * The long edge a photo is resized to before it is sent, the shortest side that is accepted, and
 * the size the phone aims for, so it goes up in 6 seconds on a slow connection (AI-01 AC-3).
 */
export const DESIGNER_PHOTO = { maxEdge: 1536, minShortEdge: 512, aimBytes: 200_000 } as const;
export const photoTooSmall = (w: number | null | undefined, h: number | null | undefined) =>
  !!w && !!h && Math.min(w, h) < DESIGNER_PHOTO.minShortEdge;

/** A draft is offered only while it is newer than 24 hours (FR-8). */
export const DESIGNER_DRAFT_TTL_MS = 24 * 60 * 60 * 1000;

export function draftLive(savedAt: string, now = Date.now()): boolean {
  const t = Date.parse(savedAt);
  return Number.isFinite(t) && now - t <= DESIGNER_DRAFT_TTL_MS;
}
