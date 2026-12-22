// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { threadApi } from './consultation-client';
import { todayInIndia } from './consultation-copy';
import { ThreadPage } from './ThreadPage';

/** HZ-09 FR-6 on the web: how often the open thread refreshes. */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
vi.mock('./consultation-client', () => ({
  threadApi: {
    messages: vi.fn(),
    detail: vi.fn(),
    request: vi.fn(),
    markRead: vi.fn(),
    send: vi.fn(),
  },
}));
const api = vi.mocked(threadApi);
const ok = (data: unknown) => Promise.resolve({ ok: true, status: 200, data } as never);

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

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  list = [{ id: 'm1', kind: 'text', sender: 'counterpart', body: 'Hello', created_at: '1' }];
  request = {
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
