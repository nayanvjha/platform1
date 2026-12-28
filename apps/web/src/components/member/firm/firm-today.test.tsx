// @vitest-environment jsdom
import type { Firm, FirmToday, FirmTodayItem } from '@tatva/contracts';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { FirmTodayTab } from './FirmTodayTab';

/** The first tab of a firm. Everybody is made up. */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLDivElement;
let root: Root;
const jobs = vi.fn();
const clients = vi.fn();
const draw = (data: FirmToday) =>
  act(async () => {
    root.render(
      <FirmTodayTab
        firm={{ id: 'f', role: 'owner' } as unknown as Firm}
        onJobs={jobs}
        onClients={clients}
        read={read(data)}
      />,
    );
    await new Promise((done) => setTimeout(done, 20));
  });
const read = (data: FirmToday) => () => Promise.resolve({ ok: true as const, status: 200, data });
const item = (o: Partial<FirmTodayItem>): FirmTodayItem => ({
  kind: 'check_brief',
  job_id: 'j',
  room_id: 'r',
  job: 'Flat 4B',
  client: 'Asha Rao',
  note: null,
  since: '2026-12-26T10:00:00.000Z',
  ...o,
});
beforeEach(() => {
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

it('gives every line one action that opens the right part of the room', async () => {
  await draw({
    items: [
      item({ kind: 'change_asked', note: 'Sliding doors, please.' }),
      item({ kind: 'make_proposal', room_id: 's' }),
      item({ room_id: 't' }),
    ],
    with_clients: 2,
    has_jobs: true,
  });
  expect(host.querySelector('h2')!.textContent).toBe('3 things need you');
  expect(host.textContent).toContain('Asha Rao asked for a change');
  expect(host.querySelector('q')!.textContent).toBe('Sliding doors, please.');
  expect(host.textContent).toContain('2 proposals are waiting for a client’s answer');
  const rows = [...host.querySelectorAll('li')];
  expect(rows.map((r) => r.querySelectorAll('a, button').length)).toEqual([1, 1, 1]);
  expect(rows.map((r) => r.querySelector('a')!.getAttribute('href'))).toEqual([
    '/firm/f/jobs/j/rooms/r?tab=design',
    '/firm/f/jobs/j/rooms/s?tab=proposal',
    '/firm/f/jobs/j/rooms/t?tab=brief',
  ]);
});

it('says so when nothing needs the person', async () => {
  await draw({ items: [], with_clients: 0, has_jobs: true });
  expect(host.querySelector('h2')!.textContent).toBe('Nothing needs you');
  expect(host.querySelector('ul')).toBeNull();
  act(() => host.querySelector('button')!.click());
  expect(jobs).toHaveBeenCalledOnce();
});

it('tells a new firm where to begin', async () => {
  await draw({ items: [], with_clients: 0, has_jobs: false });
  expect(host.querySelector('h2')!.textContent).toBe('Begin with a client');
  act(() => host.querySelector('button')!.click());
  expect(clients).toHaveBeenCalledOnce();
});

it('opens the proposal where the firm’s own check waits', async () => {
  await draw({
    items: [item({ kind: 'check_quote' }), item({ kind: 'quote_wrong', room_id: 's' })],
    with_clients: 0,
    has_jobs: true,
  });
  expect(host.textContent).toContain('The quote for Asha Rao needs your firm’s check');
  expect(host.querySelector('a')!.getAttribute('href')).toBe('/firm/f/jobs/j/rooms/r?tab=proposal');
});
