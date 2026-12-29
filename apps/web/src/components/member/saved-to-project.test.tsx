// @vitest-environment jsdom
import { UUID_PATTERN } from '@tatva/contracts';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** UX-06 FR-3 and FR-4 on the web: boards into a project, the chip and unlinking. API mocked. */
type Init = { method?: string; body?: unknown; headers?: Record<string, string> };
type Reply =
  | { ok: true; data: unknown; status: number }
  | { ok: false; status: number; code: string; details: Record<string, unknown> };
const memberFetch = vi.fn<(path: string, schema: unknown, init?: Init) => Promise<Reply>>();
vi.mock('@/lib/member-api', () => ({
  memberFetch: (path: string, schema: unknown, init?: Init) => memberFetch(path, schema, init),
}));
const push = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const { BoardsHome } = await import('./BoardsHome');
const { SAVED_COPY: C } = await import('./SavedToProject');
const { takeProjectNotice } = await import('@/lib/project-notice');

const ok = (data: unknown): Reply => ({ ok: true, data, status: 200 });
const fail = (status: number, code = 'X', details = {}): Reply => ({
  ok: false,
  status,
  code,
  details,
});
const board = (id: string, name: string, item_count: number) => ({
  id,
  name,
  cover: null,
  thumbs: [],
  item_count,
});
const HOME = { id: 'p1', name: 'My home', role: 'owner', invite_id: null };
const HERS = { id: 'p2', name: 'Asha home', role: 'viewer', invite_id: null };
const asset = (id: string, project_id: string, ref_id: string) => ({ id, project_id, ref_id });

let boards: object[];
let projects: object[];
let library: Record<string, { data: object[]; next_cursor: string | null } | 'failed'>;
let onPost: () => Reply;
let onDelete: () => Reply;

let root: Root;
let host: HTMLDivElement;
const settle = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
const show = async (toProject = true) => {
  act(() => root.render(<BoardsHome embedded toProject={toProject} />));
  await settle();
};
const named = (label: string) => {
  const all = [...document.querySelectorAll<HTMLElement>('button, [role="menuitem"]')];
  const el = all.find((b) => (b.getAttribute('aria-label') ?? b.textContent) === label);
  if (!el) throw new Error(`no button ${label}: ${all.map((b) => b.textContent).join(' | ')}`);
  return el;
};
const press = async (label: string) => {
  act(() => named(label).click());
  await settle();
};
const text = () => document.body.textContent ?? '';
const dialog = () => document.querySelector('[role="dialog"]');
const boxes = () => [...document.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')];
const posts = () =>
  memberFetch.mock.calls.filter(([p]) => p === '/home-projects/from-boards').map(([, , i]) => i!);

beforeEach(() => {
  boards = [board('b1', 'Kitchen', 3), board('b2', 'Study', 2)];
  projects = [];
  library = { first: { data: [], next_cursor: null } };
  onPost = () => ok({ project_id: 'p9', linked: 2, skipped: 0 });
  onDelete = () => ({ ok: true, status: 204, data: null });
  push.mockReset();
  memberFetch.mockReset().mockImplementation((path, _s, init) => {
    if (init?.method === 'DELETE') return Promise.resolve(onDelete());
    if (init?.method === 'POST') return Promise.resolve(onPost());
    if (path.startsWith('/boards?')) return Promise.resolve(ok({ data: boards }));
    if (path === '/me/projects') return Promise.resolve(ok({ data: projects }));
    if (path.startsWith('/me/library')) {
      const page = library[new URLSearchParams(path.split('?')[1]).get('cursor') ?? 'first'];
      return Promise.resolve(page && page !== 'failed' ? ok(page) : fail(500));
    }
    return Promise.resolve(ok({ data: [] }));
  });
  Object.defineProperty(window.navigator, 'onLine', { value: true, configurable: true });
  window.sessionStorage.clear();
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe('Turn these into a project (UX-06 FR-3)', () => {
  it('makes one from the boards, opens it and says so there', async () => {
    await show();
    expect(text()).toContain(C.turnInto);
    await press(C.create);
    expect(dialog()?.textContent).toContain(C.newTitle);
    expect(dialog()?.textContent).toContain(C.linkLine);
    expect(boxes().map((b) => b.checked)).toEqual([true, true]);
    expect(dialog()?.querySelector<HTMLInputElement>('input:not([type])')?.value).toBe('My home');
    act(() => dialog()!.querySelector('form')!.requestSubmit());
    await settle();
    expect(posts()[0]!.body).toEqual({ board_ids: ['b1', 'b2'], name: 'My home' });
    expect(posts()[0]!.headers!['Idempotency-Key']).toMatch(UUID_PATTERN);
    expect(push).toHaveBeenCalledWith('/projects/p9');
    expect(takeProjectNotice('p9')).toBe(C.created(2));
    expect(takeProjectNotice('p9')).toBeNull();
  });

  it('boards the server filed under My designs still count as loose', async () => {
    projects = [{ id: 'p0', name: 'My designs', role: 'owner', invite_id: null }];
    const filed = (id: string, ref: string, linked_by: string) => ({
      ...asset(id, 'p0', ref),
      provenance: { origin: 'board', linked_by },
    });
    library.first = {
      data: [filed('a1', 'b1', 'backfill'), filed('a2', 'b2', 'member')],
      next_cursor: null,
    };
    await show();
    // Offered as a first project, and only the board they put there themselves says where it is.
    expect(text()).toContain(C.turnInto);
    expect(text().split('In project: My designs')).toHaveLength(2);
    await press(C.create);
    expect(boxes().map((b) => b.checked)).toEqual([true, false]);
  });

  it('a retry is the same request, and a changed choice is a new one', async () => {
    onPost = () => fail(500);
    await show();
    await press(C.create);
    const submit = async () => {
      act(() => dialog()!.querySelector('form')!.requestSubmit());
      await settle();
    };
    await submit();
    expect(dialog()?.querySelector('[role="alert"]')?.textContent).toBe(C.failed);
    await submit();
    act(() => boxes()[1]!.click());
    await submit();
    const [a, b, c] = posts().map((i) => i.headers!['Idempotency-Key']);
    expect(b).toBe(a);
    expect(c).not.toBe(a);
    expect(posts()[2]!.body).toEqual({ board_ids: ['b1'], name: 'My home' });
    onPost = () => fail(422, 'DESIGN_LIMIT_REACHED', { limit: 20 });
    await submit();
    expect(dialog()?.textContent).toContain(C.limit(20));
    expect(push).not.toHaveBeenCalled();
  });

  it('needs a board, and a connection', async () => {
    await show();
    await press(C.create);
    act(() => boxes().forEach((b) => b.click()));
    expect(dialog()?.textContent).toContain(C.pickOne);
    expect(dialog()?.querySelector('[type="submit"]')?.hasAttribute('disabled')).toBe(true);
    act(() => boxes()[0]!.click());
    act(() => {
      Object.defineProperty(window.navigator, 'onLine', { value: false, configurable: true });
      window.dispatchEvent(new Event('offline'));
    });
    expect(dialog()?.textContent).toContain(C.offline);
    act(() => dialog()!.querySelector('form')!.requestSubmit());
    await settle();
    expect(posts()).toEqual([]);
  });

  it('is not offered below five things, when all are in one, or while switched off', async () => {
    boards = [board('b1', 'Kitchen', 4)];
    await show();
    expect(text()).not.toContain(C.turnInto);
    boards = [board('b1', 'Kitchen', 9)];
    projects = [HOME];
    library = { first: { data: [asset('a1', 'p1', 'b1')], next_cursor: null } };
    act(() => root.unmount());
    root = createRoot(host);
    await show();
    expect(text()).not.toContain(C.addToLine(1));
    act(() => root.unmount());
    root = createRoot(host);
    memberFetch.mockClear();
    await show(false);
    expect(text()).toContain('Kitchen');
    expect(text()).not.toContain('In project');
    expect(memberFetch.mock.calls.some(([p]) => p === '/me/projects')).toBe(false);
  });

  it('draws nothing when the links cannot be read: no chip is better than a wrong one', async () => {
    projects = [HOME];
    library = { first: 'failed' };
    await show();
    expect(text()).toContain('Kitchen');
    expect(text()).not.toContain(C.addTo);
    expect(document.querySelector('[aria-haspopup="menu"]')).toBeNull();
  });
});

describe('In a project (UX-06 FR-4)', () => {
  beforeEach(() => {
    projects = [HOME, HERS, { ...HOME, id: 'p3', name: 'Invited', invite_id: 'i1' }];
    library = {
      first: { data: [asset('a1', 'p1', 'b1')], next_cursor: 'n2' },
      n2: { data: [asset('a2', 'p2', 'b1')], next_cursor: null },
    };
  });

  it('the chip names the project, and is part of what the tile says', async () => {
    await show();
    const tile = document.querySelector('a[href="/boards/b1"]')!;
    expect(tile.textContent).toContain('In project: My home and 1 more');
    expect(document.querySelector('a[href="/boards/b2"]')!.textContent).not.toContain('In project');
  });

  it('adds the loose boards to a project the member can edit', async () => {
    onPost = () => ok({ project_id: 'p1', linked: 1, skipped: 0 });
    await show();
    expect(text()).toContain(C.addToLine(1));
    await press(C.addTo);
    expect(dialog()?.textContent).toContain(C.existingTitle);
    expect(boxes().map((b) => b.checked)).toEqual([false, true]);
    // Only a project they can change: not one they may look at, nor an open invitation.
    expect(dialog()!.querySelectorAll('li')).toHaveLength(1);
    library.first = {
      data: [asset('a1', 'p1', 'b1'), asset('a3', 'p1', 'b2')],
      next_cursor: null,
    };
    await press(C.addInto('My home'));
    expect(posts()[0]!.body).toEqual({ board_ids: ['b2'], project_id: 'p1' });
    expect(dialog()).toBeNull();
    expect(document.activeElement?.textContent).toBe(C.added(1, 'My home'));
    expect(document.querySelector('a[href="/boards/b2"]')!.textContent).toContain(
      'In project: My home',
    );
    expect(text()).not.toContain(C.addToLine(1));
  });

  it("a board's menu adds it, and unlinks it only from a project they can change", async () => {
    await show();
    await press(C.options('Kitchen'));
    const items = [...document.querySelectorAll('[role="menuitem"]')].map((i) => i.textContent);
    expect(items).toEqual([C.addTo, C.unlink('My home')]);
    library.first = { data: [], next_cursor: null };
    await press(C.unlink('My home'));
    expect(memberFetch).toHaveBeenCalledWith('/home-projects/p1/assets/a1', null, {
      method: 'DELETE',
    });
    expect(text()).toContain(C.unlinked('My home'));
    expect(document.querySelector('a[href="/boards/b1"]')!.textContent).not.toContain('In project');
  });

  it('an unlink that failed says so and keeps the chip', async () => {
    onDelete = () => fail(500);
    await show();
    await press(C.options('Kitchen'));
    await press(C.unlink('My home'));
    expect(text()).toContain(C.failed);
    expect(text()).toContain('In project: My home and 1 more');
  });

  it('the sheet can make a new project instead', async () => {
    await show();
    await press(C.addTo);
    await press(C.toNew);
    expect(dialog()?.textContent).toContain(C.newTitle);
    await press(C.toExisting);
    expect(dialog()?.textContent).toContain(C.existingTitle);
  });
});
