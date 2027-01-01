import { AI_CONCEPT_LABEL } from './ai-label';
import { z } from './zod';
import { colourName, deltaE76 } from './colour-names';
import { STYLE_SPECS } from './style-specs';
import {
  EditKind,
  FloorMaterial,
  LightFixtures,
  MaskSelection,
  SURFACE_STEPS_MAX,
  SurfaceLabel,
  TimeOfDay,
  WORKSPACE_PROMPT_MAX,
  type WallFinish,
  type WorkspaceEditSurfaces,
  type WorkspaceSegment,
} from './workspace';

/*
 * AI-06 (TATVA-MVP-EXPERIENCE, `mvx_ai_surfaces`): "Surfaces and light" on a finished picture. One
 * press asks for up to three changes (walls, an accent wall, the floor, the ceiling, cabinet fronts,
 * the light). The server turns the choices into fixed instructions; no words of the member are sent.
 * It is one run that makes one new picture: every change uses one edit, all of them are used when
 * the picture is made and none when it is not. Shared by the phone, the web, the API and the worker
 * so the words, the cost line and the count cannot drift apart.
 */

const id = z.uuid();
const Hex = z
  .string()
  .regex(/^#[0-9a-f]{6}$/i)
  .transform((h) => h.toLowerCase());

/** The words asked of tap-to-select for each surface; the first one found is used. */
export const SURFACE_SEGMENTS: Record<SurfaceLabel, readonly string[]> = {
  walls: ['wall', 'walls'],
  accent_wall: ['accent wall', 'feature wall'],
  floor: ['floor', 'flooring'],
  ceiling: ['ceiling'],
  cabinet_fronts: ['cabinet', 'cabinets', 'kitchen cabinet', 'wardrobe'],
};
/** What `POST .../segments` asks for on top of the reading's labels when `surfaces` is set. */
export const SURFACE_SEGMENT_LABELS = SurfaceLabel.options.map((s) => SURFACE_SEGMENTS[s][0]!);

/** The found segment of a surface, or null ("Not found in this photo"). */
export function surfaceSegment<T extends Pick<WorkspaceSegment, 'label'>>(
  surface: SurfaceLabel,
  segments: readonly T[],
): T | null {
  for (const word of SURFACE_SEGMENTS[surface]) {
    const hit = segments.find((s) => s.label.toLowerCase() === word);
    if (hit) return hit;
  }
  return null;
}

/** The ceiling's own choice beside a colour: a lighter shade of what is there. */
export const CeilingChoice = z.enum(['lighter']);
/** Finishes a person can lay on a wall here (`keep` and plain `paint` are not changes). */
export const SURFACE_WALL_FINISHES = [
  'wallpaper',
  'wood_panelling',
  'textured_plaster',
  'stone_cladding',
] as const satisfies readonly WallFinish[];
export const SURFACE_FLOORS = FloorMaterial.options.filter((f) => f !== 'keep');

export const SurfaceChange = z
  .object({
    label: SurfaceLabel,
    colour_hex: Hex.optional(),
    floor: FloorMaterial.exclude(['keep']).optional(),
    wall_finish: z.enum(SURFACE_WALL_FINISHES).optional(),
    /** A named finish of Tatva's catalogue to go with `wall_finish` or `floor`. */
    finish: z.string().min(1).max(60).optional(),
    ceiling: CeilingChoice.optional(),
    /** The area the member marked by hand, when the surface was not found in the photo. */
    selection: MaskSelection.optional(),
  })
  .strict()
  .superRefine((s, ctx) => {
    const issue = (message: string, path: string) =>
      ctx.addIssue({ code: 'custom', message, path: [path] });
    const chosen = [s.colour_hex, s.floor, s.wall_finish, s.ceiling].filter((v) => v !== undefined);
    if (chosen.length !== 1) issue('one_change_per_surface', 'label');
    if (s.floor && s.label !== 'floor') issue('floor_only', 'floor');
    if (s.label === 'floor' && s.colour_hex) issue('floor_takes_material', 'colour_hex');
    if (s.wall_finish && s.label !== 'walls' && s.label !== 'accent_wall')
      issue('walls_only', 'wall_finish');
    if (s.ceiling && s.label !== 'ceiling') issue('ceiling_only', 'ceiling');
    if (s.finish && !s.wall_finish && !s.floor) issue('finish_needs_material', 'finish');
  });
export type SurfaceChange = z.infer<typeof SurfaceChange>;

export const SurfaceLight = z
  .object({ time_of_day: TimeOfDay, fixtures: LightFixtures })
  .strict()
  .refine((l) => l.time_of_day !== 'auto' || l.fixtures !== 'auto', { message: 'light_unchanged' });
export type SurfaceLight = z.infer<typeof SurfaceLight>;

/** `POST /workspace/projects/:id/surface-edits`. */
export const SurfaceEditsRequest = z
  .object({
    base_version_id: id,
    surfaces: z.array(SurfaceChange).max(SURFACE_STEPS_MAX).default([]),
    light: SurfaceLight.optional(),
    nonce: z.string().min(16).max(64),
    /** The number of edits the cost line named when the person pressed; anything else is refused. */
    confirmed_uses: z.number().int().min(1).max(SURFACE_STEPS_MAX),
  })
  .strict()
  .superRefine((b, ctx) => {
    const issue = (message: string, path: string) =>
      ctx.addIssue({ code: 'custom', message, path: [path] });
    const n = surfaceUses(b);
    if (n === 0) issue('nothing_chosen', 'surfaces');
    if (n > SURFACE_STEPS_MAX) issue('too_many_changes', 'surfaces');
    if (n > 0 && b.confirmed_uses !== n) issue('uses_not_confirmed', 'confirmed_uses');
    if (new Set(b.surfaces.map((s) => s.label)).size !== b.surfaces.length)
      issue('surface_repeated', 'surfaces');
  });
export type SurfaceEditsRequest = z.infer<typeof SurfaceEditsRequest>;

/** 202 of `surface-edits`: one edit row and one run, however many changes it makes. */
export const SurfaceEditsResponse = z
  .object({ edit_id: id, run_id: id, uses: z.number().int().min(1).max(SURFACE_STEPS_MAX) })
  .strict();
export type SurfaceEditsResponse = z.infer<typeof SurfaceEditsResponse>;

/** How many edits a choice uses: one for each surface, one for the light. */
export const surfaceUses = (b: { surfaces: readonly unknown[]; light?: unknown }): number =>
  b.surfaces.length + (b.light ? 1 : 0);

const SURFACE_NAMES: Record<SurfaceLabel, string> = {
  walls: 'Walls',
  accent_wall: 'Accent wall',
  floor: 'Floor',
  ceiling: 'Ceiling',
  cabinet_fronts: 'Cabinet fronts',
};
const FLOOR_NAMES: Record<FloorMaterial, string> = {
  keep: 'Keep',
  vitrified_tile: 'Vitrified tile',
  marble: 'Marble',
  wood: 'Wood',
  terrazzo: 'Terrazzo',
  stone: 'Stone',
  polished_concrete: 'Polished concrete',
};
const WALL_NAMES: Record<WallFinish, string> = {
  keep: 'Keep',
  paint: 'Paint',
  wallpaper: 'Wallpaper',
  wood_panelling: 'Wood panelling',
  textured_plaster: 'Textured plaster',
  stone_cladding: 'Stone cladding',
};
const TIME_NAMES: Record<TimeOfDay, string> = {
  auto: 'As it is',
  morning: 'Morning',
  daylight: 'Daylight',
  golden_hour: 'Golden hour',
  evening: 'Evening',
  night: 'Night',
};
const LAMP_NAMES: Record<LightFixtures, string> = {
  auto: 'As they are',
  off: 'Off',
  warm: 'Warm',
  mixed: 'Mixed',
};

/** Every word the panel shows, the same on the phone and the web. */
export const SURFACE_COPY = {
  title: 'Surfaces and light',
  intro: 'Choose up to 3 changes, then preview them on this picture.',
  surfaces: SURFACE_NAMES,
  floors: FLOOR_NAMES,
  walls: WALL_NAMES,
  times: TIME_NAMES,
  lamps: LAMP_NAMES,
  tabSurfaces: 'Surfaces',
  tabLight: 'Light',
  colour: 'Colour',
  finish: 'Finish',
  finishName: 'Named finish',
  noFinishName: 'Any',
  material: 'Material',
  ceilingLighter: 'Lighter',
  keep: 'Keep as it is',
  fromProject: 'From this project',
  fromStyle: 'From this style',
  /** FR-2: the colours of one of the member's moodboards, offered beside the project's own. */
  moodboard: "Use a moodboard's colours",
  otherMoodboard: 'Choose another moodboard',
  chooseMoodboard: 'Your moodboards',
  fromMoodboard: (title: string) => `From ${title}`,
  moodboardLoading: 'Loading your moodboards',
  moodboardColoursLoading: 'Loading its colours',
  moodboardFailed: 'Your moodboards could not load. Try again.',
  moodboardColoursFailed: 'Its colours could not load. Try again.',
  moodboardsNone: 'You have no moodboard yet.',
  moodboardNoColours: 'This moodboard has no colours on it. Add colour swatches to it first.',
  moodboardOffline: 'You are offline. Moodboards need a connection.',
  recent: 'Used lately',
  basics: 'Everyday colours',
  timeOfDay: 'Time of day',
  lampWarmth: 'Lamp warmth',
  early: 'Early',
  earlyNote:
    'Changing the light is early. It changes the picture only and does not measure daylight.',
  find: 'Find walls and floor',
  findNote: 'This does not use an edit.',
  finding: 'Finding walls and floor',
  notFound: 'Not found in this photo',
  noneFound:
    'We could not find the walls in this photo. Try a clearer photo or mark them yourself.',
  notSetUp: 'Finding surfaces is not set up yet. Mark the area on the picture yourself.',
  mark: 'Mark it on the picture',
  marked: 'Marked by you',
  markAgain: 'Mark again',
  markDone: 'Use this area',
  markFirst: 'Mark the area on the picture first.',
  tooMany: 'You can change 3 things in one go.',
  paintNote: 'Colour on screen can look different from real paint.',
  vastuTitle: 'Vastu for this wall',
  vastuNote: 'Vastu interpretations differ; this is guidance, not certification.',
  preview: 'Preview',
  previewing: 'Making your preview',
  previewNote: 'The edits are used when the preview is made, even if you do not apply it.',
  confirmTitle: 'Make this preview?',
  confirm: 'Make the preview',
  notNow: 'Not now',
  apply: 'Apply',
  applied: 'Applied. The earlier picture is still in History.',
  reset: 'Reset',
  resetHint: 'Goes back to the picture you started from',
  cancel: 'Cancel',
  tryAgain: 'Try again',
  youChose: 'You chose',
  cameOutAs: 'Came out as',
  different: 'The colour came out a little different from the one you chose.',
  before: 'Before',
  after: 'After',
  failed: 'The change did not work. No edit was used.',
  lost: 'We could not reach Tatva. Check your internet and press again. You will not be charged twice.',
  offline: 'Connect to the internet to change surfaces.',
  open: 'Surfaces and light',
  choose: 'Choose a change first.',
  editsNotSetUp: 'Changing a picture is not set up yet.',
  busy: 'A change is being made. Wait for it to finish.',
  close: 'Close',
  clear: 'Clear',
  notEnough: 'You do not have enough edits left for this. Choose fewer changes.',
  label: AI_CONCEPT_LABEL,
} as const;

/** The cost line before a press. */
export const surfaceUsesLine = (n: number): string =>
  n === 1 ? 'This uses 1 edit.' : `This uses ${n} edits.`;

/** What the member changed on one surface, in plain words ("Walls: emerald"). */
export function surfaceChangeWords(s: SurfaceChange, finishName?: string | null): string {
  const what = s.colour_hex
    ? colourName(s.colour_hex)
    : s.floor
      ? FLOOR_NAMES[s.floor].toLowerCase()
      : s.wall_finish
        ? WALL_NAMES[s.wall_finish].toLowerCase()
        : 'lighter';
  return `${SURFACE_NAMES[s.label]}: ${what}${finishName ? ` (${finishName})` : ''}`;
}
export const surfaceLightWords = (l: SurfaceLight): string =>
  `Light: ${[
    l.time_of_day !== 'auto' ? TIME_NAMES[l.time_of_day].toLowerCase() : null,
    l.fixtures !== 'auto'
      ? l.fixtures === 'off'
        ? 'lamps off'
        : `${LAMP_NAMES[l.fixtures].toLowerCase()} lamps`
      : null,
  ]
    .filter(Boolean)
    .join(', ')}`;

/** One change as the worker runs it. `words` are for the member, `instruction` for the model. */
export const SurfaceStep = z
  .object({
    surface: SurfaceLabel.nullable(),
    kind: EditKind,
    scope: z.enum(['local', 'whole']),
    instruction: z.string().min(1).max(WORKSPACE_PROMPT_MAX),
    words: z.string().min(1).max(200),
    colour_hex: Hex.nullable(),
    selection: MaskSelection.nullable(),
    label: z.string().max(60).nullable(),
  })
  .strict();
export type SurfaceStep = z.infer<typeof SurfaceStep>;

const TARGET: Record<SurfaceLabel, string> = {
  walls: 'the walls',
  accent_wall: 'the marked wall',
  floor: 'the floor',
  ceiling: 'the ceiling',
  cabinet_fronts: 'the cabinet fronts',
};
const FLOOR_WORDS: Record<FloorMaterial, string> = {
  keep: 'the same floor',
  vitrified_tile: 'large matt vitrified tiles with thin joints',
  marble: 'polished light marble slabs',
  wood: 'warm wood planks',
  terrazzo: 'terrazzo with small stone chips',
  stone: 'natural stone slabs',
  polished_concrete: 'smooth polished concrete',
};
const WALL_WORDS: Record<WallFinish, string> = {
  keep: 'the same finish',
  paint: 'plain matt paint',
  wallpaper: 'a quiet patterned wallpaper',
  wood_panelling: 'vertical wood panelling',
  textured_plaster: 'hand-finished textured plaster',
  stone_cladding: 'natural stone cladding',
};
const TIME_WORDS: Record<TimeOfDay, string> = {
  auto: '',
  morning: 'soft early morning light through the windows',
  daylight: 'clear neutral daylight through the windows',
  golden_hour: 'low warm late afternoon light through the windows',
  evening: 'dim evening light outside the windows',
  night: 'night outside the windows',
};
const LAMP_WORDS: Record<LightFixtures, string> = {
  auto: '',
  off: 'every lamp in the picture switched off',
  warm: 'the lamps already in the picture switched on with warm light',
  mixed: 'the lamps already in the picture switched on, some warm and some neutral',
};

/**
 * The steps of a request, in the order the picture is changed: surfaces first, the light last (it
 * changes the whole picture, so a colour is measured before the light moves it). Instructions are
 * written by code from the choices; a named finish carries only its catalogue name.
 */
export function surfaceSteps(
  body: Pick<SurfaceEditsRequest, 'surfaces' | 'light'>,
  area: (s: SurfaceChange) => { selection: MaskSelection; label: string | null },
  finishName: (id: string) => string | null = () => null,
): SurfaceStep[] {
  const steps = body.surfaces.map((s): SurfaceStep => {
    const { selection, label } = area(s);
    const finish = s.finish ? finishName(s.finish) : null;
    const target = TARGET[s.label];
    const named = finish ? `, in the finish called ${finish}` : '';
    const instruction = s.colour_hex
      ? `Paint ${target} an even ${colourName(s.colour_hex)}, colour ${s.colour_hex}. Keep the light and shadows natural.`
      : s.floor
        ? `Lay ${FLOOR_WORDS[s.floor]} on ${target}${named}, in true perspective. Keep all the furniture and rugs standing on it.`
        : s.wall_finish
          ? `Cover ${target} with ${WALL_WORDS[s.wall_finish]}${named}. Keep everything hung on or standing against it.`
          : `Make ${target} a lighter shade of the colour it has now.`;
    return {
      surface: s.label,
      kind: s.colour_hex || s.ceiling ? 'colour' : 'material',
      scope: 'local',
      instruction,
      words: surfaceChangeWords(s, finish).slice(0, 200),
      colour_hex: s.colour_hex ?? null,
      selection,
      label,
    };
  });
  if (body.light) {
    const words = [TIME_WORDS[body.light.time_of_day], LAMP_WORDS[body.light.fixtures]].filter(
      Boolean,
    );
    steps.push({
      surface: null,
      kind: 'lighting',
      scope: 'whole',
      instruction: `Show the same room with ${words.join(' and ')}. Do not add, move or remove any lamp or window.`,
      words: surfaceLightWords(body.light),
      colour_hex: null,
      selection: null,
      label: null,
    });
  }
  return steps;
}

/**
 * How many uses a run counts: the number of its surface steps, else 1. The API's allowance check,
 * the worker's count and every place that gives a use back read this one function.
 */
export function runUses(capability: string, params: unknown): number {
  if (capability !== 'room_edit' || !params || typeof params !== 'object') return 1;
  const steps = (params as { surface_steps?: unknown }).surface_steps;
  if (!Array.isArray(steps)) return 1;
  return Math.min(SURFACE_STEPS_MAX, Math.max(1, steps.length));
}

/** `ai.surface.max_delta_e` when the setting is absent (CIELAB distance, delta E 1976). */
export const DEFAULT_SURFACE_MAX_DELTA_E = 12;
export const SurfaceMaxDeltaESetting = z.number().min(1).max(100);

/** Staff only, on `ai_run_outputs.checks.surface_colour`: one row for each painted surface. */
export const SurfaceColourCheck = z
  .object({
    surface: SurfaceLabel,
    chosen_hex: z.string(),
    measured_hex: z.string(),
    target_lab: z.array(z.number()).length(3),
    measured_lab: z.array(z.number()).length(3),
    delta_e: z.number().min(0),
    close: z.boolean(),
  })
  .strict();
export type SurfaceColourCheck = z.infer<typeof SurfaceColourCheck>;

/** The member's part of a surface edit, from the run's own steps and the stored checks. */
export function editSurfaces(params: unknown, checks: unknown): WorkspaceEditSurfaces | null {
  const steps = z
    .array(SurfaceStep)
    .min(1)
    .max(SURFACE_STEPS_MAX)
    .safeParse((params as { surface_steps?: unknown } | null)?.surface_steps);
  if (!steps.success) return null;
  const colours = z
    .array(SurfaceColourCheck)
    .safeParse((checks as { surface_colour?: unknown } | null)?.surface_colour);
  return {
    uses: steps.data.length,
    changes: steps.data.map((s) => s.words),
    early_light: steps.data.some((s) => s.kind === 'lighting'),
    colours: colours.success
      ? colours.data.map((c) => ({
          surface: c.surface,
          chosen_hex: c.chosen_hex,
          measured_hex: c.measured_hex,
          close: c.close,
        }))
      : [],
  };
}

/** Everyday wall colours when a project has no palette of its own (Tatva's own list). */
export const SURFACE_BASICS = ['#f4efe4', '#d9c7ab', '#a9b591', '#8aa0b0', '#c0663d', '#1e5a46'];

/** The colours a style carries (AI-03), or none for Auto. */
export const styleColours = (slug: string | null | undefined): string[] => {
  const spec = STYLE_SPECS.find((s) => s.slug === slug);
  return spec ? spec.swatch.map((h) => h.toLowerCase()).slice(0, 8) : [];
};

/** The 8 colours used last on this device, newest first, without repeats. */
export const SURFACE_RECENTS_MAX = 8;
export function addRecentColour(recents: readonly string[], hex: string): string[] {
  const next = hex.toLowerCase();
  return [next, ...recents.filter((h) => h !== next)].slice(0, SURFACE_RECENTS_MAX);
}
export function parseRecentColours(raw: string | null): string[] {
  try {
    const v: unknown = JSON.parse(raw ?? '[]');
    return Array.isArray(v)
      ? v
          .filter((h): h is string => typeof h === 'string' && /^#[0-9a-f]{6}$/.test(h))
          .slice(0, SURFACE_RECENTS_MAX)
      : [];
  } catch {
    return [];
  }
}

/*
 * The choices while a member makes them, the same on the phone and the web. A surface with nothing
 * chosen is absent; the light is `auto` until it is chosen.
 */
export type SurfacePick =
  | { colour_hex: string }
  | { floor: Exclude<FloorMaterial, 'keep'>; finish?: string }
  | { wall_finish: (typeof SURFACE_WALL_FINISHES)[number]; finish?: string }
  | { ceiling: 'lighter' };
export interface SurfaceDraft {
  picks: Partial<Record<SurfaceLabel, SurfacePick>>;
  light: { time_of_day: TimeOfDay; fixtures: LightFixtures };
}
export const EMPTY_SURFACE_DRAFT: SurfaceDraft = {
  picks: {},
  light: { time_of_day: 'auto', fixtures: 'auto' },
};

const lightChosen = (d: SurfaceDraft) =>
  d.light.time_of_day !== 'auto' || d.light.fixtures !== 'auto';
/** The surfaces with something chosen, in the panel's order. */
export const pickedSurfaces = (d: SurfaceDraft): SurfaceLabel[] =>
  SurfaceLabel.options.filter((l) => d.picks[l] !== undefined);
export const draftUses = (d: SurfaceDraft): number =>
  pickedSurfaces(d).length + (lightChosen(d) ? 1 : 0);

/** One surface's choice; null clears it. The choice of a fourth thing is not taken (null). */
export function withPick(
  d: SurfaceDraft,
  label: SurfaceLabel,
  pick: SurfacePick | null,
): SurfaceDraft | null {
  const picks = { ...d.picks };
  if (pick) picks[label] = pick;
  else delete picks[label];
  const next = { ...d, picks };
  return draftUses(next) > SURFACE_STEPS_MAX ? null : next;
}
export function withLight(
  d: SurfaceDraft,
  light: Partial<SurfaceDraft['light']>,
): SurfaceDraft | null {
  const next = { ...d, light: { ...d.light, ...light } };
  return draftUses(next) > SURFACE_STEPS_MAX ? null : next;
}

/** The first chosen surface whose place in the picture is not known yet, or null. */
export const unplacedSurface = (
  d: SurfaceDraft,
  segments: readonly Pick<WorkspaceSegment, 'label'>[],
  marks: Partial<Record<SurfaceLabel, MaskSelection>>,
): SurfaceLabel | null =>
  pickedSurfaces(d).find((l) => !marks[l] && !surfaceSegment(l, segments)) ?? null;

/** The body of a press. `confirmed_uses` is the count the cost line showed. */
export function surfaceEditsBody(
  d: SurfaceDraft,
  marks: Partial<Record<SurfaceLabel, MaskSelection>>,
  press: { base_version_id: string; nonce: string; confirmed_uses: number },
): SurfaceEditsRequest {
  return {
    ...press,
    surfaces: pickedSurfaces(d).map((label) => ({
      label,
      ...d.picks[label],
      ...(marks[label] ? { selection: marks[label] } : {}),
    })),
    ...(lightChosen(d) ? { light: d.light } : {}),
  };
}

/** The choices in words, for the confirm sheet and the version's what-changed list. */
export const draftWords = (
  d: SurfaceDraft,
  finishName: (id: string) => string | null,
): string[] => [
  ...pickedSurfaces(d).map((label) => {
    const pick = d.picks[label]!;
    const finish = 'finish' in pick && pick.finish ? finishName(pick.finish) : null;
    return surfaceChangeWords({ label, ...pick }, finish);
  }),
  ...(lightChosen(d) ? [surfaceLightWords(d.light)] : []),
];

/** Two colours closer than this (CIE76) look like one swatch shown twice. Our own choice. */
const SAME_SWATCH = 5;

/** The colours already in the project: its designs' palettes, then its inspiration pictures'. A
 * shade that looks the same as one already in the row is left out. */
export function projectColours(p: {
  runs: readonly { concepts: readonly { palette: readonly string[] }[] }[];
  references: readonly { analysis: { palette: readonly string[] } | null }[];
}): string[] {
  const all = [
    ...p.runs.flatMap((r) => r.concepts.flatMap((k) => k.palette)),
    ...p.references.flatMap((r) => r.analysis?.palette ?? []),
  ].map((h) => h.toLowerCase());
  const row: string[] = [];
  for (const hex of all)
    if (row.length < 12 && !row.some((kept) => kept === hex || deltaE76(kept, hex) < SAME_SWATCH))
      row.push(hex);
  return row;
}

/** How many colours a moodboard gives the picker: as many as the project's own row. */
export const MOODBOARD_COLOURS_MAX = 12;

/** The colours on a moodboard: its swatches in the order they were placed, each once, none hidden. */
export function moodboardColours(
  elements: readonly { type: string; hidden?: boolean; props: Record<string, unknown> }[],
): string[] {
  const all = elements.flatMap((e) => {
    const hex = Hex.safeParse(
      typeof e.props.hex === 'string' ? e.props.hex.toLowerCase() : undefined,
    );
    return e.type === 'swatch' && !e.hidden && hex.success ? [hex.data] : [];
  });
  return [...new Set(all)].slice(0, MOODBOARD_COLOURS_MAX);
}

/** The moodboard the design already takes pictures from, so its colours are there at once. */
export const designMoodboard = (p: {
  references: readonly { source?: { document_id?: string } }[];
}): string | null => p.references.find((r) => r.source?.document_id)?.source?.document_id ?? null;

/** Whether a catalogue finish can go with this choice (a stone name with stone, never paint). */
const FINISH_FAMILIES: Partial<Record<FloorMaterial | WallFinish, readonly string[]>> = {
  wood: ['wood', 'laminate', 'veneer'],
  wood_panelling: ['wood', 'laminate', 'veneer'],
  marble: ['stone'],
  stone: ['stone'],
  terrazzo: ['stone'],
  stone_cladding: ['stone'],
  vitrified_tile: ['tile'],
};
export function finishesFor<T extends { family: string; surfaces: readonly string[] }>(
  pick: SurfacePick | undefined,
  finishes: readonly T[],
): T[] {
  const what = !pick
    ? null
    : 'floor' in pick
      ? pick.floor
      : 'wall_finish' in pick
        ? pick.wall_finish
        : null;
  const families = what ? FINISH_FAMILIES[what] : undefined;
  if (!families || !pick) return [];
  const on = 'floor' in pick ? 'floor' : 'wall';
  return finishes.filter((f) => families.includes(f.family) && f.surfaces.includes(on)).slice(0, 8);
}
