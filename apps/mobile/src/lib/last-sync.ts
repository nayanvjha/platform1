import { useSyncExternalStore } from 'react';

/**
 * UX-03 (kit OfflinePanel, "Last synced HH:MM"): when the phone last heard a good answer from the
 * server, for the whole app. The request layer marks it (`api/index.ts` onSuccess); a copy read
 * from the phone while offline does not count. Memory only: after a restart it is unknown until
 * the first answer, and the strip then says the line without a time rather than guess one.
 */
let at: Date | null = null;
const listeners = new Set<() => void>();

export function markSynced(when: Date = new Date()): void {
  at = when;
  listeners.forEach((l) => l());
}

export function lastSyncAt(): Date | null {
  return at;
}

/**
 * A good answer reached the request layer. The phone's own web cache can give a recent one with no
 * network at all, so it counts as heard only while the phone is online (seen on the test phone,
 * 26 Dec 2026: "Last synced 14:40" with the network off since 14:39).
 */
export async function heardAnswer(offline: () => Promise<boolean>): Promise<void> {
  const when = new Date();
  if (!(await offline())) markSynced(when);
}

/** For tests: forget the time. */
export function resetLastSync(): void {
  at = null;
  listeners.forEach((l) => l());
}

function subscribe(l: () => void): () => void {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

export function useLastSync(): Date | null {
  return useSyncExternalStore(subscribe, lastSyncAt, lastSyncAt);
}
