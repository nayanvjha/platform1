import { DiscoveryRevision } from '@tatva/contracts';
import { useCallback, useEffect, useRef } from 'react';
import { api, ApiError } from './api';
import { startPolling } from './poll-loop';
import { useScreenInFront } from './screen-focus';

/**
 * Keeps open marketplace screens current without a restart (TATVA-DOCS/51 build spec B). While one
 * is in front, the phone asks every 3 seconds for one small value that changes when the marketplace
 * changes, and a screen reads its own data again, silently, when the value is not the one it was
 * read at. One loop serves every screen, and it stops when none is in front.
 */
export const REVISION_POLL_MS = 3_000;
/** After a silent read fails, how long that screen waits before it tries again. */
export const REREAD_HOLD_MS = 15_000;

let latest: string | null = null;
let stop: (() => void) | null = null;
const listeners = new Set<(revision: string) => void>();

async function check(): Promise<void> {
  const { revision } = await api.request('/discovery/revision', { schema: DiscoveryRevision });
  latest = revision;
  // Every answer, not only a new one: a screen whose last read failed tries again.
  for (const listener of [...listeners]) listener(revision);
}

function watch(listener: (revision: string) => void): () => void {
  listeners.add(listener);
  if (stop) {
    if (latest !== null) listener(latest);
  } else {
    stop = startPolling(check, { intervalMs: REVISION_POLL_MS });
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      stop?.();
      stop = null;
    }
  };
}

/** The last value heard. Note it before a read starts: the answer is at least that new. */
export const revisionNow = (): string | null => latest;

const holdFor = (err: unknown): number => {
  const s = err instanceof ApiError ? err.details.retry_after_s : undefined;
  return Math.max(REREAD_HOLD_MS, typeof s === 'number' ? s * 1000 : 0);
};

/**
 * Calls `reread` when the marketplace moved past what this screen shows. `reread` answers false when
 * it did not apply (the screen's own read is running, or overtook it), and throws when it failed;
 * neither is shown to the person, and both are tried again later. The returned function records the
 * revision an ordinary read started at, once that read has succeeded.
 */
export function useLiveReread(
  enabled: boolean,
  reread: () => Promise<boolean>,
): (revision: string | null) => void {
  const front = useScreenInFront();
  const shown = useRef<string | null>(null);
  const run = useRef(reread);
  useEffect(() => {
    run.current = reread;
  });
  const on = enabled && front;
  useEffect(() => {
    if (!on) return undefined;
    let busy = false;
    let holdUntil = 0;
    return watch((revision) => {
      if (busy || revision === shown.current || Date.now() < holdUntil) return;
      busy = true;
      run
        .current()
        .then((applied) => {
          if (applied) shown.current = revision;
        })
        .catch((err: unknown) => {
          holdUntil = Date.now() + holdFor(err);
        })
        .finally(() => {
          busy = false;
        });
    });
  }, [on]);
  return useCallback((revision) => {
    shown.current = revision;
  }, []);
}

/** Tests only. */
export function resetLiveMarketplace(): void {
  stop?.();
  stop = null;
  latest = null;
  listeners.clear();
}
