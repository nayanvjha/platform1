import type { BoardLikedAspect } from '@tatva/contracts';

export interface SaveDraft {
  liked: BoardLikedAspect[];
  note: string;
  /** The board that was picked; null when the save was going to make the first one. */
  boardId: string | null;
  inSection: boolean;
}

/**
 * UX-06 FR-8: a save pressed while signed out is done after the sign-in. The idea waits in this
 * browser tab only (session storage), for 30 minutes, and is taken once. It is never part of an
 * address: a link someone sends can open an idea, but it can never save one.
 */
export interface PendingSave {
  ideaId: string;
  at: number;
  /** The session ended with the sheet open: it opens again with what was chosen, and saves nothing. */
  draft?: SaveDraft;
}

const KEY = 'tatva.save.pending';
export const PENDING_SAVE_MS = 30 * 60_000;

export function keepPendingSave(
  ideaId: string,
  draft?: PendingSave['draft'],
  now = Date.now(),
): void {
  try {
    const v: PendingSave = { ideaId, at: now, ...(draft ? { draft } : {}) };
    window.sessionStorage.setItem(KEY, JSON.stringify(v));
  } catch {
    // Storage is blocked: after the sign-in the person presses Save again.
  }
}

/** The save waiting for this idea, removed as it is read; null for another idea or an old one. */
export function takePendingSave(ideaId: string, now = Date.now()): PendingSave | null {
  try {
    const raw = window.sessionStorage.getItem(KEY);
    if (!raw) return null;
    window.sessionStorage.removeItem(KEY);
    const v = JSON.parse(raw) as Partial<PendingSave> | null;
    if (v?.ideaId !== ideaId || typeof v.at !== 'number') return null;
    const age = now - v.at;
    return age >= 0 && age <= PENDING_SAVE_MS ? (v as PendingSave) : null;
  } catch {
    return null;
  }
}
