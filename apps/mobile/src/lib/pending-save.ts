import type { SaveTarget } from '@/components/canvas/SaveToBoard';

/**
 * UX-06 FR-8: what a signed-out visitor tapped Save on. In memory only, like the rest of the
 * sign-in flow. The screen they come back to signed in saves it for them, once. Coming back
 * still signed out, or after half an hour, forgets it, so a later sign-in never saves by surprise.
 */
const KEEP_MS = 30 * 60 * 1000;
let kept: { returnTo: string; target: SaveTarget; at: number } | null = null;

export const pendingSave = {
  keep(returnTo: string, target: SaveTarget, now = Date.now()): void {
    kept = { returnTo, target, at: now };
  },
  /** The thing to save on this screen, once; null when there is none. */
  take(returnTo: string, now = Date.now()): SaveTarget | null {
    if (kept?.returnTo !== returnTo) return null;
    const { target, at } = kept;
    kept = null;
    return now - at <= KEEP_MS ? target : null;
  },
  drop(): void {
    kept = null;
  },
};
