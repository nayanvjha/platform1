// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

/** UX-08 FR-9: the signed-in frame says when the browser has no connection. */
vi.mock('next/navigation', () => ({
  usePathname: () => '/home',
  useRouter: () => ({ push: vi.fn() }),
}));
vi.mock('@/lib/member-api', () => ({
  memberFetch: () => Promise.resolve({ ok: false, status: 0 }),
}));

const { MemberShell } = await import('./MemberShell');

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
