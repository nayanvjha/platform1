// @vitest-environment jsdom
import type * as MemberApi from '@/lib/member-api';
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
    decline: vi.fn(),
  },
}));
const memberFetch = vi.hoisted(() => vi.fn());
vi.mock('@/lib/member-api', async (original) => ({
  ...(await original<typeof MemberApi>()),
  memberFetch,
  csrfToken: () => 'csrf',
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
    root.render(<ThreadPage conversationId="c1" plans />);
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
  detail = {
    id: 'c1',
    counterpart: { kind: 'homeowner', name: 'Asha' },
    can_send: true,
    can_decline: true,
    declined: null,
  };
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

describe('AI-12 FR-5: a room design sent in the thread', () => {
  it('is a card with who sent it and the label, and no link once it was stopped', async () => {
    const redesign = {
      share_id: 's1',
      title: 'Main bedroom',
      version_number: 2,
      made_with_ai: true,
      made_at: '2026-12-19T10:00:00.000Z' as string | null,
      shared: true,
    };
    const row = { kind: 'redesign', sender: 'counterpart', body: null, created_at: '2' };
    list = [
      { ...row, id: 'm2', redesign },
      { ...row, id: 'm3', redesign: { ...redesign, shared: false, made_at: null } },
    ] as never;
    await open();
    const [live, stopped] = [...host.querySelectorAll('[data-testid="card-redesign"]')];
    expect(live!.textContent).toContain('From Asha, a Tatva AI concept');
    expect(live!.textContent).toContain(
      'Tatva AI concept, not measured. Not to scale. 19 Dec 2026',
    );
    expect(live!.querySelector('a')!.getAttribute('href')).toBe('/rooms/received/c1/s1');
    expect(stopped!.textContent).toContain('This design is no longer shared.');
    expect(stopped!.querySelector('a')).toBeNull();
  });
});

describe('the thread refresh', () => {
  it('AC-6: a reply shows within 15 seconds of being posted, however long the talk has been still', async () => {
    await open();
    expect(reads()).toBe(1);
    for (let i = 0; i < 10; i += 1) {
      // Posted just after a read: the longest wait there is.
      await pass(1);
      const body = `Reply ${i}`;
      list.push({ id: `r${i}`, kind: 'text', sender: 'counterpart', body, created_at: `2${i}` });
      await pass(14_999);
      expect(host.textContent).toContain(body);
      // More than two quiet minutes, so the next wait is the 12 second one.
      await pass(3 * 60_000);
    }
  });

  it('UX-08 AC-2, INT-08 AC-4: while the thread is in use a reply shows within 5 seconds, 5 of 5', async () => {
    await open();
    for (let i = 0; i < 5; i += 1) {
      const body = `Quick ${i}`;
      list.push({ id: `q${i}`, kind: 'text', sender: 'counterpart', body, created_at: `3${i}` });
      await pass(4_500);
      expect(host.textContent).toContain(body);
    }
  });

  it('reads every 60 seconds once left alone for ten minutes, and at once when touched', async () => {
    await open();
    await pass(10 * 60_000);
    const before = reads();
    await pass(59_000);
    expect(reads()).toBe(before);
    await act(async () => {
      window.dispatchEvent(new Event('pointerdown'));
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(reads()).toBe(before + 1);
    await pass(4_000);
    expect(reads()).toBe(before + 2);
  });

  it('does not read while the tab is hidden, and stops when the page closes', async () => {
    await open();
    const visible = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    await pass(45_000);
    expect(reads()).toBe(1);
    visible.mockReturnValue('visible');
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
      await vi.advanceTimersByTimeAsync(0);
    });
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

  it('says a sample professional will not answer', async () => {
    detail = {
      counterpart: { kind: 'professional', display_name: 'Kavya', standing: 'sample' },
      can_send: true,
    };
    await open();
    expect(host.querySelector('[data-testid=thread-sample]')?.textContent).toBe(
      CONSULT_COPY.sampleNote,
    );
    expect(host.querySelector('[data-testid=consult-status]')?.textContent).toBe(
      'Sent to a sample profile. Nobody will answer.',
    );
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

const type = (el: Element | null, value: string) =>
  act(async () => {
    const proto = Object.getPrototypeOf(el) as object;
    Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, value);
    el!.dispatchEvent(new Event(el!.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
    await vi.advanceTimersByTimeAsync(0);
  });

describe('a call link and a decline from the web', () => {
  it('sends the link as a call link, with one id for a second try', async () => {
    await open();
    await click(button(CONSULT_COPY.linkOpen)!);
    await type(host.querySelector('input[type=url]'), 'https://example.com/x');
    api.send.mockImplementationOnce(() => refused(400, 'CALL_LINK_INVALID'));
    await click(button(CONSULT_COPY.linkSend)!);
    expect(host.textContent).toContain(CONSULT_COPY.linkInvalid);
    api.send.mockImplementation(() => ok({}));
    await click(button(CONSULT_COPY.linkSend)!);
    const bodies = api.send.mock.calls.map(([, b]) => b);
    expect(bodies[0]).toMatchObject({ kind: 'call_link', url: 'https://example.com/x' });
    expect(bodies[1]).toEqual(bodies[0]);
    expect(host.querySelector('input[type=url]')).toBeNull();
  });

  it('needs a reason, and a note for another reason, then closes the conversation', async () => {
    await open();
    await click(button(CONSULT_COPY.declineOpen)!);
    await click(button(CONSULT_COPY.declineSend)!);
    expect(host.querySelector('[role=alert]')?.textContent).toBe(CONSULT_COPY.needReason);
    const reason = [...host.querySelectorAll('select')].find((s) =>
      [...s.options].some((o) => o.value === 'other'),
    )!;
    await type(reason, 'other');
    await click(button(CONSULT_COPY.declineSend)!);
    expect(host.querySelector('[role=alert]')?.textContent).toBe(CONSULT_COPY.needNote);
    expect(api.decline).not.toHaveBeenCalled();
    await type(reason, 'fully_booked');
    detail = { ...detail, can_send: false, can_decline: false };
    api.decline.mockImplementation(() => ok(detail));
    await click(button(CONSULT_COPY.declineSend)!);
    expect(api.decline).toHaveBeenCalledWith('c1', { reason_code: 'fully_booked' });
    expect(host.querySelector('[data-testid=read-only]')).not.toBeNull();
    expect(button(CONSULT_COPY.linkOpen)).toBeUndefined();
  });

  it('offers no decline once answered, and neither to the homeowner', async () => {
    detail = { ...detail, can_decline: false };
    await open();
    expect(button(CONSULT_COPY.linkOpen)).toBeDefined();
    expect(button(CONSULT_COPY.declineOpen)).toBeUndefined();
    act(() => root.unmount());
    root = createRoot(host);
    detail = { ...detail, counterpart: { kind: 'professional', display_name: 'Rohit' } };
    await open();
    expect(host.querySelector('[data-testid=pro-tools]')).toBeNull();
  });
});

describe('what the thread draws', () => {
  const card = (id: string, extra: object) => ({
    id,
    sender: 'counterpart',
    body: null as unknown as string,
    created_at: id,
    kind: 'text',
    ...extra,
  });
  it('names a shared plan and board, and opens the plan only while it is shared', async () => {
    const plan = { plan_id: 'pl1', title: 'Ground floor', version: 2, shared: true };
    list = [
      card('1', { kind: 'plan', plan }),
      card('2', { kind: 'plan', plan: { ...plan, plan_id: 'pl2', shared: false } }),
      card('3', { kind: 'board', card: { title: 'Warm neutrals', state: 'active' } }),
      card('4', { kind: 'board', card: { title: '', state: 'revoked' } }),
      card('5', {
        kind: 'project_share',
        project_share: {
          project_name: 'Rao home',
          items: [
            { kind: 'brief' },
            { kind: 'plan', plan_id: 'pl3', title: 'First floor', version: 1 },
          ],
        },
      }),
    ];
    await open();
    const links = [...host.querySelectorAll('a')].map((a) => a.getAttribute('href'));
    expect(links).toEqual(['/studio/plan/received/c1/pl1', '/studio/plan/received/c1/pl3']);
    expect(host.textContent).toContain('Plan: Ground floor, version 2');
    expect(host.textContent).toContain('Board: Warm neutrals');
    expect(host.textContent).toContain('Shared from Rao home');
    expect(host.textContent.split(CONSULT_COPY.noLongerShared)).toHaveLength(3);
  });

  it('says why a request was declined and offers other professionals', async () => {
    list = [
      card('1', {
        kind: 'system',
        sender: 'system',
        system_event: { type: 'enquiry_declined', reason_code: 'fully_booked' },
      }),
    ];
    detail = {
      ...detail,
      counterpart: { kind: 'professional', display_name: 'Rohit' },
      can_send: false,
      declined: { reason_code: 'fully_booked', note: null, declined_at: '1' },
    };
    await open();
    expect(host.textContent).toContain('Reason: Fully booked right now.');
    expect(host.querySelector('a[href="/professionals"]')).not.toBeNull();
  });
});

describe('report and block in the thread (PT-10)', () => {
  const named = () => [...host.querySelectorAll('button')].map((b) => b.textContent);
  it('offers the person and each message of theirs, not my own or a hidden one', async () => {
    list = [
      { id: 'm1', kind: 'text', sender: 'counterpart', body: 'Hello', created_at: '1' },
      { id: 'm2', kind: 'text', sender: 'me', body: 'Hi', created_at: '2' },
      {
        id: 'm3',
        kind: 'text',
        sender: 'counterpart',
        body: '',
        created_at: '3',
        hidden: true,
      } as (typeof list)[number],
    ];
    await open();
    expect(named().filter((n) => n?.startsWith('Report'))).toEqual([
      'Report or block: Report Asha',
      'Report: Report this message',
    ]);
  });
  it('offers nothing about someone who has left', async () => {
    detail.counterpart = { kind: 'homeowner', name: null, is_former_member: true };
    await open();
    expect(named().some((n) => n?.startsWith('Report'))).toBe(false);
  });
});

describe('a message the reader reported (PT-10 FR-3)', () => {
  it('shows the line in place of its words', async () => {
    list = [
      {
        id: 'm1',
        kind: 'text',
        sender: 'counterpart',
        body: 'Pay me in cash',
        created_at: '1',
        reported_by_me: true,
      } as (typeof list)[number],
    ];
    await open();
    expect(host.textContent).toContain('You reported this message.');
    expect(host.textContent).not.toContain('Pay me in cash');
  });

  it('drops the words of an earlier message at once, though later reads never bring it', async () => {
    list = [
      { id: 'm1', kind: 'text', sender: 'counterpart', body: 'Pay in cash', created_at: '1' },
    ];
    await open();
    // From now on the newest page no longer holds it.
    list = [
      { id: 'm2', kind: 'text', sender: 'counterpart', body: 'Hello again', created_at: '2' },
    ];
    memberFetch.mockImplementation((path: string) =>
      Promise.resolve(
        path === '/app/features'
          ? { ok: true, status: 200, data: { flags: {} } }
          : { ok: true, status: 201, data: {} },
      ),
    );
    await click(button(/Report this message/)!);
    await click(host.ownerDocument.querySelector<HTMLInputElement>('input[value="spam"]')!);
    await click(button('Send report')!);
    expect(host.textContent).toContain('Hello again');
    expect(host.textContent).toContain('You reported this message.');
    expect(host.textContent).not.toContain('Pay in cash');
  });
});
