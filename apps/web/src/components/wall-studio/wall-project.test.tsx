// @vitest-environment jsdom
import type { AppFeatures, Me } from '@tatva/contracts';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { AiContext } from '@/components/ai-helpers/AiFrame';

/** INT-01 FR-5, FR-6 and AC-6 in Wall Studio. TEST FIXTURES only. */
const P = '00000000-0000-4000-8000-0000000c1001';
const FILE = '00000000-0000-4000-8000-0000000c1002';
const FILE_2 = '00000000-0000-4000-8000-0000000c1003';
const nav = vi.hoisted(() => ({ query: '', replace: vi.fn() }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: nav.replace }),
  usePathname: () => '/studio/wall/result/1',
  useSearchParams: () => new URLSearchParams(nav.query),
}));
type Init = { method?: string; headers?: Record<string, string>; body?: unknown };
const api = vi.hoisted(() => vi.fn<(path: string, schema: unknown, init?: object) => unknown>());
vi.mock('@/lib/member-api', () => ({
  memberFetch: (path: string, schema: unknown, init?: object) =>
    Promise.resolve(api(path, schema, init)),
}));
import { forgetProjectContext } from '@/lib/project-context';
import { WALL_PROJECT as C } from './copy';
import { WallGate } from './WallFrame';
import { WallIntro } from './WallIntro';
import { SaveWallToProject } from './WallProject';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const ctx = (project: 'on' | 'off') =>
  ({
    me: { id: 'me' } as Me,
    role: 'homeowner',
    suspended: false,
    features: {
      flags: {
        mvx_project_context: { state: project },
        project_spine: { state: 'on' },
        ai_redesign: { state: 'on' },
      },
    } as unknown as AppFeatures,
  }) as AiContext;

let host: HTMLDivElement;
let root: Root;
let saveAnswer: unknown;
const saves = () =>
  api.mock.calls
    .filter((c) => (c[2] as Init | undefined)?.method === 'POST')
    .map((c) => ({ path: c[0], init: c[2] as Init }));
beforeEach(() => {
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
  forgetProjectContext();
  nav.query = `project=${P}`;
  saveAnswer = { ok: true, status: 201, data: {} };
  api.mockReset().mockImplementation((path, _s, init) => {
    if ((init as Init | undefined)?.method === 'POST') return saveAnswer;
    if (path.includes('/context'))
      return {
        ok: true,
        status: 200,
        data: { project: { id: P, name: 'My home', kind: 'project' }, place: { city: 'Indore' } },
      };
    return { ok: true, status: 200, data: { data: [{ id: P, name: 'My home', role: 'owner' }] } };
  });
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});
const show = async (file: string, project: 'on' | 'off' = 'on') => {
  await act(async () => {
    root.render(
      <WallGate ctx={ctx(project)} choose={false}>
        {() => <SaveWallToProject fileId={file} />}
      </WallGate>,
    );
    await Promise.resolve();
  });
  await act(() => Promise.resolve());
};
const button = (name: string) =>
  [...host.querySelectorAll('button')].find((b) => b.textContent === name);
const press = async (name: string) => {
  await act(async () => {
    button(name)!.click();
    await Promise.resolve();
  });
  await act(() => Promise.resolve());
};

it('shows the project and saves the design to it in one press', async () => {
  await show(FILE);
  expect(host.querySelector(`a[href="/projects/${P}"]`)?.textContent).toBe('Open My home, Indore');
  await press(C.save('My home'));
  expect(saves()).toHaveLength(1);
  expect(saves()[0]!.path).toBe(`/home-projects/${P}/assets`);
  expect(saves()[0]!.init.body).toEqual({ kind: 'file', file_id: FILE, title: 'Wall design' });
  expect(host.querySelector('[role=status]')?.textContent).toBe(C.saved('My home'));
  // Another design of the same run is not saved by that.
  await show(FILE_2);
  expect(button(C.save('My home'))).toBeTruthy();
});

it('says so when it fails, and tries again under the same key', async () => {
  saveAnswer = { ok: false, status: 0 };
  await show(FILE);
  await press(C.save('My home'));
  expect(host.querySelector('[role=alert]')?.textContent).toBe(C.offline);
  saveAnswer = { ok: true, status: 201, data: {} };
  await press(C.save('My home'));
  const [a, b] = saves().map((s) => s.init.headers!['idempotency-key']);
  expect(a).toBeTruthy();
  expect(b).toBe(a);
});

it('with no project, the one chosen takes the design', async () => {
  nav.query = '';
  await show(FILE);
  await press('Choose a project');
  await act(async () => {
    [...document.querySelectorAll('button')].find((b) => b.textContent === 'My home')!.click();
    await Promise.resolve();
  });
  await act(() => Promise.resolve());
  expect(nav.replace).toHaveBeenCalledWith(`/studio/wall/result/1?project=${P}`, { scroll: false });
  expect(saves()[0]!.path).toBe(`/home-projects/${P}/assets`);
  expect(host.textContent).toContain(C.saved('My home'));
});

it('the project goes with the member to the next step, and nothing is read while it is off', async () => {
  const intro = async (state: 'on' | 'off') => {
    await act(async () => {
      root.render(<WallGate ctx={ctx(state)}>{(c) => <WallIntro ctx={c} />}</WallGate>);
      await Promise.resolve();
    });
    return host.querySelector('a[href^="/studio/wall/start"]')?.getAttribute('href');
  };
  expect(await intro('off')).toBe('/studio/wall/start');
  expect(api).not.toHaveBeenCalled();
  expect(await intro('on')).toBe(`/studio/wall/start?project=${P}`);
});
