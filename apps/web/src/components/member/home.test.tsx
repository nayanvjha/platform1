// @vitest-environment jsdom
import { act, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

/** UX-08 design pass: the homeowner Home (TEST FIXTURES only). */
const memberFetch = vi.fn<(path: string) => Promise<unknown>>();
vi.mock('@/lib/member-api', () => ({ memberFetch: (path: string) => memberFetch(path) }));

const { HomeLead } = await import('./HomeLead');
const { HomeToday } = await import('./HomeToday');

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
});
const render = (ui: ReactElement) => act(() => Promise.resolve(root.render(ui)));

it('leads with the sample room, its words and the one filled action', async () => {
  await render(<HomeLead href="/studio/ai/workspace" />);
  expect(host.querySelector('h1')!.textContent).toBe('See your room in a new style');
  const action = [...host.querySelectorAll('a')].map((a) => [
    a.textContent,
    a.getAttribute('href'),
  ]);
  expect(action).toEqual([['Redesign my room with Tatva AI', '/studio/ai/workspace']]);
  expect(host.textContent).toContain('Sample room. After made with Tatva AI.');
  expect(host.querySelectorAll('img')).toHaveLength(2);
  expect(host.querySelector('input[type="range"]')!.getAttribute('aria-label')).toBe(
    'Before and after divider',
  );
});

it('orders Waiting, Your projects with their covers, then Continue', async () => {
  const T = new Date().toISOString();
  const block = (items: unknown[]) => ({ status: 'ok', items, total: items.length });
  memberFetch.mockResolvedValue({
    ok: true,
    status: 200,
    data: {
      waiting: block([{ kind: 'invite', id: 'w1', home_project: null, job_title: null }]),
      projects: block([
        { id: 'p1', name: 'Our flat', has_cover: true, asset_count: 2, last_activity_at: T },
        { id: 'p2', name: 'Studio', has_cover: false, asset_count: 1, last_activity_at: T },
      ]),
      continue: block([{ kind: 'canvas', id: 'c1', title: 'Sketch', updated_at: T }]),
      jobs: block([]),
    },
  });
  await render(<HomeToday role="homeowner" boards={false} />);
  expect([...host.querySelectorAll('h2')].map((h) => h.textContent)).toEqual([
    'Waiting on you',
    'Your projects',
    'Continue',
  ]);
  const projects = [...host.querySelectorAll('[data-testid="home-projects"] a')];
  expect(projects[0]!.querySelector('img')!.getAttribute('src')).toContain(
    '/home-projects/p1/cover/image',
  );
  expect(projects[1]!.querySelector('img')).toBeNull();
  expect(projects[1]!.textContent).toContain('1 item');
});

it('INT-08: Continue starts with the job or project the homeowner had open last', async () => {
  const block = { status: 'ok', items: [], total: 0 };
  const read = (job_id: string | null) => (path: string) =>
    Promise.resolve({
      ok: true,
      status: 200,
      data:
        path === '/me/last-project'
          ? { last: { project_id: 'p1', name: 'Our flat', job_id } }
          : { waiting: block, projects: block, continue: block, jobs: block },
    });
  const link = () => host.querySelector('#today-continue ~ ul a')?.getAttribute('href');
  memberFetch.mockReset();
  memberFetch.mockImplementation(read('j1'));
  await render(<HomeToday role="homeowner" boards={false} />);
  expect(link()).toBeUndefined();
  expect(memberFetch).toHaveBeenCalledTimes(1);
  await render(<HomeToday role="homeowner" boards={false} lastProject />);
  expect(link()).toBe('/projects/p1/jobs/j1');
  expect(host.textContent).toContain('Where you left off');
  memberFetch.mockImplementation(read(null));
  await render(<HomeToday key="again" role="homeowner" boards={false} lastProject />);
  expect(link()).toBe('/projects/p1');
});
