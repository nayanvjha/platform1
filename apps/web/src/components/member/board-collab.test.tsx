// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** PT-05 FR-9: the web board page for an owner, an editor and a viewer, member API mocked. */
type Reply = { ok: true; data: unknown; status: number } | { ok: false; status: number };
const memberFetch =
  vi.fn<
    (path: string, schema: unknown, init?: { method?: string; body?: unknown }) => Promise<Reply>
  >();
vi.mock('@/lib/member-api', () => ({
  memberFetch: (path: string, schema: unknown, init?: { method?: string; body?: unknown }) =>
    memberFetch(path, schema, init),
}));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock('@/components/images/SiteImage', () => ({ SiteImage: () => null }));

const { BoardPage } = await import('./BoardPage');
const { BoardsHome } = await import('./BoardsHome');
const { forgetProjectContext } = await import('@/lib/project-context');

const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const BOARD = ID(1);
const T = '2026-12-19T10:00:00.000Z';
const ok = (data: unknown): Reply => ({ ok: true, data, status: 200 });
const note = (n: number, text: string) => ({
  id: ID(100 + n),
  board_id: BOARD,
  kind: 'note',
  state: 'ok',
  sort_order: n,
  idea: null,
  note_text: text,
  swatch: null,
  snapshot: {},
  created_at: T,
  is_sample: false,
});
const board = {
  id: BOARD,
  name: 'Our flat',
  items: [note(1, 'Warm lamp'), note(2, 'Brass taps')],
  palette: [],
};
const person = (id: number, name: string, role: string, extra = {}) => ({
  user_id: ID(id),
  name,
  role,
  status: 'active',
  is_professional: false,
  ...extra,
});
const members = (viewer: string) => ({
  board_id: BOARD,
  viewer_role: viewer,
  members: [person(2, 'Asha Iyer', 'owner'), person(3, 'Ravi Iyer', 'editor')],
});
const serve = (viewer: string) =>
  memberFetch.mockImplementation((path) => {
    if (path.endsWith('/as-member')) return Promise.resolve(ok(board));
    if (path.endsWith('/members')) return Promise.resolve(ok(members(viewer)));
    if (path.endsWith('/added-by'))
      return Promise.resolve(
        ok({
          board_id: BOARD,
          items: [{ item_id: ID(101), name: 'Ravi Iyer', mine: viewer === 'editor' }],
        }),
      );
    if (path.endsWith('/privacy'))
      return Promise.resolve(ok({ board_id: BOARD, privacy: 'private', link_expires_at: null }));
    return Promise.resolve(ok({}));
  });

let root: Root;
let host: HTMLDivElement;
beforeEach(() => {
  forgetProjectContext();
  memberFetch.mockReset();
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});
const render = async (el: React.ReactElement) => {
  act(() => {
    root.render(el);
  });
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
};
const text = () => host.textContent ?? '';

describe('BoardPage (PT-05 web)', () => {
  it('an editor sees Added by, the add form, and removes only their own item', async () => {
    serve('editor');
    await render(<BoardPage boardId={BOARD} />);
    expect(text()).toContain("Asha Iyer's board. You can add ideas, notes and comments.");
    expect(text()).toContain('Added by Ravi Iyer');
    expect(host.querySelector('textarea')).not.toBeNull();
    const removes = [...host.querySelectorAll('button')].filter((b) =>
      (b.textContent ?? '').startsWith('Remove'),
    );
    expect(removes).toHaveLength(1);
    expect(removes[0]!.textContent).toBe('Remove your item');
    await act(async () => {
      removes[0]!.click();
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(memberFetch).toHaveBeenCalledWith(
      `/boards/${BOARD}/member-items/${ID(101)}`,
      null,
      expect.objectContaining({ method: 'DELETE' }),
    );
  });

  it('a viewer reads only: no form and no remove', async () => {
    serve('viewer');
    await render(<BoardPage boardId={BOARD} />);
    expect(text()).toContain('You can view this board.');
    expect(host.querySelector('textarea')).toBeNull();
    expect(
      [...host.querySelectorAll('button')].some((b) => /^Remove/.test(b.textContent ?? '')),
    ).toBe(false);
    expect(text()).toContain('Leave this board');
  });

  it('a removed member reads a neutral line with no board name', async () => {
    memberFetch.mockResolvedValue({ ok: false, status: 404 });
    await render(<BoardPage boardId={BOARD} />);
    expect(text()).toContain('This board is no longer shared with you');
    expect(text()).not.toContain('Our flat');
  });

  it('the owner invites by phone number and sets who can see the board', async () => {
    serve('owner');
    await render(<BoardPage boardId={BOARD} />);
    const people = [...host.querySelectorAll('button')].find((b) => b.textContent === 'People')!;
    await act(async () => {
      people.click();
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(text()).toContain('Ravi Iyer, Can edit');
    expect(text()).toContain('Who can see this board');
    expect(text()).toContain('Only you.');
    // Family can be asked to view, comment or edit.
    const roles = [...host.querySelectorAll('select')].map((s) =>
      [...s.options].map((o) => o.textContent),
    );
    expect(roles).toEqual([
      ['Can view', 'Can comment', 'Can edit'],
      ['Can view', 'Can comment', 'Can edit'],
    ]);
    expect(text()).not.toMatch(/Anyone with the link\b(?!.*app)/);
  });
});

describe('the project of a board (INT-01 FR-5)', () => {
  const HOME = ID(70);
  const withProjects = (viewer: string, linked: boolean) => {
    serve(viewer);
    const base = memberFetch.getMockImplementation()!;
    memberFetch.mockImplementation((path, ...rest) => {
      if (path === '/me/projects')
        return Promise.resolve(
          ok({ data: [{ id: HOME, name: 'My home', role: 'owner', invite_id: null }] }),
        );
      if (path.startsWith('/me/project-assets') || path.includes('/assets?'))
        return Promise.resolve(
          ok({
            data: linked ? [{ id: ID(71), project_id: HOME, ref_id: BOARD }] : [],
            next_cursor: null,
          }),
        );
      if (path.includes('/context'))
        return Promise.resolve(
          ok({ context_version: 1, project: { id: HOME, name: 'My home', kind: 'project' } }),
        );
      if (path === '/home-projects/from-boards')
        return Promise.resolve(ok({ project_id: HOME, linked: 1, skipped: 0 }));
      return base(path, ...rest);
    });
  };
  const chip = () => host.querySelector('[data-testid="project-context-chip"]');
  const choose = () => host.querySelector<HTMLElement>('[data-testid="project-context-choose"]');

  it('names the project the board is in', async () => {
    withProjects('owner', true);
    await render(<BoardPage boardId={BOARD} projectOn />);
    await render(<BoardPage boardId={BOARD} projectOn />);
    expect(chip()?.textContent).toBe('Open My home');
    expect(choose()).toBeNull();
  });

  it('lets the owner choose one, and links the board there without leaving', async () => {
    withProjects('owner', false);
    await render(<BoardPage boardId={BOARD} projectOn />);
    await render(<BoardPage boardId={BOARD} projectOn />);
    act(() => choose()!.click());
    await render(<BoardPage boardId={BOARD} projectOn />);
    const mine = [...host.querySelectorAll('button')].find((b) => b.textContent === 'My home')!;
    act(() => mine.click());
    await render(<BoardPage boardId={BOARD} projectOn />);
    const call = memberFetch.mock.calls.find(([p]) => p === '/home-projects/from-boards')!;
    expect((call[2] as { body: unknown }).body).toEqual({ board_ids: [BOARD], project_id: HOME });
    expect(text()).toContain('Added 1 board to My home.');
    expect(chip()?.textContent).toBe('Open My home');
  });

  it('offers nothing to someone else, and reads nothing while off', async () => {
    withProjects('editor', false);
    await render(<BoardPage boardId={BOARD} projectOn />);
    await render(<BoardPage boardId={BOARD} projectOn />);
    expect(choose()).toBeNull();
    memberFetch.mockClear();
    await render(<BoardPage key="off" boardId={BOARD} />);
    expect(memberFetch.mock.calls.some(([p]) => p === '/me/projects')).toBe(false);
  });
});

describe('BoardPage sections and adding (PT-04 FR-4, PT-05 FR-9)', () => {
  const KITCHEN = ID(71);
  const LIGHTS = ID(72);
  const section = (id: string, name: string, item_ids: string[]) => ({
    id,
    name,
    room_type: null,
    item_ids,
  });
  const listed = (kitchen: string[], lights: string[], unsorted: string[]) => ({
    board_id: BOARD,
    sections: [section(KITCHEN, 'Kitchen', kitchen), section(LIGHTS, 'Lights', lights)],
    unsorted_item_ids: unsorted,
    rooms_to_add: 0,
    collage: [],
  });
  type Answer = Reply | { ok: false; status: number };
  const withSections = (viewer: string, sections: Answer, ...moves: Answer[]) => {
    serve(viewer);
    const base = memberFetch.getMockImplementation()!;
    memberFetch.mockImplementation((path, schema, init) => {
      if (path.endsWith('/items/move')) return Promise.resolve(moves.shift()!);
      if (path.endsWith('/sections')) return Promise.resolve(sections);
      return base(path, schema, init);
    });
  };
  const named = (label: string) =>
    [...document.querySelectorAll<HTMLElement>('button')].find(
      (b) => (b.getAttribute('aria-label') ?? b.textContent) === label,
    );
  const press = async (label: string) => {
    await act(async () => {
      named(label)!.click();
      await new Promise((r) => setTimeout(r, 0));
    });
  };
  const heads = () => [...host.querySelectorAll('h2')].map((h) => h.textContent);
  const moves = () =>
    memberFetch.mock.calls.filter(([p]) => p.endsWith('/items/move')).map(([, , i]) => i!.body);

  it('groups the items under their sections, Unsorted last, empty ones left out', async () => {
    withSections('viewer', ok(listed([ID(102)], [], [ID(101)])));
    await render(<BoardPage boardId={BOARD} sectionsOn />);
    expect(heads()).toEqual(['Kitchen 1 item', 'Unsorted 1 item']);
    const first = host.querySelector('section section')!;
    expect(first.textContent).toContain('Brass taps');
    // Someone who may only look has nothing to move with.
    expect(host.querySelector('[data-move]')).toBeNull();
  });

  it.each([
    ['cannot be read', { ok: false, status: 404 } as const],
    ['do not exist', ok({ ...listed([], [], [ID(101), ID(102)]), sections: [] })],
  ])('is one plain grid when sections %s', async (_why, answer) => {
    withSections('editor', answer);
    await render(<BoardPage boardId={BOARD} sectionsOn />);
    expect(heads()).toEqual([]);
    expect(text()).toContain('Warm lamp');
    expect(text()).toContain('Brass taps');
    expect(host.querySelector('[data-move]')).toBeNull();
  });

  it('asks for no section while they are switched off', async () => {
    withSections('owner', ok(listed([ID(101)], [], [])));
    await render(<BoardPage boardId={BOARD} />);
    expect(memberFetch.mock.calls.some(([p]) => p.endsWith('/sections'))).toBe(false);
    expect(heads()).toEqual([]);
  });

  it('the owner moves an item, and Undo puts it back where it stood', async () => {
    withSections(
      'owner',
      ok(listed([ID(101), ID(102)], [], [])),
      ok(listed([ID(102)], [ID(101)], [])),
      ok(listed([ID(101), ID(102)], [], [])),
    );
    await render(<BoardPage boardId={BOARD} sectionsOn />);
    await press('Move Warm lamp to a section');
    const places = [...document.querySelectorAll('[role="dialog"] li button')];
    expect(places.map((b) => b.textContent)).toEqual([
      'KitchenIt is here now',
      'Lights',
      'Unsorted',
    ]);
    expect(places[0]!.hasAttribute('disabled')).toBe(true);
    await press('Lights');
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(heads()).toEqual(['Kitchen 1 item', 'Lights 1 item']);
    expect(text()).toContain('Moved to Lights');
    expect(document.activeElement).toBe(named('Move Warm lamp to a section'));
    await press('Undo');
    expect(heads()).toEqual(['Kitchen 2 items']);
    expect(moves()).toEqual([
      { item_ids: [ID(101)], section_id: LIGHTS },
      { item_ids: [ID(101)], section_id: KITCHEN, before_item_id: ID(102) },
    ]);
  });

  it('an editor moves only what they added', async () => {
    withSections('editor', ok(listed([ID(101)], [], [ID(102)])));
    await render(<BoardPage boardId={BOARD} sectionsOn />);
    expect(named('Move Warm lamp to a section')).toBeDefined();
    expect(named('Move Brass taps to a section')).toBeUndefined();
  });

  it('a move that failed is said in the sheet; a board that changed is read again', async () => {
    withSections(
      'owner',
      ok(listed([ID(101)], [], [ID(102)])),
      { ok: false, status: 0 },
      { ok: false, status: 404 },
    );
    await render(<BoardPage boardId={BOARD} sectionsOn />);
    await press('Move Warm lamp to a section');
    await press('Lights');
    expect(document.querySelector('[role="dialog"] [role="alert"]')!.textContent).toContain(
      "Couldn't move it",
    );
    const reads = () => memberFetch.mock.calls.filter(([p]) => p.endsWith('/as-member')).length;
    expect(reads()).toBe(1);
    await press('Lights');
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(text()).toContain('This board has changed. Here it is now.');
    expect(reads()).toBe(2);
  });

  it('an editor adds a colour, and is shown the way to add an idea', async () => {
    serve('editor');
    await render(<BoardPage boardId={BOARD} ideasOn />);
    expect(host.querySelector('a[href="/ideas"]')).not.toBeNull();
    const type = (el: HTMLInputElement, value: string) =>
      act(() => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, value);
        el.dispatchEvent(new Event('input', { bubbles: true }));
      });
    type(host.querySelector('input[type="color"]')!, '#6f7358');
    type(host.querySelector('input[type="text"]')!, 'Olive');
    await press('Add colour');
    expect(memberFetch).toHaveBeenCalledWith(
      `/boards/${BOARD}/member-items`,
      null,
      expect.objectContaining({
        method: 'POST',
        body: { kind: 'colour_swatch', swatch: { hex: '#6f7358', name: 'Olive' } },
      }),
    );
    expect(text()).toContain('Colour added to the board.');
  });
});

describe('BoardPage comments (PT-05, "Can comment")', () => {
  const comment = (n: number, over: object = {}) => ({
    id: ID(400 + n),
    item_id: null,
    on_item: false,
    author_name: 'Asha Iyer',
    mine: false,
    can_delete: false,
    body: `Words ${n}`,
    created_at: T,
    ...over,
  });
  const press = async (label: string) => {
    const b = [...host.querySelectorAll('button')].find(
      (x) => (x.getAttribute('aria-label') ?? x.textContent) === label,
    )!;
    await act(async () => {
      b.click();
      await new Promise((r) => setTimeout(r, 0));
    });
  };
  const withComments = (viewer: string, data: object[]) => {
    serve(viewer);
    const base = memberFetch.getMockImplementation()!;
    memberFetch.mockImplementation((path, schema, init) => {
      if (!path.includes('/comments')) return base(path, schema, init);
      if (init?.method === 'POST')
        return Promise.resolve(
          ok(
            comment(9, {
              mine: true,
              can_delete: true,
              body: 'New words',
              on_item: true,
              item_id: ID(101),
            }),
          ),
        );
      if (init?.method === 'DELETE') return Promise.resolve({ ok: true, status: 204, data: null });
      return Promise.resolve(
        ok({ board_id: BOARD, can_comment: viewer !== 'viewer', data, next_before: null }),
      );
    });
  };

  it("someone else's comment has Report or block; one's own has not", async () => {
    withComments('viewer', [comment(1), comment(2, { mine: true })]);
    await render(<BoardPage boardId={BOARD} />);
    await press('Comments');
    expect(text().match(/Report this comment/g)).toHaveLength(1);
  });

  it('a viewer reads them with no box and no way to comment on an item', async () => {
    withComments('viewer', [comment(1)]);
    await render(<BoardPage boardId={BOARD} />);
    expect(host.querySelector('[aria-label^="Comment on"]')).toBeNull();
    await press('Comments');
    expect(text()).toContain('Words 1');
    expect(host.querySelector('textarea')).toBeNull();
    expect(text()).not.toContain('Delete');
  });

  it('a commenter comments on one item, then deletes it after a second press', async () => {
    withComments('commenter', [comment(1)]);
    await render(<BoardPage boardId={BOARD} />);
    expect(host.querySelector('textarea')).toBeNull();
    await press('Comment on Warm lamp');
    expect(text()).toContain('Your comment on Warm lamp');
    const box = host.querySelector('textarea')!;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(
        box,
        ' New words ',
      );
      box.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await press('Add comment');
    expect(memberFetch).toHaveBeenCalledWith(`/boards/${BOARD}/comments`, expect.anything(), {
      method: 'POST',
      body: { body: 'New words', item_id: ID(101) },
    });
    expect(host.querySelector('[aria-label="Comments"] li')!.textContent).toContain('New words');
    await press('Delete your comment');
    expect(text()).toContain('New words');
    await press('Delete');
    expect(text()).not.toContain('New words');
    expect(text()).toContain('Comment deleted.');
  });

  it('a board taken away meanwhile reads the neutral line', async () => {
    serve('commenter');
    const base = memberFetch.getMockImplementation()!;
    memberFetch.mockImplementation((path, schema, init) =>
      path.endsWith('/comments')
        ? Promise.resolve({ ok: false, status: 404 })
        : base(path, schema, init),
    );
    await render(<BoardPage boardId={BOARD} />);
    await press('Comments');
    expect(text()).toContain('This board is no longer shared with you');
  });
});

describe('BoardsHome (PT-05 web)', () => {
  const card = (id: string, name: string, cover: object | null) => ({
    id,
    name,
    cover,
    thumbs: [],
    item_count: 6,
  });

  it('shows boards as photo tiles, and an empty Shared with you goes below them', async () => {
    memberFetch.mockImplementation((path) =>
      Promise.resolve(
        ok({
          data: path.startsWith('/boards?')
            ? [card('b1', 'Warm kitchens', { url: '/k.jpg' }), card('b2', 'Study', null)]
            : [],
        }),
      ),
    );
    await render(<BoardsHome embedded />);
    const tiles = [...host.querySelectorAll('[data-testid="board-tiles"] a')];
    expect(tiles.map((a) => a.getAttribute('href'))).toEqual(['/boards/b1', '/boards/b2']);
    expect(tiles[0]!.querySelector('img')!.getAttribute('src')).toBe('/k.jpg');
    expect(tiles[1]!.querySelector('img')).toBeNull();
    expect(tiles[0]!.textContent).toContain('6 items');
    const heads = [...host.querySelectorAll('h2')].map((h) => h.textContent);
    expect(heads).toEqual(['Your boards', 'Shared with you']);
  });

  it('lists an invitation with Accept and the shared boards', async () => {
    memberFetch.mockImplementation((path) => {
      if (path.startsWith('/boards?')) return Promise.resolve(ok({ data: [], next_cursor: null }));
      if (path === '/boards/invitations')
        return Promise.resolve(
          ok({
            data: [
              {
                board_id: BOARD,
                board_name: 'Our flat',
                owner_name: 'Asha Iyer',
                role: 'editor',
                invited_at: T,
              },
            ],
          }),
        );
      return Promise.resolve(ok({ data: [] }));
    });
    await render(<BoardsHome />);
    expect(text()).toContain('Our flat');
    expect(text()).toContain('From Asha Iyer. You can edit.');
    const accept = [...host.querySelectorAll('button')].find((b) => b.textContent === 'Accept')!;
    await act(async () => {
      accept.click();
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(memberFetch).toHaveBeenCalledWith(
      `/boards/invitations/${BOARD}/accept`,
      expect.anything(),
      expect.objectContaining({ method: 'POST' }),
    );
    const base = memberFetch.getMockImplementation()!;
    memberFetch.mockImplementation((path, ...rest) =>
      path === '/me' ? Promise.resolve(ok({ id: ID(3) })) : base(path, ...rest),
    );
    const decline = [...host.querySelectorAll('button')].find((b) => b.textContent === 'Decline')!;
    await act(async () => {
      decline.click();
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(memberFetch).toHaveBeenCalledWith(
      `/boards/${BOARD}/members/${ID(3)}`,
      null,
      expect.objectContaining({ method: 'DELETE' }),
    );
  });
});
