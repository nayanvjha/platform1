import { AppState, type AppStateStatus } from 'react-native';

export interface PollLoopOptions {
  intervalMs: number;
  /** The longest wait after repeated failures (the interval doubles per failure up to this). */
  maxBackoffMs?: number;
}

/**
 * Runs `fn` at once and then every `intervalMs` while the app is in the foreground; returns the stop
 * function. It pauses in the background and runs at once on the way back. A run never overlaps the
 * previous one; failures back off by doubling the wait up to `maxBackoffMs` and reset on success.
 * Shared by `usePolling` and the marketplace's live check (`live-marketplace.ts`).
 */
export function startPolling(
  fn: () => Promise<unknown>,
  { intervalMs, maxBackoffMs = 60_000 }: PollLoopOptions,
): () => void {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let running = false;
  let stopped = false;
  let failures = 0;
  let foreground = AppState.currentState === 'active' || AppState.currentState === undefined;

  const schedule = () => {
    if (stopped || !foreground) return;
    const wait = failures === 0 ? intervalMs : Math.min(intervalMs * 2 ** failures, maxBackoffMs);
    timer = setTimeout(() => void tick(), wait);
  };

  const tick = async () => {
    timer = null;
    if (stopped || !foreground || running) return;
    running = true;
    try {
      await fn();
      failures = 0;
    } catch {
      failures += 1;
    } finally {
      running = false;
    }
    schedule();
  };

  const onChange = (state: AppStateStatus) => {
    const nowForeground = state === 'active';
    if (nowForeground === foreground) return;
    foreground = nowForeground;
    if (timer) clearTimeout(timer);
    timer = null;
    if (foreground) void tick();
  };
  const sub = AppState.addEventListener('change', onChange);
  void tick();

  return () => {
    stopped = true;
    if (timer) clearTimeout(timer);
    sub.remove();
  };
}
