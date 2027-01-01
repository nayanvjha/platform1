// @vitest-environment jsdom
import { UUID_PATTERN } from '@tatva/contracts';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** PT-04 FR-8: the web save sheet, member API mocked. Fails without the web save. */
type Init = { method?: string; body?: unknown; headers?: Record<string, string> };
type Reply =
  | { ok: true; data: unknown; status: number }
  | { ok: false; status: number; code: string; details: Record<string, unknown> };
const memberFetch = vi.fn<(path: string, schema: unknown, init?: Init) => Promise<Reply>>();
vi.mock('@/lib/member-api', () => ({
  memberFetch: (path: string, schema: unknown, init?: Init) => memberFetch(path, schema, init),
}));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const { SaveIdea, SAVE_IDEA_COPY: C } = await import('./SaveIdea');

const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const IDEA = ID(9);
const BOARD = ID(1);
const ITEM = ID(50);
const ok = (data: unknown, status = 200): Reply => ({ ok: true, data, status });
const fail = (status: number, code = 'X'): Reply => ({ ok: false, status, code, details: {} });
const card = { id: BOARD, name: 'My Pune flat' };

let root: Root;
let host: HTMLDivElement;
const flush = async () => {
  await act(async () => {
    for (let i = 0; i < 20; i += 1) await Promise.resolve();
  });
};
const click = async (el: Element | null) => {
  if (!el) throw new Error('missing element');
  act(() => {
    (el as HTMLElement).click();
  });
  await flush();
};
const byText = (t: string) =>
  [...document.querySelectorAll('button, label, p, a')].find((e) => e.textContent?.includes(t)) ??
  null;
const fail2 = (status: number, code: string, details: Record<string, unknown>): Reply => ({
  ok: false,
  status,
  code,
  details,
});
const press = async (label: string) =>
  click([...document.querySelectorAll('button')].find((b) => b.textContent === label) ?? null);
const send = async () => {
  act(() => {
    document.querySelector('form')!.requestSubmit();
  });
  await flush();
};
const pick = async (select: HTMLSelectElement, value: string) => {
  act(() => {
    select.value = value;
    select.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await flush();
};
const writes = () =>
  memberFetch.mock.calls
    .filter(([, , i]) => i?.method)
    .map(([p, , i]) => [i!.method, p, i!.body] as const);
const mount = (sections = true, extra: { sharedBoards?: boolean; concept?: boolean } = {}) => {
  act(() => {
    root.render(
      <SaveIdea
        ideaId={IDEA}
        title="Warm living room"
        roomType="living"
        sections={sections}
        boardsPage
        {...extra}
      />,
    );
  });
};

function routes(extra: (path: string, init?: Init) => Reply | undefined = () => undefined) {
  memberFetch.mockImplementation((path, _s, init) => {
    const custom = extra(path, init);
    if (custom) return Promise.resolve(custom);
    if (path === '/boards?limit=50')
      return Promise.resolve(ok({ data: [card], next_cursor: null }));
    if (path.startsWith('/boards/suggestion'))
      return Promise.resolve(ok({ board_id: BOARD, reason: 'same_room' }));
    if (path.includes('/sections/suggest'))
      return Promise.resolve(ok({ section: null, create_name: 'Living room' }));
    if (path === `/boards/${BOARD}/items` && init?.method === 'POST')
      return Promise.resolve(
        ok({ item: { id: ITEM }, suggested: true, already_present: false }, 201),
      );
    if (path === `/boards/${BOARD}/items/${ITEM}`) return Promise.resolve(ok({ id: ITEM }));
    if (path.endsWith('/sections/file-item'))
      return Promise.resolve(ok({ section: { id: ID(70), name: 'Living room' }, created: true }));
    return Promise.resolve(fail(404));
  });
}

beforeEach(() => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  memberFetch.mockReset();
  Object.defineProperty(window.navigator, 'onLine', { value: true, configurable: true });
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  document.body.innerHTML = '';
  window.sessionStorage.clear();
  window.localStorage.clear();
});

describe('SaveIdea (web save sheet)', () => {
  it('saves to the suggested board with likes, note and the room section, then offers Undo', async () => {
    routes();
    mount();
    await click(byText(C.save));
    expect(document.querySelector('[role="dialog"]')).not.toBeNull();
    expect((document.querySelector('select') as HTMLSelectElement).value).toBe(BOARD);
    expect(byText(C.createSection('Living room'))).not.toBeNull();
    await click(byText(C.like.colour));
    expect(byText(C.like.colour)?.getAttribute('aria-pressed')).toBe('true');
    const area = document.querySelector('textarea')!;
    act(() => {
      // eslint-disable-next-line @typescript-eslint/unbound-method -- the native setter, so React sees the change
      const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!;
      set.call(area, 'Love the cane');
      area.dispatchEvent(new Event('input', { bubbles: true }));
    });
    act(() => {
      document.querySelector('form')!.requestSubmit();
    });
    await flush();

    const calls = memberFetch.mock.calls.map(([p, , i]) => [p, i?.method ?? 'GET', i?.body]);
    expect(calls).toContainEqual([
      `/boards/${BOARD}/items`,
      'POST',
      { kind: 'idea', portfolio_image_id: IDEA },
    ]);
    expect(calls).toContainEqual([
      `/boards/${BOARD}/items/${ITEM}`,
      'PATCH',
      { liked_aspects: ['colour'], item_note: 'Love the cane' },
    ]);
    expect(calls).toContainEqual([
      `/boards/${BOARD}/sections/file-item`,
      'POST',
      { item_id: ITEM, room_type: 'living' },
    ]);
    const post = memberFetch.mock.calls.find(([p, , i]) => p.endsWith('/items') && i?.method);
    expect(post?.[2]?.headers?.['Idempotency-Key']).toBeTruthy();
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(document.body.textContent).toContain(C.savedTo('Living room'));
    expect(byText(C.openBoard)?.getAttribute('href')).toBe(`/boards/${BOARD}`);

    await click(byText(C.undo));
    expect(memberFetch.mock.calls.at(-1)?.[0]).toBe(`/boards/${BOARD}/items/${ITEM}`);
    expect(memberFetch.mock.calls.at(-1)?.[2]?.method).toBe('DELETE');
    expect(document.body.textContent).toContain(C.undone);
  });

  // The server answers 409 with the item that is there; an answer that says so with 200 reads the same.
  it.each([
    ok({ item: { id: ITEM }, suggested: true, already_present: true }),
    fail2(409, 'BOARD_ITEM_EXISTS', { item: { id: ITEM } }),
  ])('says "Already saved here" on a second save of the same idea', async (answer) => {
    routes((p, i) => (p === `/boards/${BOARD}/items` && i?.method === 'POST' ? answer : undefined));
    mount();
    await click(byText(C.save));
    act(() => {
      document.querySelector('form')!.requestSubmit();
    });
    await flush();
    expect(document.body.textContent).toContain(C.already('My Pune flat'));
    expect(memberFetch.mock.calls.some(([, , i]) => i?.method === 'PATCH')).toBe(false);
    // One board only: there is nowhere to move it.
    expect(byText(C.moveIt)).toBeNull();
  });

  describe('a repeat save offers to move it (PT-04 FR-6)', () => {
    const OTHER = ID(2);
    const twice = (move: Reply) =>
      routes((p, i) => {
        if (p === '/boards?limit=50')
          return ok({ data: [card, { id: OTHER, name: 'Study' }], next_cursor: null });
        if (p === `/boards/${BOARD}/items` && i?.method === 'POST')
          return fail2(409, 'BOARD_ITEM_EXISTS', { item: { id: ITEM } });
        if (p === `/boards/${BOARD}/items/${ITEM}` && i?.method === 'PATCH') return move;
        if (p === `/boards/${OTHER}/items/${ITEM}` && i?.method === 'PATCH') return ok({});
        return undefined;
      });
    const toMove = async () => {
      mount();
      await press(C.save);
      await send();
      expect(document.activeElement?.textContent).toBe(C.already('My Pune flat'));
      await press(C.moveIt);
      const select = [...document.querySelectorAll('select')].at(-1)!;
      expect([...select.options].map((o) => o.text)).toEqual(['Study']);
      expect(document.activeElement).toBe(select);
      await press(C.move);
    };

    it('moves it to the board chosen, and Undo moves it back', async () => {
      twice(ok({}));
      await toMove();
      expect(document.querySelector('[role="dialog"]')).toBeNull();
      expect(document.body.textContent).toContain(C.movedTo('Study'));
      expect(byText(C.openBoard)?.getAttribute('href')).toBe(`/boards/${OTHER}`);
      await press(C.undo);
      expect(document.body.textContent).toContain(C.movedBack('My Pune flat'));
      expect(writes().slice(1)).toEqual([
        ['PATCH', `/boards/${BOARD}/items/${ITEM}`, { move_to_board_id: OTHER }],
        ['PATCH', `/boards/${OTHER}/items/${ITEM}`, { move_to_board_id: BOARD }],
      ]);
    });

    it('Undo puts it back in its section, before the same neighbour or at the end', async () => {
      const [SECTION, NEXT] = [ID(70), ID(71)];
      twice(ok({}));
      const base = memberFetch.getMockImplementation()!;
      memberFetch.mockImplementation((p, s, i) => {
        if (p === `/boards/${BOARD}/sections`)
          return Promise.resolve(ok({ sections: [{ id: SECTION, item_ids: [ITEM, NEXT] }] }));
        // The neighbour went meanwhile, so the first try is refused.
        if (p === `/boards/${BOARD}/items/move`)
          return Promise.resolve(
            (i!.body as { before_item_id?: string }).before_item_id ? fail(404) : ok({}),
          );
        return base(p, s, i);
      });
      await toMove();
      await press(C.undo);
      expect(document.body.textContent).toContain(C.movedBack('My Pune flat'));
      expect(writes().slice(3)).toEqual([
        [
          'POST',
          `/boards/${BOARD}/items/move`,
          { item_ids: [ITEM], section_id: SECTION, before_item_id: NEXT },
        ],
        ['POST', `/boards/${BOARD}/items/move`, { item_ids: [ITEM], section_id: SECTION }],
      ]);
    });

    it.each([
      [409, 'BOARD_ITEM_EXISTS', C.already('Study')],
      [422, 'BOARD_ITEM_LIMIT_REACHED', C.limit],
      [500, 'X', C.moveFailed],
      [0, 'NETWORK', C.offline],
    ])('a move refused with %i %s says why and stays open', async (status, code, words) => {
      twice(fail2(status, code, {}));
      await toMove();
      expect(document.querySelector('[role="dialog"]')?.textContent).toContain(words);
    });
  });

  it('says a full board is full (PT-04 FR-10)', async () => {
    routes((p, i) =>
      p === `/boards/${BOARD}/items` && i?.method === 'POST'
        ? fail2(422, 'BOARD_ITEM_LIMIT_REACHED', { limit: 200 })
        : undefined,
    );
    mount();
    await press(C.save);
    await send();
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain(C.limit);
  });

  describe('boards shared with me (PT-05 FR-1)', () => {
    const SHARED = ID(3);
    const share = (role = 'editor', answer?: Reply) =>
      routes((p, i) => {
        if (p === '/boards/shared-with-me')
          return ok({
            data: [{ board_id: SHARED, name: 'Our flat', owner_name: 'Asha', role, item_count: 2 }],
          });
        if (p === `/boards/${SHARED}/member-items` && i?.method === 'POST')
          return (
            answer ?? ok({ item: { id: ITEM }, suggested: false, already_present: false }, 201)
          );
        if (p === `/boards/${SHARED}/member-items/${ITEM}`) return ok(undefined, 204);
        return undefined;
      });
    const choose = async () => {
      mount(true, { sharedBoards: true });
      await press(C.save);
      await pick(document.querySelector('select')!, SHARED);
    };

    it('an editor adds there, without the owner-only likes and note, and can undo', async () => {
      share();
      await choose();
      expect(byText(C.sharedBoard('Our flat', 'Asha'))).toBeNull();
      expect(document.querySelector('select')!.selectedOptions[0]!.text).toBe(
        C.sharedBoard('Our flat', 'Asha'),
      );
      expect(document.querySelector('textarea')).toBeNull();
      expect(document.querySelector('fieldset')).toBeNull();
      await send();
      expect(document.body.textContent).toContain(C.savedTo('Living room'));
      await press(C.undo);
      expect(writes()).toEqual([
        ['POST', `/boards/${SHARED}/member-items`, { kind: 'idea', portfolio_image_id: IDEA }],
        ['POST', `/boards/${SHARED}/sections/file-item`, { item_id: ITEM, room_type: 'living' }],
        ['DELETE', `/boards/${SHARED}/member-items/${ITEM}`, undefined],
      ]);
    });

    it('someone who may only look is not offered the board', async () => {
      share('commenter');
      mount(true, { sharedBoards: true });
      await press(C.save);
      expect(document.querySelectorAll('option')).toHaveLength(1);
    });

    it('a role taken away meanwhile is said', async () => {
      share('editor', fail(403));
      await choose();
      await send();
      expect(document.body.textContent).toContain(C.sharedGone);
    });
  });

  describe('after the fifth thing (PT-04 FR-9)', () => {
    const PROJECT = ID(200);
    const fifth = (count: number, linked = true) =>
      routes((p) => {
        if (p === '/boards?limit=50')
          return ok({ data: [{ ...card, item_count: count }], next_cursor: null });
        if (p === '/me/projects')
          return ok({ data: [{ id: PROJECT, name: 'Home', role: 'owner', invite_id: null }] });
        if (p.startsWith('/me/library'))
          return ok({
            data: linked ? [{ id: ID(300), project_id: PROJECT, ref_id: BOARD }] : [],
            next_cursor: null,
          });
        return undefined;
      });
    const saveOnce = async (concept = true) => {
      mount(true, { concept });
      await press(C.save);
      await send();
    };

    it('says it once for a board in a project, and opens that project', async () => {
      fifth(4);
      await saveOnce();
      expect(byText(C.concept)?.getAttribute('href')).toBe(`/projects/${PROJECT}`);
      await saveOnce();
      expect(byText(C.concept)).toBeNull();
    });

    it.each([
      ['the fourth thing', 3, true, true],
      ['a board in no project', 4, false, true],
      ['the journey switched off', 4, true, false],
    ])('says nothing for %s', async (_name, count, linked, concept) => {
      fifth(count, linked);
      await saveOnce(concept);
      expect(document.body.textContent).toContain(C.savedTo('Living room'));
      expect(byText(C.concept)).toBeNull();
    });
  });

  it('refuses offline with the agreed words and sends nothing', async () => {
    routes();
    Object.defineProperty(window.navigator, 'onLine', { value: false, configurable: true });
    mount();
    await click(byText(C.save));
    expect(document.body.textContent).toContain(C.offline);
    expect(memberFetch).not.toHaveBeenCalled();
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });

  describe('the project the page was opened for (PT-04 FR-1)', () => {
    const PROJECT = ID(8);
    const asked = () =>
      memberFetch.mock.calls.map(([p]) => p).filter((p) => p.startsWith('/boards/suggestion'));
    afterEach(() => window.history.replaceState(null, '', '/'));

    it.each([
      [`?project=${PROJECT}`, `/boards/suggestion?room_type=living&project_id=${PROJECT}`],
      // Not an id: the server would refuse the whole question.
      ['?project=mine', '/boards/suggestion?room_type=living'],
      ['', '/boards/suggestion?room_type=living'],
    ])('with "%s" it asks %s', async (search, path) => {
      window.history.replaceState(null, '', `/ideas/${IDEA}${search}`);
      routes();
      mount();
      await press(C.save);
      expect(asked()).toEqual([path]);
      // The section is the board's own question: its route takes the room and nothing else.
      expect(memberFetch.mock.calls.map(([p]) => p)).toContain(
        `/boards/${BOARD}/sections/suggest?room_type=living`,
      );
    });

    it('proposes that board, and keeps the project through the sign-in', async () => {
      const OTHER = ID(2);
      window.history.replaceState(null, '', `/ideas/${IDEA}?project=${PROJECT}`);
      let signedIn = true;
      routes((p) => {
        if (p === '/boards?limit=50')
          return signedIn
            ? ok({ data: [card, { id: OTHER, name: 'Project bath' }], next_cursor: null })
            : fail(401);
        if (p.includes(`project_id=${PROJECT}`)) return ok({ board_id: OTHER, reason: 'project' });
        return undefined;
      });
      mount();
      await press(C.save);
      expect(document.querySelector('select')!.value).toBe(OTHER);
      await press('Close');
      signedIn = false;
      const assign = vi.fn();
      vi.stubGlobal('location', { search: window.location.search, assign });
      try {
        await press(C.save);
      } finally {
        vi.unstubAllGlobals();
      }
      expect(assign).toHaveBeenCalledWith(
        `/sign-in?next=${encodeURIComponent(`/ideas/${IDEA}?project=${PROJECT}`)}`,
      );
    });
  });

  it('sends a signed-out visitor to sign in and back to this idea', async () => {
    routes((p) => (p === '/boards?limit=50' ? fail(401) : undefined));
    const assign = vi.fn();
    Object.defineProperty(window, 'location', {
      value: { ...window.location, assign },
      configurable: true,
    });
    mount();
    await click(byText(C.save));
    expect(assign).toHaveBeenCalledWith(`/sign-in?next=${encodeURIComponent(`/ideas/${IDEA}`)}`);
  });

  it('makes "My first board" in the same tap when the member has none', async () => {
    routes((p, i) => {
      if (p === '/boards?limit=50') return ok({ data: [], next_cursor: null });
      if (p.startsWith('/boards/suggestion')) return ok({ board_id: null, reason: 'none' });
      if (p === '/boards' && i?.method === 'POST')
        return ok({ id: BOARD, name: C.firstBoard }, 201);
      return undefined;
    });
    mount(false);
    await click(byText(C.save));
    expect(document.body.textContent).toContain(C.firstBoardHint);
    act(() => {
      document.querySelector('form')!.requestSubmit();
    });
    await flush();
    const calls = memberFetch.mock.calls.map(([p, , i]) => [p, i?.method ?? 'GET', i?.body]);
    expect(calls).toContainEqual(['/boards', 'POST', { name: C.firstBoard, room_type: 'living' }]);
    expect(document.body.textContent).toContain(C.savedTo(C.firstBoard));
    // The server refuses a key that is not a UUID, so the board would never be made.
    const keys = memberFetch.mock.calls.flatMap(([, , i]) => i?.headers?.['Idempotency-Key'] ?? []);
    expect(keys).toHaveLength(2);
    for (const k of keys) expect(k).toMatch(UUID_PATTERN);
  });

  it("the first board is made with the room's section, in the same tap (PT-04 FR-5)", async () => {
    routes((p, i) => {
      if (p === '/boards?limit=50') return ok({ data: [], next_cursor: null });
      if (p.startsWith('/boards/suggestion')) return ok({ board_id: null, reason: 'none' });
      if (p === '/boards' && i?.method === 'POST')
        return ok({ id: BOARD, name: C.firstBoard }, 201);
      return undefined;
    });
    mount();
    await press(C.save);
    expect(document.body.textContent).toContain(C.createSection('Living room'));
    await send();
    expect(writes()).toContainEqual([
      'POST',
      `/boards/${BOARD}/sections/file-item`,
      { item_id: ITEM, room_type: 'living' },
    ]);
    expect(document.body.textContent).toContain(C.savedTo(C.inFirstBoard('Living room')));
  });

  // PT-04 AC-6: the board's count is held as the server would hold it, over five boards.
  it.each([0, 1, 4, 12, 30])(
    'Undo puts a board with %i items back to that count (5 of 5)',
    async (start) => {
      const board = new Set(Array.from({ length: start }, (_, i) => ID(100 + i)));
      routes((p, i) => {
        if (p === `/boards/${BOARD}/items` && i?.method === 'POST') {
          board.add(ITEM);
          return ok({ item: { id: ITEM }, suggested: true, already_present: false }, 201);
        }
        if (p === `/boards/${BOARD}/items/${ITEM}` && i?.method === 'DELETE') {
          board.delete(ITEM);
          return ok(undefined, 204);
        }
        return undefined;
      });
      mount();
      await click(byText(C.save));
      act(() => {
        document.querySelector('form')!.requestSubmit();
      });
      await flush();
      expect(board.size).toBe(start + 1);
      await click(byText(C.undo));
      expect(board.size).toBe(start);
      expect(document.body.textContent).toContain(C.undone);
    },
  );

  // PT-04 AC-7: signed out, sent to sign in, back on the idea, saved. Five runs.
  it.each([1, 2, 3, 4, 5])('completes the save after the sign-in return (run %i)', async (run) => {
    let signedIn = false;
    routes((p) => (p === '/boards?limit=50' && !signedIn ? fail(401) : undefined));
    const assign = vi.fn();
    Object.defineProperty(window, 'location', {
      value: { ...window.location, assign },
      configurable: true,
    });
    mount(run % 2 === 0);
    await click(byText(C.save));
    expect(assign).toHaveBeenCalledWith(`/sign-in?next=${encodeURIComponent(`/ideas/${IDEA}`)}`);
    expect(memberFetch.mock.calls.some(([, , i]) => i?.method === 'POST')).toBe(false);
    // Back from sign-in: the page is loaded afresh on the same idea.
    signedIn = true;
    act(() => root.unmount());
    root = createRoot(host);
    // UX-06 FR-8: nothing is tapped again.
    mount(run % 2 === 0);
    await flush();
    const posts = memberFetch.mock.calls.filter(
      ([p, , i]) => p === `/boards/${BOARD}/items` && i?.method === 'POST',
    );
    expect(posts).toHaveLength(1);
    expect(posts[0]![2]!.body).toEqual({ kind: 'idea', portfolio_image_id: IDEA });
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(document.body.textContent).toContain(C.undo);
    // It is done once: opening the idea again saves nothing.
    act(() => root.unmount());
    root = createRoot(host);
    mount();
    await flush();
    expect(memberFetch.mock.calls.filter(([, , i]) => i?.method === 'POST' && i.body)).toHaveLength(
      run % 2 === 0 ? 2 : 1,
    );
  });

  describe('the save kept through the sign-in (UX-06 FR-8)', () => {
    const wait = (over: object = {}) =>
      window.sessionStorage.setItem(
        'tatva.save.pending',
        JSON.stringify({ ideaId: IDEA, at: Date.now(), ...over }),
      );
    const kept = () => window.sessionStorage.getItem('tatva.save.pending');

    it.each([
      ['another idea', { ideaId: ID(8) }],
      ['31 minutes ago', { at: Date.now() - 31 * 60_000 }],
    ])('does nothing for one from %s', async (_name, over) => {
      routes();
      wait(over);
      mount();
      await flush();
      expect(memberFetch).not.toHaveBeenCalled();
      expect(kept()).toBeNull();
    });

    it('is dropped, without a second trip to sign in, when still signed out', async () => {
      routes((p) => (p === '/boards?limit=50' ? fail(401) : undefined));
      const assign = vi.fn();
      Object.defineProperty(window, 'location', {
        value: { ...window.location, assign },
        configurable: true,
      });
      wait();
      mount();
      await flush();
      expect(assign).not.toHaveBeenCalled();
      expect(writes()).toEqual([]);
      expect(kept()).toBeNull();
      expect(byText(C.save)?.hasAttribute('disabled')).toBe(false);
    });

    it('says so when the idea was already saved', async () => {
      routes((p, i) =>
        p === `/boards/${BOARD}/items` && i?.method === 'POST'
          ? fail2(409, 'BOARD_ITEM_EXISTS', { item: { id: ITEM } })
          : undefined,
      );
      wait();
      mount();
      await flush();
      expect(document.body.textContent).toContain(C.already('My Pune flat'));
    });

    it('a sheet the session ended on opens again with what was filled in', async () => {
      routes((p, i) =>
        p === `/boards/${BOARD}/items` && i?.method === 'POST' ? fail(401) : undefined,
      );
      const assign = vi.fn();
      Object.defineProperty(window, 'location', {
        value: { ...window.location, assign },
        configurable: true,
      });
      mount();
      await press(C.save);
      await click(byText(C.like.layout));
      await send();
      expect(assign).toHaveBeenCalledTimes(1);
      act(() => root.unmount());
      root = createRoot(host);
      routes();
      mount();
      await flush();
      expect(document.querySelector('[role="dialog"]')).not.toBeNull();
      expect(byText(C.like.layout)?.getAttribute('aria-pressed')).toBe('true');
    });
  });
});
