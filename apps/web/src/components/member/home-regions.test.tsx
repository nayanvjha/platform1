// @vitest-environment jsdom
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** UX-08 FR-4: the homeowner Home's next step, sentence for Tatva AI and first ideas (TEST FIXTURES). */
const io = vi.hoisted(() => ({
  memberFetch: vi.fn(),
  push: vi.fn(),
  memberOrderOn: vi.fn(),
  readFeed: vi.fn(),
  readMemberFeed: vi.fn(),
}));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: io.push }),
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock('@/lib/member-api', () => ({ memberFetch: io.memberFetch }));
vi.mock('@/lib/web-ideas', () => ({
  memberOrderOn: io.memberOrderOn,
  readFeed: io.readFeed,
  readMemberFeed: io.readMemberFeed,
}));
const { HomeNext } = await import('./HomeNext');
const { DescribeRoom } = await import('./DescribeRoom');
const { clearDrafts } = await import('@/lib/reply-draft');
const { UPLOAD_PROJECT_KEY } = await import('../plan-studio/account/UploadToProject');
const { IdeasRail } = await import('./IdeasRail');
const { readBrief } = await import('@/components/ai-workspace/brief-handover');
const { siteFeaturesFrom } = await import('@/lib/site-features');

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  for (const f of Object.values(io)) f.mockReset();
  sessionStorage.clear();
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});
const settle = () => new Promise((r) => setTimeout(r, 0));
const render = (ui: ReactNode) =>
  act(async () => {
    root.render(ui);
    await settle();
  });
const button = (words: string) =>
  [...host.querySelectorAll('button')].find((b) => b.textContent.trim() === words)!;
const type = (input: HTMLInputElement, value: string) =>
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });

describe('HomeNext', () => {
  const tools = { ideas: true, canvas: false, design: true };
  const step = {
    id: 'find_ideas',
    title: 'Collect ideas you like',
    line: 'Save a few pictures.',
    reason: 'Suggested by your project',
    action: { label: 'Find ideas', route: '/canvas' },
  };
  const answers = (projects: object[] | null) =>
    io.memberFetch.mockImplementation((path: string) =>
      Promise.resolve(
        path.endsWith('/next-step')
          ? { ok: true, data: { step } }
          : path === '/home-projects'
            ? { ok: true, data: { id: 'made', name: 'Our flat' } }
            : projects
              ? { ok: true, data: { data: projects } }
              : { ok: false, status: 500 },
      ),
    );
  const flat = {
    id: 'p1',
    name: 'Our flat',
    invite_id: null,
    last_activity_at: '2026-12-20T00:00:00Z',
  };

  it('shows the step of the project that changed last, and names the project', async () => {
    answers([{ ...flat, id: 'p0', name: 'Old', last_activity_at: '2026-01-01T00:00:00Z' }, flat]);
    await render(<HomeNext tools={tools} lastProject={false} quiet />);
    expect(io.memberFetch.mock.calls.map((c) => String(c[0]))).toContain(
      '/home-projects/p1/next-step',
    );
    expect(host.textContent).toContain('Next for Our flat');
    expect(host.querySelector('a')!.getAttribute('href')).toBe('/ideas');
  });

  it('with no project, the step is to start one, and the new one opens', async () => {
    answers([]);
    await render(<HomeNext tools={tools} lastProject={false} quiet />);
    expect(host.querySelector('h2')!.textContent).toBe('Start your first project');
    act(() => button('Start a project').click());
    type(host.querySelector('input')!, 'Our flat');
    await act(async () => {
      button('Create').click();
      await settle();
    });
    expect(io.push).toHaveBeenCalledWith('/projects/made');
  });

  it('a failed read says so instead of offering a first project', async () => {
    answers(null);
    await render(<HomeNext tools={tools} lastProject={false} quiet />);
    expect(host.textContent).toContain('Could not load your next step');
    expect(host.textContent).not.toContain('Start your first project');
    answers([flat]);
    await act(async () => {
      button('Retry').click();
      await settle();
    });
    expect(host.textContent).toContain('Next for Our flat');
  });
});

it('the sentence goes to the guided flow in the tab, never in the address', async () => {
  await render(<DescribeRoom />);
  const go = button('Continue with Tatva AI');
  expect(go.disabled).toBe(true);
  type(host.querySelector('input')!, '  A calm bedroom ');
  act(() => go.click());
  expect(io.push).toHaveBeenCalledExactlyOnceWith('/studio/ai/designer?brief=1');
  expect(readBrief()).toBe('A calm bedroom');
  // Signing out leaves nothing of it for the next person at this computer.
  window.sessionStorage.setItem(UPLOAD_PROJECT_KEY, 'p1');
  clearDrafts();
  expect(readBrief()).toBeNull();
  expect(window.sessionStorage.getItem(UPLOAD_PROJECT_KEY)).toBeNull();
  expect(io.memberFetch).not.toHaveBeenCalled();
});

describe('IdeasRail', () => {
  const idea = (n: number) => ({
    id: `i${n}`,
    project_title: `Room ${n}`,
    image: { w400: null, display: '/x', alt: 'A room' },
    professional: { slug: 'asha', display_name: 'Asha Rao' },
    is_sample: false,
  });
  const ten = { kind: 'ok', data: { data: Array.from({ length: 10 }, (_, n) => idea(n)) } };

  it("shows eight of the member's own feed, with the way to the rest", async () => {
    io.memberOrderOn.mockResolvedValue(true);
    io.readMemberFeed.mockResolvedValue(ten);
    await render(await IdeasRail());
    expect(io.readFeed).not.toHaveBeenCalled();
    expect(host.querySelector('h2')!.textContent).toBe('Saved for you');
    expect(host.querySelectorAll('li')).toHaveLength(8);
    expect(host.querySelector('li a')!.getAttribute('href')).toBe('/ideas/i0');
    expect(host.querySelector('a')!.getAttribute('href')).toBe('/ideas');
  });

  it('is left out with nothing to show and when it cannot be read', async () => {
    io.memberOrderOn.mockResolvedValue(false);
    io.readFeed.mockResolvedValue({ kind: 'ok', data: { data: [] } });
    expect(await IdeasRail()).toBeNull();
    io.readFeed.mockResolvedValue({ kind: 'failed' });
    expect(await IdeasRail()).toBeNull();
  });
});

it('each part is offered only while its switch and what it opens are on', () => {
  const env = { APP_ENV: 'test', WEB_MEMBER_SIGNIN: 'on' };
  const read = (...on: string[]) =>
    siteFeaturesFrom(
      {
        flags: Object.fromEntries(
          ['web_member_shell', ...on].map((k) => [k, { state: 'on', missing: [] }]),
        ),
      },
      env,
    );
  expect(read('mvx_home_next_step', 'project_spine')).toMatchObject({ homeNext: true });
  expect(read('mvx_home_next_step')).not.toHaveProperty('homeNext');
  expect(read('project_spine')).not.toHaveProperty('homeNext');
  expect(read('mvx_home_next_step', 'ai_workspace', 'mvx_ai_designer_entry')).toMatchObject({
    describeRoom: true,
  });
  expect(read('mvx_home_next_step', 'mvx_ai_designer_entry')).not.toHaveProperty('describeRoom');
});
