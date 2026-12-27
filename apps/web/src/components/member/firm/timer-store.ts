import {
  TIMING_LIMIT_MS,
  timingSummary,
  type FirmTiming,
  type FirmTimingStart,
  type TimingAct,
  type TimingActivity,
  type TimingBy,
} from '@tatva/contracts';

/**
 * The taps of a timer that the server does not have yet. They are kept on the device until
 * the server says it has them, so nothing is lost without a connection, and each has its own id, so
 * one that is sent twice counts once.
 */
export type TapAct =
  | {
      kind: 'start';
      activity: TimingActivity;
      by: TimingBy;
      of: Pick<FirmTimingStart, 'job_code' | 'method' | 'task'>;
    }
  | TimingAct;
export interface Tap {
  id: string;
  timing: string;
  act: TapAct;
  /** Which load of the page, and its steady clock and the time of day at the tap. */
  page: string;
  steady: number;
  day: number;
  /** The person said they do not know when. */
  unsure?: true;
  /** Which sign-in made it: another person on this device never sends it as their own. */
  by: string;
}
export interface TapClock {
  page: string;
  steady(): number;
  day(): number;
}

/** Two clocks that ran on for longer than this apart: the device slept or its time was changed. */
const APART_MS = 2000;
const DAY_MS = 86_400_000;

/** How long ago a tap was made, or null when this device cannot say. */
export function tapAgo(tap: Tap, clock: TapClock): number | null {
  if (tap.unsure || tap.page !== clock.page) return null;
  const steady = clock.steady() - tap.steady;
  const day = clock.day() - tap.day;
  if (steady < 0 || steady > DAY_MS || Math.abs(steady - day) > APART_MS) return null;
  return Math.round(steady);
}

/** The taps to send next: one start, or the next taps of one timer. */
export function nextTaps(taps: readonly Tap[], by: string): Tap[] {
  const mine = taps.filter((t) => t.by === by);
  const first = mine[0];
  if (!first) return [];
  if (first.act.kind === 'start') return [first];
  const end = mine.findIndex((t) => t.timing !== first.timing || t.act.kind === 'start');
  return mine.slice(0, Math.min(end < 0 ? mine.length : end, 50));
}

/** A timer the server has not heard of yet, as the page draws it. */
export function startedHere(tap: Tap): FirmTiming | null {
  if (tap.act.kind !== 'start') return null;
  const { activity, by, of } = tap.act;
  const at = new Date(tap.day).toISOString();
  return {
    id: tap.timing,
    ...of,
    started_by: null,
    started_at: at,
    last_at: at,
    now: at,
    confirmed_by: null,
    summary: timingSummary([{ at, act: { kind: 'start', activity, by } }]),
  };
}

export interface Shown {
  state: FirmTiming['summary']['state'];
  now: FirmTiming['summary']['now'];
  total_ms: number;
  /** Since the last tap, while it runs. */
  since_ms: number;
}
/** What the timer says now: the server's answer, `since` it was read, and the taps not sent yet. */
export function shownTiming(
  t: FirmTiming,
  since: number,
  waiting: readonly { act: TapAct; ago: number | null }[],
): Shown {
  let { state, now, total_ms } = t.summary;
  const server = Date.parse(t.now) + since;
  let from = Date.parse(t.last_at ?? t.now);
  for (const { act, ago } of waiting) {
    if (act.kind === 'start') continue;
    if (state !== 'finished') {
      const at = ago === null ? from : Math.max(from, server - ago);
      const gap = at - from;
      if (state === 'running' && (gap <= TIMING_LIMIT_MS || act.kind === 'still')) total_ms += gap;
      from = ago === null ? server : at;
    }
    if (act.kind === 'pause') state = 'paused';
    if (act.kind === 'finish') state = 'finished';
    if (act.kind === 'resume' || act.kind === 'switch') {
      state = 'running';
      now = { activity: act.activity, by: act.by };
    }
  }
  const since_ms = state === 'running' ? Math.max(0, server - from) : 0;
  return {
    state,
    now: state === 'finished' ? null : now,
    total_ms: total_ms + (since_ms <= TIMING_LIMIT_MS ? since_ms : 0),
    since_ms,
  };
}

const two = (n: number) => String(n).padStart(2, '0');
/** 1:05:09, for a timer that runs. */
export function clockText(ms: number): string {
  const s = Math.floor(ms / 1000);
  return `${Math.floor(s / 3600)}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}`;
}
/** 1 h 5 min, for a time that is over. */
export function spanText(ms: number): string {
  const m = Math.round(ms / 60_000);
  if (m === 0) return ms > 0 ? 'under a minute' : '0 min';
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`;
}

const key = (jobId: string) => `tatva.firm-timer.${jobId}`;
/** What this device still has to send for a job. Without storage it lives as long as the page. */
export function tapStore(jobId: string, store: Storage | null) {
  let kept: Tap[] = [];
  const read = (): Tap[] => {
    try {
      const raw = store?.getItem(key(jobId));
      if (raw === undefined) return kept;
      const list: unknown = raw ? JSON.parse(raw) : [];
      return Array.isArray(list) ? (list as Tap[]) : [];
    } catch {
      return kept;
    }
  };
  const write = (taps: Tap[]) => {
    kept = taps;
    try {
      if (taps.length > 0) store?.setItem(key(jobId), JSON.stringify(taps));
      else store?.removeItem(key(jobId));
    } catch {
      // A full or blocked store: the page still has them.
    }
    return taps;
  };
  return {
    read,
    add: (tap: Tap) => write([...read(), tap]),
    drop: (gone: (t: Tap) => boolean) => write(read().filter((t) => !gone(t))),
  };
}
export type TapStore = ReturnType<typeof tapStore>;

/** A mark of this sign-in that says nothing about it: the cookie is new each time one signs in. */
export function signMark(token: string | null): string {
  let h = 5381;
  for (const c of token ?? '') h = ((h * 33) ^ c.charCodeAt(0)) >>> 0;
  return h.toString(36);
}
