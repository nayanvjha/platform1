// @vitest-environment jsdom
import type { ConversationDetail, ConversationSummary, Message } from '@tatva/contracts';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** UX-08: the web Inbox against the member API mocked (TEST FIXTURES only). */
type Reply = { ok: true; data: unknown; status: number } | { ok: false; status: number };
type Init = { method?: string; body?: unknown };
const memberFetch = vi.fn<(path: string, schema: unknown, init?: Init) => Promise<Reply>>();
vi.mock('@/lib/member-api', () => ({
  memberFetch: (path: string, schema: unknown, init?: Init) => memberFetch(path, schema, init),
}));
let search = '';
vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(search),
  useRouter: () => ({ push: vi.fn() }),
}));

const { Inbox, merge, Thread } = await import('./Inbox');
const drafts = await import('@/lib/reply-draft');

const T = '2026-12-22T09:30:00.000Z';
const ID = '00000000-0000-4000-8000-0000000000c1';
const summary = (o: Partial<ConversationSummary> = {}) =>
  ({
    id: ID,
    status: 'active',
    counterpart: { kind: 'professional', display_name: 'Studio Aangan' },
    last_message: { snippet: 'See you Saturday', sender_is_me: false, kind: 'text' },
    last_message_at: T,
    unread_count: 2,
    ...o,
  }) as ConversationSummary;
const detail = {
  ...summary({ unread_count: 0 }),
  project_name: 'Our flat',
  can_send: true,
  read_only_reason: null,
} as unknown as ConversationDetail;
const msg = (id: string, sender: Message['sender'], body: string, at = T) =>
  ({
    id,
    sender,
    body,
    kind: 'text',
    created_at: at,
    hidden: false,
    call_link: null,
    system_event: null,
  }) as unknown as Message;
const ok = (data: unknown): Reply => ({ ok: true, data, status: 200 });

let root: Root;
let host: HTMLDivElement;
beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  memberFetch.mockReset();
  window.sessionStorage.clear();
  search = '';
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});
const settle = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
const render = async (el: React.ReactElement) => {
  act(() => {
    root.render(el);
  });
  await settle();
};
const box = () => host.querySelector('textarea')!;
const type = (text: string) =>
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(box(), text);
    box().dispatchEvent(new Event('input', { bubbles: true }));
  });
const press = async (shiftKey = false) => {
  act(() => {
    box().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', shiftKey, bubbles: true }));
  });
  await settle();
};
const posts = () =>
  memberFetch.mock.calls.filter(([p, , i]) => p.endsWith('/messages') && i?.method === 'POST');

/** A thread whose sends answer from `sends`, in order. */
const thread = (...sends: Reply[]) => {
  const rows = { data: [msg('m1', 'counterpart', 'Hello')], next_cursor: null, server_time: T };
  memberFetch.mockImplementation((path, _schema, init) =>
    Promise.resolve(
      init?.method === 'POST' && path.endsWith('/messages')
        ? sends.shift()!
        : ok(path === `/conversations/${ID}` ? detail : rows),
    ),
  );
  return <Thread id={ID} onBack={() => {}} onChanged={() => {}} />;
};

describe('the thread list', () => {
  it('names each person and marks an unread one in words, not colour alone', async () => {
    memberFetch.mockResolvedValue(
      ok({ data: [summary(), summary({ id: 'x', unread_count: 0 })], next_cursor: null }),
    );
    await render(<Inbox role="homeowner" />);
    const rows = host.querySelectorAll('ul[aria-label="Conversations"] li');
    expect(rows).toHaveLength(2);
    expect(rows[0]!.textContent).toContain('Studio Aangan');
    expect(rows[0]!.textContent).toContain('New');
    expect(rows[1]!.textContent).not.toContain('New');
  });

  it('a professional opening Leads asks only for enquiries waiting on them', async () => {
    search = 'filter=needs_reply';
    memberFetch.mockResolvedValue(ok({ data: [], next_cursor: null }));
    await render(<Inbox role="professional" />);
    expect(memberFetch.mock.calls[0]![0]).toBe('/conversations?limit=50&filter=needs_reply');
  });

  it('a homeowner with the same address still gets every conversation', async () => {
    search = 'filter=needs_reply';
    memberFetch.mockResolvedValue(ok({ data: [], next_cursor: null }));
    await render(<Inbox role="homeowner" />);
    expect(memberFetch.mock.calls[0]![0]).toBe('/conversations?limit=50');
  });
});

describe('a reply', () => {
  it('sends on Enter, not on Shift and Enter, and clears the box', async () => {
    await render(thread(ok(msg('m2', 'me', 'Saturday works', '2026-12-22T10:00:00.000Z'))));
    type('Saturday works');
    await press(true);
    expect(posts()).toHaveLength(0);
    await press();
    expect(posts()).toHaveLength(1);
    expect(box().value).toBe('');
    expect(host.textContent).toContain('Sent');
    expect(drafts.readDraft(ID)).toBeNull();
  });

  it('keeps the words after a failure and repeats them with the same id', async () => {
    await render(thread({ ok: false, status: 0 }, { ok: false, status: 0 }));
    type('Saturday works');
    await press();
    expect(box().value).toBe('Saturday works');
    expect(host.querySelector('[role="alert"]')!.textContent).toContain('Not sent');
    expect(drafts.readDraft(ID)!.body).toBe('Saturday works');
    await press();
    const [a, b] = posts().map(([, , i]) => i!.body as { client_msg_id: string });
    expect(b!.client_msg_id).toBe(a!.client_msg_id);
    type('Sunday works');
    expect(drafts.readDraft(ID)!.id).not.toBe(a!.client_msg_id);
  });

  it('a conversation the member is not in shows the denied panel, with no box to write in', async () => {
    memberFetch.mockResolvedValue({ ok: false, status: 404 });
    await render(<Thread id={ID} onBack={() => {}} onChanged={() => {}} />);
    expect(host.textContent).toContain('You cannot open this conversation');
    expect(host.querySelector('textarea')).toBeNull();
  });

  it('message text is drawn as text, never as markup', async () => {
    const rows = {
      data: [msg('m1', 'counterpart', '<img src=x onerror=alert(1)>')],
      next_cursor: null,
      server_time: T,
    };
    memberFetch.mockImplementation((path) =>
      Promise.resolve(ok(path === `/conversations/${ID}` ? detail : rows)),
    );
    await render(<Thread id={ID} onBack={() => {}} onChanged={() => {}} />);
    expect(host.querySelector('img')).toBeNull();
    expect(host.textContent).toContain('<img src=x');
  });
});

it('merge replaces a changed message and keeps the order they were written', () => {
  const a = msg('a', 'me', 'one', '2026-12-22T09:00:00.000Z');
  const b = msg('b', 'me', 'two', '2026-12-22T09:01:00.000Z');
  expect(merge([b], [a, { ...b, body: 'changed' }]).map((m) => m.body)).toEqual(['one', 'changed']);
});
