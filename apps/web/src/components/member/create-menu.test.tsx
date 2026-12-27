// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

/** UX-08 FR-1: "Continue my project" goes to the member's project, and says so only when there is one. */
const io = vi.hoisted(() => ({ memberFetch: vi.fn(), push: vi.fn() }));
vi.mock('next/navigation', () => ({
  usePathname: () => '/home',
  useRouter: () => ({ push: io.push }),
}));
vi.mock('@/lib/member-api', () => ({ memberFetch: io.memberFetch }));
vi.mock('@/lib/web-events', () => ({ webEvent: vi.fn() }));
const { MemberRail } = await import('./MemberNav');
const { createIntents, shellItems } = await import('@/lib/site-nav');

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const features = { projectSpine: true } as Parameters<typeof createIntents>[0];
const project = (id: string, at: string, over: object = {}) => ({
  id,
  name: id,
  invite_id: null,
  last_activity_at: at,
  ...over,
});
let projects: object[] | null = [];
let last: object | null = null;
let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  projects = [
    project('old', '2026-12-01T00:00:00Z'),
    project('new', '2026-12-20T00:00:00Z'),
    project('invited', '2026-12-25T00:00:00Z', { invite_id: 'i' }),
  ];
  last = null;
  io.push.mockReset();
  io.memberFetch
    .mockReset()
    .mockImplementation((path: string) =>
      Promise.resolve(
        path === '/me/last-project'
          ? { ok: true, data: { last } }
          : projects
            ? { ok: true, data: { data: projects } }
            : { ok: false, status: 500, code: 'X', details: {} },
      ),
    );
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});
const open = async (lastProject = false) => {
  act(() =>
    root.render(
      <MemberRail
        items={shellItems(features, 'homeowner')}
        intents={createIntents(features)}
        lastProject={lastProject}
      />,
    ),
  );
  // Nothing is read until the button is reached.
  expect(io.memberFetch).not.toHaveBeenCalled();
  const button = [...host.querySelectorAll('button')].find((b) => b.textContent === 'Create')!;
  await act(async () => {
    button.focus();
    button.click();
    await new Promise((r) => setTimeout(r, 0));
  });
};
const items = () => [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')];
const pick = (label: string) =>
  act(() =>
    items()
      .find((i) => i.textContent.trim() === label)!
      .click(),
  );

it('opens the project that changed last, never one only invited to', async () => {
  await open();
  pick('Continue my project');
  expect(io.push).toHaveBeenCalledWith('/projects/new');
});

it('opens the job left open last when the server remembers it', async () => {
  last = { project_id: 'old', name: 'Old', job_id: 'j1' };
  await open(true);
  pick('Continue my project');
  expect(io.push).toHaveBeenCalledWith('/projects/old/jobs/j1');
});

it('offers to start one when there is none', async () => {
  projects = [];
  await open();
  pick('Start a project');
  expect(io.push).toHaveBeenCalledWith('/projects?new=1');
});

it('does not say there is none when the projects could not be read', async () => {
  projects = null;
  await open();
  pick('Continue my project');
  expect(io.push).toHaveBeenCalledWith('/projects');
});
