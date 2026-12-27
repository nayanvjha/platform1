// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { memberFetch } from '@/lib/member-api';
import { NotificationsList } from './NotificationsList';

/** AI-12 FR-5: a design somebody sent opens from the updates; a phone-only link stays plain words. */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
vi.mock('@/lib/member-api', () => ({ memberFetch: vi.fn(), signInFor: (p: string) => p }));

it('links a design sent to the member while it is still shared', async () => {
  const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
  const row = (n: number, deep_link: string, stale = false) => ({
    id: id(n),
    title: `Update ${n}`,
    body: null,
    deep_link,
    read_at: null,
    created_at: '2026-12-27T06:00:00.000Z',
    stale,
  });
  vi.mocked(memberFetch).mockResolvedValue({
    ok: true,
    status: 200,
    data: {
      data: [
        row(1, `/rooms/sent-to-me/${id(9)}`),
        row(2, `/rooms/sent-to-me/${id(8)}`, true),
        row(3, '/messages/phone-only'),
      ],
      unread_count: 3,
    },
  } as never);
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  await act(async () => {
    root.render(<NotificationsList />);
    await Promise.resolve();
  });
  expect([...host.querySelectorAll('a')].map((a) => a.getAttribute('href'))).toEqual([
    `/rooms/sent-to-me/${id(9)}`,
  ]);
  act(() => root.unmount());
  host.remove();
});
