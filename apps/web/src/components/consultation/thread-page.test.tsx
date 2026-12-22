// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { threadApi } from './consultation-client';
import { CONSULT_COPY, todayInIndia } from './consultation-copy';
import { ThreadPage } from './ThreadPage';

/** HZ-09 FR-6 and FR-7 on the web: how often the open thread refreshes, and the professional's answer. */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
vi.mock('./consultation-client', () => ({
  threadApi: {
    messages: vi.fn(),
    detail: vi.fn(),
    request: vi.fn(),
    look: vi.fn(),
    markRead: vi.fn(),
    send: vi.fn(),
    respond: vi.fn(),
  },
}));
const api = vi.mocked(threadApi);
const ok = (data: unknown) => Promise.resolve({ ok: true, status: 200, data } as never);
const refused = (status: number, code: string) =>
  Promise.resolve({ ok: false, status, code, details: {} } as never);

const day = (n: number) => todayInIndia(new Date(Date.now() + n * 86_400_000));
let list: { id: string; kind: string; sender: string; body: string; created_at: string }[];
let request: Record<string, unknown>;
let detail: Record<string, unknown>;
let host: HTMLDivElement;
let root: Root;
const reads = () => api.messages.mock.calls.length;
const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const open = async () => {
  await act(async () => {
    root.render(<ThreadPage conversationId="c1" />);
    await vi.advanceTimersByTimeAsync(0);
  });
};
const button = (name: string | RegExp) =>
  [...host.querySelectorAll('button')].find((b) =>
    typeof name === 'string' ? b.textContent === name : name.test(b.textContent ?? ''),
  );
const click = (b: HTMLElement) =>
  act(async () => {
    b.click();
    await vi.advanceTimersByTimeAsync(0);
  });

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  list = [{ id: 'm1', kind: 'text', sender: 'counterpart', body: 'Hello', created_at: '1' }];
  request = {
    id: 'r1',
    conversation_id: 'c1',
    room_type: 'kitchen',
    budget_band: '5_to_15l',
    timeline: 'exploring',
    mode: 'video_call',
    windows: [
      { date: '2020-01-01', part: 'morning' },
      { date: day(3), part: 'evening' },
    ],
    status: 'requested',
    accepted_window: null,
  };
  detail = { counterpart: { kind: 'homeowner', name: 'Asha' }, can_send: true };
  api.messages.mockImplementation(() => ok({ data: [...list], next_cursor: null }));
  api.detail.mockImplementation(() => ok(detail));
  api.request.mockImplementation(() => ok(request));
  api.markRead.mockImplementation(() => ok(null));
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.useRealTimers();
});

describe('the look sent with the request (INT-03)', () => {
  it('shows it while the switch is on, and stands without one', async () => {
    api.look.mockImplementation(() =>
      ok({ source: 'idea', styles: ['Warm modern'], image: null, credit: 'Photo: Rohit Bansal' }),
    );
    await open();
    expect(api.look).not.toHaveBeenCalled();
    await act(async () => {
      root.render(<ThreadPage conversationId="c1" look />);
      await vi.advanceTimersByTimeAsync(0);
    });
    const card = host.querySelector('[data-testid="look-card"]')!;
    expect(card.textContent).toContain('Warm modern');
    expect(card.textContent).toContain('Photo: Rohit Bansal');
    expect(card.querySelector('button')).toBeNull();
    api.look.mockImplementation(() => refused(404, 'NOT_FOUND'));
    await act(async () => {
      root.render(<ThreadPage conversationId="c2" look />);
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(host.textContent).toContain('Hello');
  });
});

describe('the thread refresh', () => {
  it('reads every 15 seconds, every 60 after five empty reads, and 15 again on a new message', async () => {
    await open();
    expect(reads()).toBe(1);
    await pass(14_999);
    expect(reads()).toBe(1);
    await pass(1);
    expect(reads()).toBe(2);
    // Reads 3 to 6: with read 2 that is five in a row with nothing new.
    await pass(4 * 15_000);
    expect(reads()).toBe(6);
    await pass(59_999);
    expect(reads()).toBe(6);
    list.push({ id: 'm2', kind: 'text', sender: 'counterpart', body: 'New', created_at: '2' });
    await pass(1);
    expect(reads()).toBe(7);
    expect(host.textContent).toContain('New');
    await pass(15_000);
    expect(reads()).toBe(8);
  });

  it('does not read while the tab is hidden, and stops when the page closes', async () => {
    await open();
    const visible = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    await pass(45_000);
    expect(reads()).toBe(1);
    visible.mockReturnValue('visible');
    await pass(15_000);
    expect(reads()).toBe(2);
    act(() => root.unmount());
    await pass(120_000);
    expect(reads()).toBe(2);
    visible.mockRestore();
    root = createRoot(host);
  });
});

describe('the professional answers', () => {
  it('accepts a time that has not passed, and the card says so', async () => {
    api.respond.mockImplementation(() => {
      request = {
        ...request,
        status: 'accepted',
        accepted_window: { date: day(3), part: 'evening' },
      };
      return ok(request);
    });
    await open();
    expect(host.textContent).toContain('This day has passed.');
    expect(
      [...host.querySelectorAll('button')].filter((b) => /^Accept/.test(b.textContent)),
    ).toHaveLength(1);
    await click(button(/^Accept/)!);
    // The place in the list the homeowner sent, not in the list shown.
    expect(api.respond).toHaveBeenCalledWith('c1', {
      action: 'accept',
      request_id: 'r1',
      window_index: 1,
    });
    expect(host.querySelector('[data-testid=consult-status]')!.textContent).toMatch(/^Accepted/);
    expect(host.querySelector('[data-testid=consult-answer]')).toBeNull();
  });

  it('suggests another time, needs a day first, and says when it was already answered', async () => {
    api.respond.mockImplementation(() => refused(400, 'VALIDATION_FAILED'));
    await open();
    await click(button(CONSULT_COPY.propose)!);
    expect(host.textContent).toContain(CONSULT_COPY.pastDay);
    expect(api.respond).not.toHaveBeenCalled();
    const input = host.querySelector<HTMLInputElement>('input[type=date]')!;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(
        input,
        day(5),
      );
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await click(button(CONSULT_COPY.propose)!);
    expect(api.respond).toHaveBeenCalledWith('c1', {
      action: 'propose',
      request_id: 'r1',
      window: { date: day(5), part: 'morning' },
    });
    expect(host.textContent).toContain(CONSULT_COPY.answerChanged);
  });

  it('shows the newer request, in words, when the answer was for an older one', async () => {
    api.respond.mockImplementation(() => {
      request = { ...request, id: 'r2', windows: [{ date: day(4), part: 'afternoon' }] };
      return refused(409, 'INVALID_STATE');
    });
    await open();
    await click(button(/^Accept/)!);
    expect(host.textContent).toContain(CONSULT_COPY.answerNewer);
    expect(button(/^Accept/)!.textContent).toMatch(/afternoon/i);
    // The next answer names the request now shown.
    await click(button(/^Accept/)!);
    expect(api.respond).toHaveBeenLastCalledWith('c1', {
      action: 'accept',
      request_id: 'r2',
      window_index: 0,
    });
  });

  it('offers no answer to the homeowner or in a read-only conversation', async () => {
    detail = { counterpart: { kind: 'professional', display_name: 'Rohit' }, can_send: true };
    await open();
    expect(host.querySelector('[data-testid=consult-status]')).not.toBeNull();
    expect(host.querySelector('[data-testid=consult-answer]')).toBeNull();
    act(() => root.unmount());
    root = createRoot(host);
    detail = { counterpart: { kind: 'homeowner', name: 'Asha' }, can_send: false };
    await open();
    expect(host.querySelector('[data-testid=consult-answer]')).toBeNull();
  });
});
