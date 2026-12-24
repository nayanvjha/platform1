// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

/** UX-08 FR-9: the signed-in frame says when the browser has no connection. */
vi.mock('next/navigation', () => ({
  usePathname: () => '/home',
  useRouter: () => ({ push: vi.fn() }),
}));
const server = vi.hoisted(() => ({ counts: null as null | [number, number] }));
vi.mock('@/lib/member-api', () => ({
  memberFetch: () =>
    Promise.resolve(
      server.counts
        ? {
            ok: true,
            data: { unread_messages: server.counts[0], unread_updates: server.counts[1] },
          }
        : { ok: false, status: 0 },
    ),
}));

const { MemberShell } = await import('./MemberShell');
const { InboxBell } = await import('./MemberNav');

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.restoreAllMocks();
});

const connection = (online: boolean) => {
  vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(online);
  window.dispatchEvent(new Event(online ? 'online' : 'offline'));
};

it('shows the offline line while there is no connection and drops it after', async () => {
  const features = {} as Parameters<typeof MemberShell>[0]['features'];
  await act(() =>
    Promise.resolve(
      root.render(
        <MemberShell features={features}>
          <p>Page</p>
        </MemberShell>,
      ),
    ),
  );
  expect(host.textContent?.toLowerCase()).not.toContain('offline');
  await act(() => Promise.resolve(connection(false)));
  expect(host.textContent?.toLowerCase()).toContain('offline');
  expect(host.textContent).toContain('Page');
  await act(() => Promise.resolve(connection(true)));
  expect(host.textContent?.toLowerCase()).not.toContain('offline');
});

/** UX-08 AC-8: ten answers from `GET /me/inbox-summary` (TEST FIXTURES), each shown as counted. */
it.each([
  [0, 0],
  [1, 0],
  [0, 1],
  [1, 1],
  [2, 1],
  [3, 2],
  [0, 6],
  [7, 0],
  [4, 5],
  [9, 3],
] as [number, number][])(
  'the bell counts %i messages and %i updates',
  async (messages, updates) => {
    server.counts = [messages, updates];
    await act(() => Promise.resolve(root.render(<InboxBell />)));
    const total = messages + updates;
    const bell = host.querySelector('[data-testid="member-bell"]')!;
    // Above 9 the bell says "9+" (UX-02 FR-2).
    expect(bell.textContent).toBe(total === 0 ? '' : total > 9 ? '9+' : String(total));
    expect(bell.getAttribute('aria-label')).toBe(
      total === 0 ? 'Inbox' : total > 9 ? 'Inbox, more than 9 unread' : `Inbox, ${total} unread`,
    );
    server.counts = null;
  },
);
