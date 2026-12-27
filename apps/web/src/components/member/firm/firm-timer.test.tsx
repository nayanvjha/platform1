// @vitest-environment jsdom
import {
  timingSummary,
  type FirmTiming,
  type FirmTimingStart,
  type FirmTimingTap,
  type TimingEvent,
} from '@tatva/contracts';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MemberResult } from '@/lib/member-api';
import { FirmTimer } from './FirmTimerPage';
import type { TimingApi } from './pilot-api';
import { nextTaps, shownTiming, spanText, tapAgo, type Tap } from './timer-store';

/** The screen, with a made-up server that keeps taps as the real one does. */
Object.assign(HTMLDialogElement.prototype, {
  showModal(this: HTMLDialogElement) {
    this.open = true;
  },
  close(this: HTMLDialogElement) {
    this.open = false;
  },
});
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const JOB = '00000000-0000-4000-8000-0000000000aa';
const MIN = 60_000;
/** The steady clock and the time of day of the device, and the clock of the server. */
let steady = 0;
let day = 0;
const T0 = Date.parse('2026-12-27T04:00:00.000Z');
const pass = (ms: number) => {
  steady += ms;
  day += ms;
};
let page = 'page-1';
const clock = () => ({ page, steady: () => steady, day: () => day });

let online = true;
let refuse: string | null = null;
let kept: { of: FirmTimingStart; ids: Set<string>; events: TimingEvent[] }[] = [];
const server = () => T0 + steady;
const answer = (k: (typeof kept)[number]): FirmTiming => ({
  id: k.of.id,
  job_code: k.of.job_code,
  method: k.of.method,
  task: k.of.task,
  started_by: 'Asha',
  started_at: k.events[0]!.at,
  last_at: k.events.findLast((e) => e.at)?.at ?? null,
  now: new Date(server()).toISOString(),
  confirmed_by: 'Asha',
  summary: timingSummary(k.events),
});
const at = (ago: number | null) => (ago === null ? null : new Date(server() - ago).toISOString());
const down = { ok: false as const, status: 0, code: 'NETWORK', details: {} };
type R = MemberResult<FirmTiming>;
const api = {
  list: vi.fn(() =>
    Promise.resolve(
      online
        ? { ok: true as const, status: 200, data: { allowed: true, data: kept.map(answer) } }
        : down,
    ),
  ),
  start: vi.fn((of: FirmTimingStart): Promise<R> => {
    if (!online) return Promise.resolve(down);
    const { id, ago_ms, activity, by } = of.first;
    const k = {
      of,
      ids: new Set([id]),
      events: [{ at: at(ago_ms), act: { kind: 'start' as const, activity, by } }],
    };
    kept.push(k);
    return Promise.resolve({ ok: true, status: 201, data: answer(k) });
  }),
  taps: vi.fn((id: string, taps: FirmTimingTap[]): Promise<R> => {
    if (!online) return Promise.resolve(down);
    if (refuse)
      return Promise.resolve({
        ok: false,
        status: 409,
        code: 'PROJECT_STATE',
        details: { reason: refuse },
      });
    const k = kept.find((o) => o.of.id === id)!;
    for (const t of taps)
      if (!k.ids.has(t.id)) {
        k.ids.add(t.id);
        k.events.push({ at: at(t.ago_ms), act: t.act });
      }
    return Promise.resolve({ ok: true, status: 200, data: answer(k) });
  }),
  export: vi.fn(),
} satisfies Record<keyof TimingApi, unknown> as unknown as TimingApi;

let host: HTMLDivElement;
let root: Root;
const settle = () => act(async () => void (await vi.advanceTimersByTimeAsync(0)));
const draw = async (allowed = true) => {
  root = createRoot(host);
  act(() =>
    root.render(
      <FirmTimer
        api={api}
        jobId={JOB}
        first={{ allowed, data: kept.map(answer) }}
        role="owner"
        privacy="/p"
        clock={clock()}
      />,
    ),
  );
  await settle();
};
const text = () => host.textContent;
const press = async (name: string) => {
  const b = [...host.querySelectorAll('button')].find(
    (x) => x.textContent === name && !x.closest('dialog:not([open])'),
  );
  if (!b) throw new Error(`no button ${name}`);
  act(() => b.click());
  await settle();
};
const fill = (label: string, value: string) =>
  act(() => {
    const l = [...host.querySelectorAll('label')].find((x) => x.textContent === label)!;
    const el = document.getElementById(l.htmlFor) as HTMLInputElement | HTMLSelectElement;
    const of = el instanceof HTMLSelectElement ? HTMLSelectElement : HTMLInputElement;
    Object.getOwnPropertyDescriptor(of.prototype, 'value')!.set!.call(el, value);
    el.dispatchEvent(
      new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }),
    );
  });
const begin = async () => {
  fill('Number of the job in the test', 'j03');
  await press('Start');
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  localStorage.clear();
  steady = 0;
  day = T0 + 3 * MIN; // The device's time of day is wrong, and that must not matter.
  page = 'page-1';
  online = true;
  refuse = null;
  kept = [];
  host = document.body.appendChild(document.createElement('div'));
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.useRealTimers();
});

describe('the timer of a task', () => {
  it('starts, pauses, goes on and finishes, with the break left out', async () => {
    await draw();
    await begin();
    pass(10 * MIN);
    await press('Pause');
    expect(text()).toContain('Paused. This time is not counted.');
    pass(20 * MIN);
    await press('Go on');
    pass(5 * MIN);
    await press('Finish');
    fill('How did it end?', 'after_correction');
    fill('How many items are still Not known?', '2');
    await act(async () => {
      [...host.querySelectorAll('dialog[open] button')]
        .find((b) => b.textContent === 'Finish')!
        .dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await vi.advanceTimersByTimeAsync(0);
    });
    const s = timingSummary(kept[0]!.events);
    expect(s).toMatchObject({ state: 'finished', total_ms: 15 * MIN, break_ms: 20 * MIN });
    expect(kept[0]!.of).toMatchObject({ job_code: 'J03', method: 'A' });
    expect(text()).toContain('15 min');
    expect(text()).toContain('2 not known');
    expect(text()).toContain('left out of the test');
    await press('These times are right');
    expect(text()).toContain('Asha says these times are right.');
    expect(localStorage.length).toBe(0);
  });

  it('keeps taps made without a connection and sends them once, with their own times', async () => {
    await draw();
    await begin();
    online = false;
    pass(10 * MIN);
    await press('Pause');
    expect(text()).toContain('1 tap is kept on this device');
    expect(text()).toContain('0:10:00');
    pass(7 * MIN);
    await press('Go on');
    pass(5 * MIN);
    expect(kept[0]!.events).toHaveLength(1);
    online = true;
    await act(async () => {
      window.dispatchEvent(new Event('online'));
      await vi.advanceTimersByTimeAsync(15_000);
    });
    expect(kept[0]!.events.map((e) => (Date.parse(e.at!) - T0) / MIN)).toEqual([0, 10, 17]);
    expect(text()).not.toContain('kept on this device');
  });

  it('starts without a connection too, and one closed page makes the time not known', async () => {
    online = false;
    await draw();
    await begin();
    expect(host.querySelector('[data-testid=timer]')).not.toBeNull();
    pass(3 * MIN);
    act(() => root.unmount());
    online = true;
    page = 'page-2';
    steady += 1000;
    await draw();
    expect(kept[0]!.events[0]!.at).toBeNull();
    pass(4 * MIN);
    await press('Pause');
    expect(timingSummary(kept[0]!.events).total_ms).toBe(0);
  });

  it('asks after 30 minutes without a tap, and takes no for an answer', async () => {
    await draw();
    await begin();
    pass(31 * MIN);
    await act(async () => vi.advanceTimersByTimeAsync(1000));
    expect(text()).toContain('Are you still working on this?');
    await press('No, I had stopped');
    pass(MIN);
    await press('Go on');
    expect(timingSummary(kept[0]!.events)).toMatchObject({
      state: 'running',
      total_ms: 0,
      unknown_ms: 32 * MIN,
    });
  });

  it('says so when the server refuses, and does not send the same again and again', async () => {
    await draw();
    await begin();
    refuse = 'timing_finished';
    await press('Pause');
    expect(host.querySelector('[role=alert]')!.textContent).toContain('already finished');
    expect(localStorage.length).toBe(0);
    await act(async () => vi.advanceTimersByTimeAsync(60_000));
    expect(vi.mocked(api.taps)).toHaveBeenCalledTimes(1);
  });

  it('gives nothing to press while the firm has not allowed timing', async () => {
    await draw(false);
    expect(text()).toContain('Your firm has not allowed timing.');
    expect([...host.querySelectorAll('button')].map((b) => b.textContent)).toEqual([
      'Download the times',
    ]);
  });
});

describe('the clock of a tap', () => {
  const tap: Tap = {
    id: 'x',
    timing: 't',
    act: { kind: 'pause' },
    page: 'page-1',
    steady: 1000,
    day: 500_000,
    by: 'a',
  };
  const now = (s: number, d: number, p = 'page-1') => ({ page: p, steady: () => s, day: () => d });
  it('is not known after a changed clock, a sleep, another load of the page or a no', () => {
    expect(tapAgo(tap, now(61_000, 560_000))).toBe(60_000);
    expect(tapAgo(tap, now(61_000, 560_000 + 3_600_000))).toBeNull();
    expect(tapAgo(tap, now(61_000, 560_000 - 3_600_000))).toBeNull();
    expect(tapAgo(tap, now(1500, 4_000_000))).toBeNull();
    expect(tapAgo(tap, now(61_000, 560_000, 'page-2'))).toBeNull();
    expect(tapAgo({ ...tap, unsure: true }, now(61_000, 560_000))).toBeNull();
  });
  it('sends one timer at a time and never what another person tapped', () => {
    const start = { kind: 'start', activity: 'work', by: 'firm', of: {} } as unknown as Tap['act'];
    const of = (id: string, over: Partial<Tap>) => ({ ...tap, id, ...over });
    const all = [
      of('0', { by: 'b' }),
      of('1', { act: start }),
      of('2', {}),
      of('3', {}),
      of('4', { timing: 'u' }),
    ];
    expect(nextTaps(all, 'a').map((t) => t.id)).toEqual(['1']);
    expect(nextTaps(all.slice(2), 'a').map((t) => t.id)).toEqual(['2', '3']);
    expect(nextTaps(all, 'c')).toEqual([]);
  });
  it('stops counting on the page when nobody has said for 45 minutes that they work', () => {
    const t = answer({
      of: { id: 't', job_code: 'J01', method: 'A', task: 'brief' } as FirmTimingStart,
      ids: new Set(),
      events: [
        { at: new Date(T0).toISOString(), act: { kind: 'start', activity: 'work', by: 'firm' } },
      ],
    });
    expect(shownTiming(t, 44 * MIN, []).total_ms).toBe(44 * MIN);
    expect(shownTiming(t, 46 * MIN, []).total_ms).toBe(0);
    expect(shownTiming(t, 46 * MIN, [{ act: { kind: 'still' }, ago: 0 }]).total_ms).toBe(46 * MIN);
    expect([spanText(0), spanText(5000), spanText(65 * MIN)]).toEqual([
      '0 min',
      'under a minute',
      '1 h 5 min',
    ]);
  });
});
