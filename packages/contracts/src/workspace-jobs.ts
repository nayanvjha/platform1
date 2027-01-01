/*
 * AI-04 (TATVA-MVP-EXPERIENCE), `mvx_ai_modes`: the two plain jobs "Furnish an empty room" and
 * "Redesign what is there", shared by the phone, the web and the API so the words and the settings
 * a job writes cannot drift apart. No numbers from the reading ever reach a member.
 */

import { applyReadingEdits, type RoomReadingV3, type RoomReadingV3Edits } from './room-photos';
import type { WorkspaceJob, WorkspaceRoomState, WorkspaceSettings } from './workspace';

/** The two jobs of the job step. */
export const MAIN_JOBS = ['redesign', 'furnish'] as const;
/** The jobs behind "More ways" (they need the photo tools). */
export const MORE_JOBS = ['renovate', 'renew', 'soft'] as const;
export const DESIGNER_JOBS = [...MAIN_JOBS, ...MORE_JOBS] as const;
export type DesignerJob = (typeof DESIGNER_JOBS)[number];

export const JOB_COPY = {
  title: 'What do you want?',
  jobs: {
    redesign: {
      name: 'Redesign what is there',
      body: 'A new look for a room you live in: colours, materials and decor.',
    },
    furnish: {
      name: 'Furnish an empty room',
      body: 'A new flat or a cleared room, furnished in your style.',
    },
    renovate: {
      name: 'Renovate a bare room',
      body: 'Tatva AI empties it first, you pick the picture to keep, then it designs the room.',
    },
    renew: {
      name: 'Renew an old room',
      body: 'Tatva AI can clean it up first, then renews the surfaces and the look.',
    },
    soft: {
      name: 'Soft furnishings only',
      body: 'Curtains, cushions, rugs and throws change. Furniture and walls stay.',
    },
  } satisfies Record<DesignerJob, { name: string; body: string }>,
  moreWays: 'More ways',
  fewerWays: 'Fewer ways',
  emptyQuestion: 'This looks like an empty room. Is that right?',
  emptyYes: 'Yes',
  emptyNo: 'No, it has furniture',
  furnishedWarning: 'This room already has furniture. Redesign it instead?',
  switchToRedesign: 'Redesign it instead',
  furnishTitle: 'How much furniture?',
  furnishLevels: {
    minimal: { name: 'Minimal', body: 'Sofa, table, rug' },
    moderate: { name: 'Moderate', body: 'Adds chairs, storage, lamps and some decor' },
    full: { name: 'Full', body: 'A fully styled room with art, plants and accessories' },
  },
  keepFurniture: 'Keep my furniture',
  keepFurnitureOn: 'The furniture in your photo stays.',
  keepFurnitureOff: 'Tatva AI may replace the furniture.',
  whatStaysTitle: 'What stays',
  whatStays: ['Walls', 'Windows', 'Doors', 'Floor', 'Ceiling'],
  furnitureStays: 'Furniture',
  picturesLabel: 'Pictures',
  twoStepCost: 'This uses 2 designs, 1 for each step.',
  captions: { furnish: 'Furnished empty room', redesign: 'Redesigned room' },
  notARoom: 'This does not look like a room. Tatva AI does not design house exteriors yet.',
  scaleNote: 'Furniture sizes are not to scale. Use Plan Studio to place real sizes.',
} as const;

/** The "What stays" row: the furniture is on it exactly while "Keep my furniture" is on. */
export const whatStays = (keepFurniture: boolean): readonly string[] =>
  keepFurniture ? [...JOB_COPY.whatStays, JOB_COPY.furnitureStays] : JOB_COPY.whatStays;

const EMPTY_STATES: readonly WorkspaceRoomState[] = ['bare_shell', 'finished_empty'];

/** The job the settings describe. */
export function jobOf(s: WorkspaceSettings, fallback: DesignerJob = 'redesign'): DesignerJob {
  if (s.photo_flow === 'room_renovation') return 'renovate';
  if (s.photo_flow === 'old_home_renewal') return 'renew';
  if (s.photo_tool === 'soft_furnishing') return 'soft';
  if (s.job) return s.job;
  if (s.room_state) return EMPTY_STATES.includes(s.room_state) ? 'furnish' : 'redesign';
  return fallback;
}

/**
 * A chosen job as settings. Both main jobs keep Strict (walls, windows and doors stay). `room_state`,
 * `job` and `keep_furniture` are written only while the photo tools are on, and the last two only
 * with the job cards (`modes`); the API drops them otherwise.
 */
export function applyJob(
  s: WorkspaceSettings,
  job: DesignerJob,
  photoTools: boolean,
  /** AI-04 (`mvx_ai_modes`): Furnish also asks for some plants and styled accessories. */
  modes = false,
): WorkspaceSettings {
  const {
    room_state: _state,
    photo_flow: _flow,
    photo_tool: _tool,
    job: _job,
    keep_furniture: keep,
    ...rest
  } = s;
  const next: WorkspaceSettings = { ...rest, preservation: 'strict' };
  const unset = (v: string | undefined) => !v || v === 'auto';
  switch (job) {
    case 'furnish':
      next.furnishing = unset(s.furnishing) ? 'moderate' : s.furnishing;
      if (modes && unset(s.plants)) next.plants = 'some';
      if (modes && unset(s.accessories)) next.accessories = 'styled';
      if (photoTools) next.room_state = 'finished_empty';
      if (photoTools && modes) next.job = 'furnish';
      break;
    case 'redesign':
      if (photoTools) next.room_state = 'furnished';
      if (photoTools && modes) {
        next.job = 'redesign';
        // On unless switched off: Strict has always kept the main furniture.
        next.keep_furniture = keep ?? true;
      }
      break;
    // The three extras exist only with the photo tools on.
    case 'renovate':
      if (photoTools)
        Object.assign(next, { photo_flow: 'room_renovation', room_state: 'bare_shell' });
      break;
    case 'renew':
      if (photoTools) Object.assign(next, { photo_flow: 'old_home_renewal', room_state: 'old' });
      break;
    case 'soft':
      if (photoTools)
        Object.assign(next, { photo_tool: 'soft_furnishing', room_state: 'furnished' });
      break;
  }
  return next;
}

/** The furnishing a Furnish job shows as chosen (moderate until changed). */
export const FURNISH_LEVELS = ['minimal', 'moderate', 'full'] as const;
export type FurnishLevel = (typeof FURNISH_LEVELS)[number];
export const furnishLevelOf = (s: WorkspaceSettings): FurnishLevel =>
  (FURNISH_LEVELS as readonly string[]).includes(s.furnishing ?? '')
    ? (s.furnishing as FurnishLevel)
    : 'moderate';

/** The two-step flows ask for two runs (empty or clean first, then the design). */
export const twoStepJob = (job: DesignerJob, photoTools: boolean) =>
  photoTools && (job === 'renovate' || job === 'renew');

const BARE_FLOORS: readonly string[] = ['concrete', 'cement', 'screed', 'bare-concrete'];

/**
 * Fittings a reading may list beside the furniture: a room with only a ceiling fan and a light is
 * still an empty room. A fitted kitchen or bathroom is not on the list.
 */
const FITTING =
  /^(.*-)?(ceiling-fan|exhaust-fan|air-conditioner|ac-unit|split-ac|ceiling-light|wall-light|tube-light|pendant-light|light-fixture|light-bulb|bulb|chandelier|downlight|spotlight|switchboard|switch-board|switch|socket|wiring|curtain-rod|curtain-rail)s?$/;
const movable = (furniture: readonly unknown[]) =>
  furniture.filter((f) => {
    const name = (f as { category?: unknown } | null)?.category;
    return typeof name !== 'string' || !FITTING.test(name.toLowerCase().replace(/[\s_]+/g, '-'));
  });

/**
 * What a finished reading suggests the room is now, with the person's corrections applied. Words
 * only: no score or count leaves this function. Null when the reading cannot say.
 */
export function roomStateSuggestion(
  v3: RoomReadingV3 | null,
  edits?: RoomReadingV3Edits,
): { room_state_suggestion: WorkspaceRoomState; confidence_label: 'likely' | 'unsure' } | null {
  if (!v3) return null;
  const seen = applyReadingEdits(v3, edits);
  const state: WorkspaceRoomState =
    movable(seen.furniture).length > 0
      ? 'furnished'
      : BARE_FLOORS.includes(seen.floor.material ?? '')
        ? 'bare_shell'
        : 'finished_empty';
  return {
    room_state_suggestion: state,
    confidence_label: v3.field_confidence.furniture.level === 'high' ? 'likely' : 'unsure',
  };
}

/**
 * Which card a reading points to: the server's suggestion when it sent one, else the furniture the
 * reading saw. Null until the reading is done.
 */
export function jobSuggestion(
  reading: {
    status: string;
    v3: { furniture: readonly unknown[] } | null;
    room_state_suggestion?: WorkspaceRoomState;
  } | null,
): 'furnish' | 'redesign' | null {
  if (!reading || reading.status !== 'done' || !reading.v3) return null;
  const state = reading.room_state_suggestion;
  if (state) return EMPTY_STATES.includes(state) ? 'furnish' : 'redesign';
  return movable(reading.v3.furniture).length === 0 ? 'furnish' : 'redesign';
}

/** The caption a result states, or null when its run had no job. */
export const jobCaption = (job: WorkspaceJob | undefined | null): string | null =>
  job ? JOB_COPY.captions[job] : null;
