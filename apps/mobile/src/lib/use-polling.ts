import { useEffect, useRef } from 'react';
import { startPolling, type PollLoopOptions } from './poll-loop';

export interface PollingOptions extends PollLoopOptions {
  /** Run only while true (the screen is focused and has what it needs). */
  enabled: boolean;
}

/**
 * Polls `fn` while `enabled` and the app is in the foreground (MVP-D-014, P9.10-2; 10 s in an open
 * thread), with the timing rules of `startPolling`. `fn` may change between renders.
 */
export function usePolling(
  fn: () => Promise<unknown>,
  { enabled, intervalMs, maxBackoffMs = 60_000 }: PollingOptions,
): void {
  const fnRef = useRef(fn);
  useEffect(() => {
    fnRef.current = fn;
  });

  useEffect(() => {
    if (!enabled) return undefined;
    return startPolling(() => fnRef.current(), { intervalMs, maxBackoffMs });
  }, [enabled, intervalMs, maxBackoffMs]);
}
