// @vitest-environment jsdom
import type { FirmSite } from '@tatva/contracts';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { JobSite } from './SiteWork';

/** The way from a job to the site work of each room the client agreed to. Everybody is made up. */
const read = vi.fn();
vi.mock('./site-api', async (real) => ({
  ...(await real<object>()),
  siteApi: (_firm: string, _job: string, room?: string) => ({ read: () => read(room) as unknown }),
}));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLDivElement;
let root: Root;
const rooms = [
  { room_id: 'b', title: 'Second bedroom', stages_done: 1 },
  { room_id: 'a', title: 'Bedroom', stages_done: 0 },
];
const site = (room = 'b'): FirmSite => ({
  agreed: {
    version: room === 'b' ? 2 : 1,
    at: '2026-12-20T10:00:00.000Z',
    room_id: room,
    design_version: 1,
    moved_on: false,
  },
  rooms,
  can_write: true,
  stages: [],
  questions: [],
});
beforeEach(() => {
  read.mockImplementation((room?: string) => Promise.resolve({ ok: true, status: 200, data: site(room) })); // prettier-ignore
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  read.mockReset();
});
const draw = (open: boolean) =>
  act(async () => {
    root.render(<JobSite firmId="f" jobId="j" client="Asha Rao" rooms={open} />);
    await Promise.resolve();
  });

it('lists every agreed room with its own way in', async () => {
  await draw(true);
  const links = [...host.querySelectorAll('a')];
  expect(links.map((a) => a.getAttribute('aria-label'))).toEqual(['Open the site work of Second bedroom', 'Open the site work of Bedroom']); // prettier-ignore
  expect(links[1]!.getAttribute('href')).toContain('/a?tab=site');
  expect(host.textContent).toContain('Second bedroom: 1 of');
});

it('lets whoever cannot open a room choose which one to work on', async () => {
  await draw(false);
  expect(host.querySelector('a')).toBeNull();
  const select = host.querySelector('select')!;
  expect(select.value).toBe('b');
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(select, 'a');
    select.dispatchEvent(new Event('change', { bubbles: true }));
    await Promise.resolve();
  });
  expect(read).toHaveBeenLastCalledWith('a');
  expect(host.querySelector('select')!.value).toBe('a');
});
