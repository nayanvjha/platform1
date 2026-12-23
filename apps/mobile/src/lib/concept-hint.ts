import * as SecureStore from 'expo-secure-store';
import { featureOn, type Features } from './features';
import { loadSavedLinks } from './from-boards';
import { spineOn } from './project-spine';

/**
 * PT-04 FR-9: after the fifth thing in a board that is in a home project, the save toast adds one
 * line, at most once per board. Board ids only are kept, on this phone; a reinstall may show it
 * again, which is harmless.
 */
export const CONCEPT_AT = 5;
const KEY = 'tatva.save.concept-hint';
/** SecureStore values stay small: the oldest boards fall off first. */
const KEEP = 40;

async function shown(): Promise<string[]> {
  try {
    const raw: unknown = JSON.parse((await SecureStore.getItemAsync(KEY)) ?? '[]');
    return Array.isArray(raw) ? raw.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

/** The line is due: the journey is on, the board is in a project, and it was not shown before. */
export async function conceptHintDue(
  features: Features,
  boardId: string,
  itemCount: number,
): Promise<boolean> {
  if (itemCount < CONCEPT_AT || !featureOn(features, 'smc_journey') || !spineOn(features)) {
    return false;
  }
  if ((await shown()).includes(boardId)) return false;
  try {
    return (await loadSavedLinks()).byBoard.has(boardId);
  } catch {
    // Not known to be in a project: say nothing.
    return false;
  }
}

export async function conceptHintShown(boardId: string): Promise<void> {
  try {
    const before = (await shown()).filter((id) => id !== boardId);
    await SecureStore.setItemAsync(KEY, JSON.stringify([...before, boardId].slice(-KEEP)));
  } catch {
    // It may show once more.
  }
}
