import { useSyncExternalStore } from 'react';

/**
 * How tall the offline strip is while it shows (0 when it does not). The strip is drawn once for
 * the whole app, under the app bar; the bar leaves this much room, so the strip never covers the
 * page's first lines.
 */
let height = 0;
const listeners = new Set<() => void>();

export function setOfflineStripHeight(next: number): void {
  const rounded = Math.ceil(next);
  if (rounded === height) return;
  height = rounded;
  listeners.forEach((l) => l());
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};
const snapshot = () => height;

export function useOfflineStripHeight(): number {
  return useSyncExternalStore(subscribe, snapshot, snapshot);
}
