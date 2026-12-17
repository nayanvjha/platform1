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
/**
 * Every open phone hears of a change within one check, so each waits a random part of this before it
 * reads: 3 s check + 1 s spread + the read itself stays inside the 5 second target.
 */
export const REREAD_SPREAD_MS = 1_000;

let latest: string | null = null;
let stop: (() => void) | null = null;
/** Set when the server asks for a pause (Retry-After): no check is sent before it. */
let quietUntil = 0;
const listeners = new Set<(revision: string) => void>();

async function check(): Promise<void> {
  if (Date.now() < quietUntil) return;
  let revision: string;
  try {
    ({ revision } = await api.request('/discovery/revision', { schema: DiscoveryRevision }));
  } catch (err) {
    quietUntil = Date.now() + retryAfterMs(err);
    throw err;
  }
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

function retryAfterMs(err: unknown): number {
  const s = err instanceof ApiError ? err.details.retry_after_s : undefined;
  return typeof s === 'number' && s > 0 ? s * 1000 : 0;
}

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
    let timer: ReturnType<typeof setTimeout> | null = null;
    const read = (revision: string) => {
      timer = null;
      // An ordinary read may have caught up during the wait.
      if (revision === shown.current) {
        busy = false;
        return;
      }
      run
        .current()
        .then((applied) => {
          if (applied) shown.current = revision;
        })
        .catch((err: unknown) => {
          holdUntil = Date.now() + Math.max(REREAD_HOLD_MS, retryAfterMs(err));
        })
        .finally(() => {
          busy = false;
        });
    };
    const unwatch = watch((revision) => {
      if (busy || revision === shown.current || Date.now() < holdUntil) return;
      busy = true;
      timer = setTimeout(() => read(revision), Math.random() * REREAD_SPREAD_MS);
    });
    return () => {
      unwatch();
      if (timer) clearTimeout(timer);
    };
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
  quietUntil = 0;
  listeners.clear();
}
