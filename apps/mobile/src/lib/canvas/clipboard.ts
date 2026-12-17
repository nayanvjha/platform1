import type { scene } from '@tatva/core';
import { useSyncExternalStore } from 'react';

/**
 * SMC-04: what was copied on a canvas, kept in this app while it runs, so it can be pasted on another
 * canvas. Never the phone's own clipboard: other apps can read that one.
 */
let held: scene.ClipboardData | null = null;
const listeners = new Set<() => void>();

export function hold(data: scene.ClipboardData | null) {
  held = data;
  for (const l of listeners) l();
}

export const useHeld = () =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => held,
  );
