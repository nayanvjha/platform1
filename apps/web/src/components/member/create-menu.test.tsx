// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

/** UX-08 FR-1: "Continue my project" goes to the member's project, and says so only when there is one. */
const io = vi.hoisted(() => ({ memberFetch: vi.fn(), push: vi.fn(), path: '/home' }));
vi.mock('next/navigation', () => ({
  usePathname: () => io.path,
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
  io.path = '/home';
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
const show = (lastProject: boolean) =>
  act(() =>
    root.render(
      <MemberRail
        items={shellItems(features, 'homeowner')}
        intents={createIntents(features)}
        lastProject={lastProject}
      />,
    ),
  );
const create = () => [...host.querySelectorAll('button')].find((b) => b.textContent === 'Create')!;
const open = async (lastProject = false) => {
  show(lastProject);
  // Nothing is read until the button is reached.
  expect(io.memberFetch).not.toHaveBeenCalled();
  const button = create();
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

it('reads again on the next page: a project opened since is the one to continue', async () => {
  last = { project_id: 'old', name: 'Old', job_id: null };
  show(true);
  // The pointer passed over the button and went on; the menu was never opened.
  await act(async () => {
    create().focus();
    await new Promise((r) => setTimeout(r, 0));
  });
  expect(io.memberFetch).toHaveBeenCalledTimes(1);
  last = { project_id: 'new', name: 'New', job_id: null };
  io.path = '/projects/new';
  show(true);
  await act(async () => {
    create().blur();
    create().focus();
    create().click();
    await new Promise((r) => setTimeout(r, 0));
  });
  pick('Continue my project');
  expect(io.push).toHaveBeenCalledWith('/projects/new');
});

it('offers a bedroom to plan only while that page is on', () => {
  const hrefs = (bedroom?: true) => createIntents({ ...features, bedroom }).map((i) => i.href);
  expect(hrefs()).not.toContain('/studio/room');
  expect(hrefs(true)).toContain('/studio/room');
  // A home owner's page: a professional is not offered it, as on the phone.
  const pro = createIntents({ ...features, bedroom: true }, 'professional');
  expect(pro.map((i) => i.href)).not.toContain('/studio/room');
});
