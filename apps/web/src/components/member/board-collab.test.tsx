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
    expect(text()).toContain("Asha Iyer's board. You can add notes.");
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
    // Boards have no comments, so no role offers them.
    expect(text()).not.toMatch(/comment/i);
    expect(text()).not.toMatch(/Anyone with the link\b(?!.*app)/);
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
