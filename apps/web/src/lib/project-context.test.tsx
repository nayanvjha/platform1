// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** INT-01 FR-4 and FR-5 on the web: one shared read of the project, and choosing one in place. */
const io = vi.hoisted(() => ({
  memberFetch: vi.fn(),
  replace: vi.fn(),
  params: new URLSearchParams(),
}));
vi.mock('@/lib/member-api', () => ({ memberFetch: io.memberFetch }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: io.replace }),
  usePathname: () => '/professionals',
  useSearchParams: () => io.params,
}));
import { PageProjectChip, PROJECT_CHIP } from '@/components/member/ProjectContextChip';
import {
  CONTEXT_FRESH_MS,
  forgetProjectContext,
  ProjectContextProvider,
  useProjectContext,
  useProjectRead,
} from './project-context';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const A = '11111111-1111-4111-8111-111111111111';
const context = (name = 'My home') => ({
  ok: true,
  data: {
    context_version: 1,
    project: { id: A, name, kind: 'project' },
    place: { city: 'Indore' },
  },
});
const project = (n: number, over: object = {}) => ({
  id: `p${n}`,
  name: `Home ${n}`,
  role: 'owner',
  invite_id: null,
  ...over,
});
let list: object[] = [];
let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  forgetProjectContext();
  io.params = new URLSearchParams();
  list = [project(1), project(2, { role: 'viewer' }), project(3, { invite_id: 'i' })];
  io.replace.mockReset();
  io.memberFetch
    .mockReset()
    .mockImplementation((path: string, _s: unknown, init?: object) =>
      Promise.resolve(
        init && 'method' in init
          ? { ok: true, data: { id: 'new', name: 'Lake house' } }
          : path === '/me/projects'
            ? { ok: true, data: { data: list } }
            : context(),
      ),
    );
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.useRealTimers();
});
const settle = () => act(async () => new Promise((r) => setTimeout(r, 0)));
const show = async (el: React.ReactElement) => {
  act(() => root.render(el));
  await settle();
};
const press = async (words: string) => {
  const b = [...host.querySelectorAll('button')].find((x) => x.textContent === words);
  if (!b) throw new Error(`no button "${words}" in: ${host.textContent}`);
  act(() => b.click());
  await settle();
};
const type = (el: HTMLInputElement, value: string) =>
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
const reads = () =>
  io.memberFetch.mock.calls.filter(([p]) => String(p).includes('/context')).length;

function Name({ id }: { id: string | null }) {
  const load = useProjectRead(id);
  return <i>{load.status === 'ready' ? load.context.project.name : load.status}</i>;
}
function Shared() {
  const at = useProjectContext();
  return <b>{`${at.projectId}:${at.status}`}</b>;
}

describe('the shared read', () => {
  it('asks once for every part of the page, and again only after a minute', async () => {
    await show(
      <>
        <Name id={A} />
        <Name id={A} />
      </>,
    );
    expect(host.textContent).toBe('My homeMy home');
    expect(reads()).toBe(1);
    // The next tool, within the minute.
    await show(<Name key="next" id={A} />);
    expect(reads()).toBe(1);
    // A page that comes back into view after it.
    const now = Date.now();
    vi.spyOn(Date, 'now').mockReturnValue(now + CONTEXT_FRESH_MS + 1);
    io.memberFetch.mockResolvedValue(context('Our home'));
    act(() => void document.dispatchEvent(new Event('visibilitychange')));
    await settle();
    expect(reads()).toBe(2);
    expect(host.textContent).toBe('Our home');
    vi.restoreAllMocks();
  });

  it('reads again after a change, and never keeps a failure', async () => {
    io.memberFetch.mockResolvedValueOnce({ ok: false, status: 0, code: 'NETWORK', details: {} });
    await show(<Name id={A} />);
    expect(host.textContent).toBe('unavailable');
    await show(<Name key="b" id={A} />);
    expect(host.textContent).toBe('My home');
    forgetProjectContext(A);
    await show(<Name key="c" id={A} />);
    expect(reads()).toBe(3);
  });

  it('reads nothing with no project', async () => {
    await show(<Name id={null} />);
    expect(host.textContent).toBe('none');
    expect(reads()).toBe(0);
  });
});

describe('the project of a page', () => {
  // A new element each time, as a changed address renders the page again.
  const page = () => (
    <ProjectContextProvider drop={['city']}>
      <PageProjectChip />
      <Shared />
    </ProjectContextProvider>
  );

  it('is the one in the address; anything that is no id is no project', async () => {
    io.params = new URLSearchParams({ project: A });
    await show(page());
    const chip = host.querySelector('[data-testid="project-context-chip"]')!;
    expect(chip.textContent).toBe('Open My home, Indore');
    expect(host.querySelector('b')!.textContent).toBe(`${A}:ready`);
    expect(reads()).toBe(1);
    io.params = new URLSearchParams({ project: 'my home' });
    await show(page());
    expect(host.querySelector('b')!.textContent).toBe('null:none');
  });

  it('one that cannot be read says so, and another can be chosen', async () => {
    io.params = new URLSearchParams({ project: A });
    io.memberFetch.mockImplementation((path: string) =>
      Promise.resolve(
        path === '/me/projects'
          ? { ok: true, data: { data: list } }
          : { ok: false, status: 404, code: 'NOT_FOUND', details: {} },
      ),
    );
    await show(page());
    expect(host.textContent).toContain(PROJECT_CHIP.unavailable);
    await press(PROJECT_CHIP.choose);
    await press('Home 1');
    expect(io.replace).toHaveBeenCalledWith('/professionals?project=p1', { scroll: false });
  });

  it('can be chosen without leaving: only projects the member can change are offered', async () => {
    io.params = new URLSearchParams({ trade: 'carpenters', city: 'indore' });
    await show(page());
    expect(io.memberFetch).not.toHaveBeenCalled();
    await press(PROJECT_CHIP.choose);
    expect(host.querySelector('[role="dialog"]')).not.toBeNull();
    expect(host.textContent).not.toContain('Home 2');
    expect(host.textContent).not.toContain('Home 3');
    await press('Home 1');
    // The city belonged to no project, or to another one, so it is chosen afresh.
    expect(io.replace).toHaveBeenCalledWith('/professionals?trade=carpenters&project=p1', {
      scroll: false,
    });
    expect(host.querySelector('[role="dialog"]')).toBeNull();
  });

  it('offers a search from eight projects', async () => {
    list = [1, 2, 3, 4, 5, 6, 7, 8].map((n) => project(n));
    await show(page());
    await press(PROJECT_CHIP.choose);
    type(host.querySelector('input')!, 'home 3');
    expect(host.textContent).toContain('Home 3');
    expect(host.textContent).not.toContain('Home 8');
    type(host.querySelector('input')!, 'office');
    expect(host.textContent).toContain(PROJECT_CHIP.noMatch);
  });

  it('a new project is made and chosen in place', async () => {
    await show(page());
    await press(PROJECT_CHIP.choose);
    await press(PROJECT_CHIP.newProject);
    await press(PROJECT_CHIP.create);
    expect(host.textContent).toContain(PROJECT_CHIP.empty);
    type(host.querySelector('input')!, 'Lake house');
    await press(PROJECT_CHIP.create);
    expect(io.memberFetch).toHaveBeenLastCalledWith('/home-projects', expect.anything(), {
      method: 'POST',
      body: { name: 'Lake house' },
    });
    expect(io.replace).toHaveBeenCalledWith('/professionals?project=new', { scroll: false });
  });

  it('says so when the projects cannot be read', async () => {
    io.memberFetch.mockResolvedValue({ ok: false, status: 500, code: 'X', details: {} });
    await show(page());
    await press(PROJECT_CHIP.choose);
    expect(host.querySelector('[role="alert"]')!.textContent).toBe(PROJECT_CHIP.failed);
  });
});
