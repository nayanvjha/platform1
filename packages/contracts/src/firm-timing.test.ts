import { describe, expect, it } from 'vitest';
import {
  timingHours,
  timingRefusal,
  timingSummary,
  TIMING_LIMIT_MS,
  type TimingAct,
  type TimingEvent,
} from './firm-timing';

const T0 = Date.parse('2026-12-27T04:30:00Z');
const MIN = 60_000;
/** Taps by the minute they were made; null is a tap whose time nobody knows. */
const taps = (...rows: [number | null, TimingEvent['act']][]): TimingEvent[] =>
  rows.map(([m, act]) => ({
    at: m === null ? null : new Date(T0 + m * MIN).toISOString(),
    act,
  }));
const start: TimingEvent['act'] = { kind: 'start', activity: 'work', by: 'firm' };
const to = (activity: 'check' | 'blocked' | 'work', by: 'firm' | 'tatva' = 'firm') =>
  ({ kind: 'switch', activity, by }) as const;
const back = { kind: 'resume', activity: 'work', by: 'firm' } as const;
const end = { kind: 'finish', result: 'after_correction', not_known: 2 } as const;
const minutes = (s: ReturnType<typeof timingSummary>) =>
  Object.fromEntries(s.cells.map((c) => [`${c.activity} ${c.by}`, c.ms / MIN]));

describe('the times of a task', () => {
  it('adds up each kind of work and whose it was, without the breaks', () => {
    const s = timingSummary(
      taps(
        [0, start],
        [20, to('blocked')],
        [25, to('check', 'tatva')],
        [35, { kind: 'pause' }],
        [95, back],
        [105, end],
      ),
    );
    expect(minutes(s)).toEqual({ 'work firm': 30, 'blocked firm': 5, 'check tatva': 10 });
    expect(s).toMatchObject({
      state: 'finished',
      total_ms: 45 * MIN,
      break_ms: 60 * MIN,
      unknown_ms: 0,
      not_known: 2,
    });
  });

  it('never takes a long silence for work, unless the person says it was', () => {
    const over = TIMING_LIMIT_MS / MIN + 1;
    expect(timingSummary(taps([0, start], [over, end]))).toMatchObject({
      total_ms: 0,
      unknown_ms: over * MIN,
    });
    expect(
      timingSummary(taps([0, start], [over, { kind: 'still' }], [over + 5, end])),
    ).toMatchObject({ total_ms: (over + 5) * MIN, unknown_ms: 0 });
  });

  it('calls the time round a tap without a time unknown, on both sides of it', () => {
    const s = timingSummary(taps([0, start], [10, to('check')], [null, to('work')], [30, end]));
    expect(minutes(s)).toEqual({ 'work firm': 10 });
    expect(s.unknown_ms).toBe(20 * MIN);
  });

  it('keeps the measured time when it is corrected, and asks for a new yes', () => {
    const amend: TimingAct = {
      kind: 'amend',
      activity: 'work',
      by: 'firm',
      minutes: 12,
      reason: 'forgot_to_stop',
    };
    const done = taps([0, start], [30, end], [31, { kind: 'confirm' }]);
    expect(timingSummary(done).confirmed).toBe(true);
    const s = timingSummary([...done, ...taps([32, amend])]);
    expect(s.cells).toEqual([
      { activity: 'work', by: 'firm', measured_ms: 30 * MIN, ms: 12 * MIN },
    ]);
    expect(s).toMatchObject({ confirmed: false, amended: ['forgot_to_stop'], total_ms: 12 * MIN });
  });

  it('counts mistakes and keeps a failed run', () => {
    const wrong = { kind: 'mistake', reason: 'price' } as const;
    const s = timingSummary(
      taps([0, start], [1, wrong], [2, wrong], [9, { ...end, result: 'failed' }]),
    );
    expect(s).toMatchObject({ mistakes: [{ reason: 'price', times: 2 }], result: 'failed' });
    expect(s.total_ms).toBe(9 * MIN);
  });

  it('refuses a tap that does not fit', () => {
    const running = taps([0, start]);
    const paused = [...running, ...taps([1, { kind: 'pause' }])];
    const over = [...running, ...taps([2, end])];
    expect(timingRefusal(running, back)).toBe('timing_state');
    expect(timingRefusal(paused, { kind: 'pause' })).toBe('timing_state');
    expect(timingRefusal(paused, end)).toBeNull();
    expect(timingRefusal(running, { kind: 'confirm' })).toBe('timing_running');
    expect(timingRefusal(over, end)).toBe('timing_finished');
  });

  it('gives hours the workbook adds up to the same total', () => {
    expect(timingHours(90 * MIN)).toBe(1.5);
    expect(timingHours(1000)).toBe(0.0003);
  });
});
