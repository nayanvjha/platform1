// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

/** UX-07 FR-8: the professional's "All jobs" on the web. TEST FIXTURES only. */
type Reply = { ok: boolean; status: number; data?: unknown; code?: string; details?: object };
const memberFetch = vi.fn<(path: string) => Promise<Reply>>();
vi.mock('@/lib/member-api', () => ({ memberFetch: (path: string) => memberFetch(path) }));
const { ProJobs } = await import('./ProJobs');

const uuid = (n: number) => `00000000-0000-4000-8000-0000000000${String(n).padStart(2, '0')}`;
const job = (n: number, o: object = {}) => ({
  id: uuid(n),
  conversation_id: uuid(90),
  title: `Job ${n}`,
  status: 'active',
  my_side: 'professional',
  counterpart_name: 'Asha',
  current_version: 1,
  current_total_paise: 12_400_000,
  needs_me: [],
  updated_at: '2026-12-20T10:00:00.000Z',
  ...o,
});
const ok = (data: unknown[], next_cursor: string | null = null): Reply => ({
  ok: true,
  status: 200,
  data: { data, next_cursor },
});

let host: HTMLDivElement;
let root: Root;
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
beforeEach(() => {
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
  memberFetch.mockReset();
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});
const show = () =>
  act(async () => {
    root.render(<ProJobs />);
    await Promise.resolve();
  });
const press = (name: string) =>
  act(async () => {
    [...host.querySelectorAll('button')].find((b) => b.textContent === name)!.click();
    await Promise.resolve();
  });
const headings = () => [...host.querySelectorAll('h2')].map((h) => h.textContent);

it('lists every client job by where it stands, and opens its quote', async () => {
  memberFetch.mockResolvedValue(
    ok([
      job(1),
      job(2, { status: 'closed' }),
      job(3, { status: 'proposed', needs_me: ['send_estimate'], current_version: null }),
      job(4, { status: 'proposed', current_version: 2 }),
      // The member's own home: they are the client here, so it is not one of their jobs.
      job(5, { my_side: 'homeowner', title: 'My own kitchen' }),
    ]),
  );
  await show();
  expect(headings()).toEqual(['Needs you', 'Waiting for client', 'Active', 'Closed']);
  expect(host.textContent).toContain('Asha. Send the quote');
  expect(host.textContent).toContain('Asha. Version 2 sent');
  expect(host.textContent).not.toContain('My own kitchen');
  expect(host.querySelector(`a[href="/pro/quotes/${uuid(1)}"]`)?.textContent).toBe('Job 1');
});

it('reads the next page, once for each job, and says so when that fails', async () => {
  memberFetch.mockResolvedValueOnce(ok([job(1)], 'next page'));
  await show();
  memberFetch.mockResolvedValueOnce({ ok: false, status: 0 });
  await press('Show more');
  expect(host.querySelector('[role=alert]')?.textContent).toBe('That did not load. Try again.');
  memberFetch.mockResolvedValueOnce(ok([job(1), job(2)]));
  await press('Show more');
  expect(memberFetch).toHaveBeenLastCalledWith('/projects?limit=20&cursor=next%20page');
  expect([...host.querySelectorAll('li a')].map((a) => a.textContent)).toEqual(['Job 1', 'Job 2']);
  expect(host.querySelector('button')).toBeNull();
});

it('sends somebody who never registered to registration', async () => {
  memberFetch.mockImplementation((path) =>
    Promise.resolve(
      path.startsWith('/projects')
        ? ok([])
        : { ok: false, status: 404, code: 'NOT_FOUND', details: { reason: 'not_started' } },
    ),
  );
  await show();
  await act(() => Promise.resolve());
  expect(host.querySelector('a[href="/professionals/register"]')).not.toBeNull();
});
