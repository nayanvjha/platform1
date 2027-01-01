// @vitest-environment jsdom
import { createBlankPlan } from '@tatva/design';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { beforeEach, expect, it, vi } from 'vitest';

/** INT-01: a project changed from Plan Studio is read again by the next tool (TEST FIXTURES only). */
const io = vi.hoisted(() => ({ forget: vi.fn(), memberFetch: vi.fn() }));
vi.mock('@/lib/project-context', () => ({ forgetProjectContext: io.forget }));
vi.mock('@/lib/member-api', async (original) => ({
  ...(await original<object>()),
  memberFetch: io.memberFetch,
}));
vi.mock('./member-client', () => ({ readMember: () => Promise.resolve({ kind: 'signed_in' }) }));
const { createAccountSync } = await import('./account-sync');
const { ProjectsPage, PROJECTS_COPY } = await import('./ProjectsPage');

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const PROJECT = '33333333-3333-4333-8333-333333333333';
const PLAN = '11111111-1111-4111-8111-111111111111';
const at = '2026-12-20T10:00:00.000Z';
const settle = () => new Promise((r) => setTimeout(r, 20));

beforeEach(() => {
  vi.clearAllMocks();
  window.localStorage.clear();
});

it('answers saved from the editor to the project, and only when they were kept', async () => {
  let kept = false;
  io.memberFetch.mockImplementation((path: string) =>
    Promise.resolve(
      path.startsWith('/home-projects/')
        ? kept
          ? { ok: true, status: 200, data: {} }
          : { ok: false, status: 500, code: null, details: {} }
        : path.endsWith('/locks')
          ? { ok: true, status: 200, data: { items: [] } }
          : {
              ok: true,
              status: 200,
              data: { id: PLAN, current_version: 4, updated_at: at, project_id: PROJECT },
            },
    ),
  );
  const sync = createAccountSync({
    planId: 'device-1',
    link: {
      moved_to: PLAN,
      project_id: PROJECT,
      version: 3,
      user_id: '22222222-2222-4222-8222-222222222222',
    },
    onState: () => undefined,
    autosave: { debounceMs: 0, minGapMs: 0 },
  });
  const extras = { locks: [], turns: [], requirements: null };
  const patched = () =>
    io.memberFetch.mock.calls.filter(([p]) => p === `/home-projects/${PROJECT}`).length;
  sync.push(createBlankPlan('One'), extras);
  await settle();
  expect(patched()).toBe(1);
  expect(io.forget).not.toHaveBeenCalled();
  kept = true;
  sync.push(createBlankPlan('Two'), extras);
  await settle();
  expect(patched()).toBe(2);
  expect(io.forget).toHaveBeenCalledExactlyOnceWith(PROJECT);
});

it('a deleted project', async () => {
  const item = { id: PROJECT, name: 'Our flat', archived: false, plan_count: 1, updated_at: at };
  io.memberFetch.mockImplementation((_path: string, _schema: unknown, init?: { method?: string }) =>
    Promise.resolve({
      ok: true,
      status: 200,
      data: init?.method === 'DELETE' ? null : { items: [item], next_cursor: null },
    }),
  );
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  await act(async () => {
    root.render(<ProjectsPage />);
    await settle();
  });
  const press = (name: string) =>
    act(async () => {
      [...host.querySelectorAll('button')].find((b) => b.textContent === name)!.click();
      await settle();
    });
  await press(PROJECTS_COPY.delete);
  expect(io.forget).not.toHaveBeenCalled();
  await press(PROJECTS_COPY.yes_delete);
  expect(io.forget).toHaveBeenCalledExactlyOnceWith(PROJECT);
  act(() => root.unmount());
  host.remove();
});
