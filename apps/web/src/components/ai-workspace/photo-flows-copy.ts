/*
 * AHS-P06.6: the words of the guided photo flows (room renovation, old home renewal, the front of a
 * house). One name per feature everywhere (doc 02 section 14): the Start entry, the settings and
 * the pass bar use these names. Kept apart from `workspace-copy.ts` so parallel parts do not clash.
 */

import type { WorkspacePhotoFlow, WorkspaceRoomState } from '@tatva/contracts';
import { AI_INTAKE_MAX_BYTES, AI_INTAKE_MIN_EDGE } from '@/components/ai-helpers/ai-model';

export const FLOW_NAMES: Record<WorkspacePhotoFlow, string> = {
  room_renovation: 'Renovate a room',
  old_home_renewal: 'Renew an old home',
  exterior_redesign: 'Redesign the outside of a house',
};

export const FLOW_BODIES: Record<WorkspacePhotoFlow, string> = {
  room_renovation:
    'A bare or empty room: Tatva AI empties it first, you pick the picture to keep, then it designs the room.',
  old_home_renewal:
    'An old room: Tatva AI can clean it up first, then renews the surfaces and the look.',
  exterior_redesign:
    'A photo of the front of a house: Tatva AI changes the facade and keeps the building as it is.',
};

const mb = Math.round(AI_INTAKE_MAX_BYTES / (1024 * 1024));

export const PHOTO_FLOWS_COPY = {
  start_title: 'Guided photo designs',
  intake: `JPEG, PNG or WebP, up to ${mb} MB, at least ${AI_INTAKE_MIN_EDGE} pixels on the short side.`,
  exterior_privacy:
    'Take the photo from your side of the street with no people, vehicles or house numbers in it. Your photo stays private.',
  building_state_title: 'What is this building now?',
  building_state_help: 'Tatva AI uses this to finish, refresh or renew the facade.',
  first_pass_old: 'Clean up the room first',
  first_pass_old_help: 'Tatva AI first clears clutter and loose things, then you choose.',
  first_pass_empty_help:
    'Tatva AI first empties the room, then you choose which picture to design.',
  pass_one_running: 'Step 1 of 2: emptying the room',
  pass_one_running_old: 'Step 1 of 2: cleaning up the room',
  pass_one_done:
    'Step 1 of 2 is ready. Pick the picture to design from, then continue, or skip to design from your own photo.',
  continue: 'Continue from this',
  skip: 'Skip',
  pass_two: 'Step 2 of 2: the design',
} as const;

/** "This makes N pictures" before Generate: each pass makes `concepts` pictures. */
export function pictureCountLine(concepts: number, passes: 1 | 2): string {
  const n = concepts * passes;
  const words = n === 1 ? 'This makes 1 picture.' : `This makes ${n} pictures.`;
  return passes === 2 ? `${words} ${concepts} in each of 2 steps.` : words;
}

/** The building states the front of a house offers ("Furnished" is a room word). */
export const BUILDING_STATE_WORDS: Partial<Record<WorkspaceRoomState, string>> = {
  bare_shell: 'Bare structure',
  finished_empty: 'Finished, plain',
  old: 'Old, needs renewal',
};
