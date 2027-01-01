// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** PT-05 FR-7 and FR-8 on the web board page: managing sections, and Recent naming them. */
type Init = { method?: string; body?: unknown; headers?: Record<string, string> };
type Reply =
  | { ok: true; data: unknown; status: number }
  | { ok: false; status: number; code: string; details: Record<string, unknown> };
const memberFetch = vi.fn<(path: string, schema: unknown, init?: Init) => Promise<Reply>>();
vi.mock('@/lib/member-api', () => ({
  memberFetch: (path: string, schema: unknown, init?: Init) => memberFetch(path, schema, init),
}));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock('@/components/images/SiteImage', () => ({ SiteImage: () => null }));

const { BoardPage } = await import('./BoardPage');

const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const BOARD = ID(1);
const KITCHEN = ID(71);
const BATH = ID(72);
const LIGHTS = ID(73);
const T = '2026-12-19T10:00:00.000Z';
const ok = (data: unknown): Reply => ({ ok: true, data, status: 200 });
const no = (status: number, code = 'X', details: Record<string, unknown> = {}): Reply => ({
  ok: false,
  status,
  code,
  details,
});
const NOTE = {
  id: ID(101),
  board_id: BOARD,
  kind: 'note',
  state: 'ok',
  sort_order: 1,
  idea: null,
  note_text: 'Warm lamp',
  swatch: null,
  snapshot: {},
  created_at: T,
  is_sample: false,
};
type Row = [id: string, name: string, items?: string[]];
const listed = (...rows: Row[]) => ({
  board_id: BOARD,
  sections: rows.map(([id, name, item_ids = []]) => ({ id, name, room_type: null, item_ids })),
  unsorted_item_ids: rows.some(([, , i]) => i?.length) ? [] : [NOTE.id],
  rooms_to_add: 0,
  collage: [],
});
const K: Row = [KITCHEN, 'Kitchen', [NOTE.id]];
const B: Row = [BATH, 'Bath'];

/** The board for one role; each change to its sections takes the next answer. */
const serve = (viewer: string, first: Reply, ...changes: Reply[]) =>
  memberFetch.mockImplementation((path, _schema, init) => {
    if (path.includes('/sections'))
      return Promise.resolve(init?.method ? (changes.shift() ?? no(500)) : first);
    if (path.endsWith('/as-member'))
      return Promise.resolve(ok({ id: BOARD, name: 'Our flat', items: [NOTE], palette: [] }));
    if (path.endsWith('/members'))
      return Promise.resolve(ok({ board_id: BOARD, viewer_role: viewer, members: [] }));
    if (path.endsWith('/added-by')) return Promise.resolve(ok({ board_id: BOARD, items: [] }));
    if (path.endsWith('/activity'))
      return Promise.resolve(
        ok({
          board_id: BOARD,
          data: [
            {
              id: ID(300),
              kind: 'items_added',
              actor_name: 'Asha',
              subject_name: null,
              role: null,
              count: 3,
              created_at: T,
              section_name: 'Kitchen',
              ideas: true,
            },
          ],
        }),
      );
    return Promise.resolve(no(404));
  });

let root: Root;
let host: HTMLDivElement;
const online = (value: boolean) =>
  Object.defineProperty(window.navigator, 'onLine', { value, configurable: true });
beforeEach(() => {
  memberFetch.mockReset();
  online(true);
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  online(true);
});
const settle = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
const show = async (sectionsOn = true) => {
  act(() => root.render(<BoardPage boardId={BOARD} sectionsOn={sectionsOn} />));
  await settle();
};
const named = (label: string) =>
  [...document.querySelectorAll<HTMLElement>('button')].find(
    (b) => (b.getAttribute('aria-label') ?? b.textContent) === label,
  );
const press = async (label: string) => {
  const b = named(label);
  if (!b) throw new Error(`no button "${label}"`);
  act(() => {
    b.focus();
    b.click();
  });
  await settle();
};
const field = (label: string) => {
  const l = [...document.querySelectorAll('label')].find((x) => x.textContent === label);
  return l ? (document.getElementById(l.htmlFor) as HTMLInputElement) : null;
};
const type = (label: string, value: string) =>
  act(() => {
    const el = field(label)!;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
const dialog = () => document.querySelector('[role="dialog"]');
const alert = () => dialog()?.querySelector('[role="alert"]')?.textContent;
const status = () => dialog()?.querySelector('[role="status"]')?.textContent;
const rows = () =>
  [...dialog()!.querySelectorAll('[data-section]')].map((b) => b.getAttribute('aria-label'));
const writes = () =>
  memberFetch.mock.calls
    .filter(([, , i]) => i?.method)
    .map(([p, , i]) => [i!.method, p.replace(`/boards/${BOARD}/sections`, ''), i!.body]);

describe('managing the sections of a board (PT-05 FR-7)', () => {
  it('the owner adds the first section of a board that has none', async () => {
    serve('owner', ok(listed()), ok(listed([LIGHTS, 'Lights'])));
    await show();
    await press('Manage sections');
    expect(dialog()!.textContent).toContain('This board has no sections yet.');
    type('New section name', ' Lights ');
    await press('Add a section');
    expect(writes()).toEqual([['POST', '', { name: 'Lights' }]]);
    expect(rows()).toEqual(['Rename or remove Lights, 0 items']);
    expect(field('New section name')!.value).toBe('');
    expect(status()).toBe('Lights added.');
  });

  it('orders with Move up and Move down, and the page follows', async () => {
    serve('owner', ok(listed(K, B)), ok(listed(B, K)), ok(listed(K, B)));
    await show();
    await press('Manage sections');
    expect(named('Move Kitchen up')!.getAttribute('aria-disabled')).toBe('true');
    expect(named('Move Bath down')!.getAttribute('aria-disabled')).toBe('true');
    await press('Move Kitchen up');
    expect(writes()).toEqual([]);
    await press('Move Bath up');
    expect(rows()).toEqual(['Rename or remove Bath, 0 items', 'Rename or remove Kitchen, 1 item']);
    expect(status()).toBe('Bath is now 1 of 2.');
    // Still on the button that was pressed, though it can go no higher.
    expect(document.activeElement).toBe(named('Move Bath up'));
    await press('Move Bath down');
    expect(writes()).toEqual([
      ['PATCH', `/${BATH}`, { position: 0 }],
      ['PATCH', `/${BATH}`, { position: 1 }],
    ]);
  });

  it('an editor renames a section; the focus follows each step and the page shows the name', async () => {
    serve('editor', ok(listed(K, B)), ok(listed([KITCHEN, 'Wet kitchen', [NOTE.id]], B)));
    await show();
    await press('Manage sections');
    await press('Rename or remove Kitchen, 1 item');
    expect(document.activeElement).toBe(field('Section name'));
    expect(field('Section name')!.value).toBe('Kitchen');
    expect(named('Save name')!.getAttribute('aria-disabled')).toBe('true');
    type('Section name', 'Wet kitchen');
    await press('Save name');
    expect(writes()).toEqual([['PATCH', `/${KITCHEN}`, { name: 'Wet kitchen' }]]);
    expect(document.activeElement).toBe(named('Rename or remove Wet kitchen, 1 item'));
    await press('Close');
    expect(host.querySelector('section h2')!.textContent).toBe('Wet kitchen 1 item');
    expect(document.activeElement).toBe(named('Manage sections'));
  });

  it('asks before it removes one, and says what happens to what is in it', async () => {
    serve('owner', ok(listed(K, B)), ok(listed(B)));
    await show();
    await press('Manage sections');
    await press('Rename or remove Kitchen, 1 item');
    await press('Remove section');
    expect(document.activeElement!.textContent).toBe('Remove Kitchen?');
    expect(dialog()!.textContent).toContain('Its item stays on the board, unsorted.');
    expect(writes()).toEqual([]);
    await press('Yes, remove it');
    expect(writes()).toEqual([['DELETE', `/${KITCHEN}`, undefined]]);
    expect(rows()).toEqual(['Rename or remove Bath, 0 items']);
    expect(dialog()!.contains(document.activeElement)).toBe(true);
  });

  it.each([
    [no(400, 'VALIDATION_FAILED', { rule: 'name_taken' }), 'already has a section with that name'],
    [no(400, 'VALIDATION_FAILED', { rule: 'too_many' }), 'A board can have up to 12 sections.'],
    [no(422, 'BLOCKED_TEXT'), 'Remove phone numbers and links from the name.'],
    [no(0, 'NETWORK'), 'Check your connection and try again.'],
    [no(500), "Couldn't save that change. Try again."],
  ])('says why a change was refused and keeps the words (%#)', async (answer, words) => {
    serve('owner', ok(listed(K)), answer);
    await show();
    await press('Manage sections');
    type('New section name', 'Bath');
    await press('Add a section');
    expect(alert()).toContain(words);
    expect(field('New section name')!.value).toBe('Bath');
  });

  it('a board that changed meanwhile is read again', async () => {
    serve('editor', ok(listed(K, B)), no(404, 'NOT_FOUND'));
    await show();
    await press('Manage sections');
    await press('Move Bath up');
    expect(dialog()).toBeNull();
    expect(host.textContent).toContain('This board has changed. Here it is now.');
    expect(memberFetch.mock.calls.filter(([p]) => p.endsWith('/as-member'))).toHaveLength(2);
  });

  it('at 12 sections there is no way to add one; an older board keeps its 14', async () => {
    const many = Array.from({ length: 14 }, (_, i): Row => [ID(200 + i), `Part ${i + 1}`]);
    serve('owner', ok(listed(...many)));
    await show();
    await press('Manage sections');
    expect(field('New section name')).toBeNull();
    expect(dialog()!.textContent).toContain('A board can have up to 12 sections.');
    expect(rows()).toHaveLength(14);
  });

  it('offline: nothing can be changed, and it says so', async () => {
    serve('owner', ok(listed(K, B)));
    await show();
    online(false);
    await press('Manage sections');
    expect(dialog()!.textContent).toContain("You're offline");
    await press('Move Bath up');
    type('New section name', 'Lights');
    await press('Add a section');
    expect(writes()).toEqual([]);
  });

  it.each([
    ['a viewer', 'viewer', true],
    ['a commenter', 'commenter', true],
    ['the owner while sections are off', 'owner', false],
  ])('is not offered to %s', async (_who, viewer, on) => {
    serve(viewer, ok(listed(K)));
    await show(on);
    expect(host.textContent).toContain('Warm lamp');
    expect(named('Manage sections')).toBeUndefined();
  });
});

it('Recent asks for the section and names it (PT-05 FR-8)', async () => {
  serve('viewer', ok(listed(K)));
  await show();
  await press('Recent');
  expect(host.textContent).toContain('Asha added 3 ideas to Kitchen');
  const call = memberFetch.mock.calls.find(([p]) => p.endsWith('/activity'))!;
  // Without this the server leaves both out.
  expect(call[2]?.headers).toEqual({ 'x-tatva-client-features': 'board_activity' });
});
