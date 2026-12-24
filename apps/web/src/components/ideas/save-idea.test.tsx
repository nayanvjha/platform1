// @vitest-environment jsdom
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
const mount = (sections = true) => {
  act(() => {
    root.render(
      <SaveIdea
        ideaId={IDEA}
        title="Warm living room"
        roomType="living"
        sections={sections}
        boardsPage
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
    if (path.endsWith('/sections/file-item')) return Promise.resolve(ok({}));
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

  it('says "Already saved here" on a second save of the same idea', async () => {
    routes((p, i) =>
      p === `/boards/${BOARD}/items` && i?.method === 'POST'
        ? ok({ item: { id: ITEM }, suggested: true, already_present: true })
        : undefined,
    );
    mount();
    await click(byText(C.save));
    act(() => {
      document.querySelector('form')!.requestSubmit();
    });
    await flush();
    expect(document.body.textContent).toContain(C.already('My Pune flat'));
    expect(memberFetch.mock.calls.some(([, , i]) => i?.method === 'PATCH')).toBe(false);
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
    mount(run % 2 === 0);
    await click(byText(C.save));
    act(() => {
      document.querySelector('form')!.requestSubmit();
    });
    await flush();
    const posts = memberFetch.mock.calls.filter(
      ([p, , i]) => p === `/boards/${BOARD}/items` && i?.method === 'POST',
    );
    expect(posts).toHaveLength(1);
    expect(posts[0]![2]!.body).toEqual({ kind: 'idea', portfolio_image_id: IDEA });
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(document.body.textContent).toContain(C.undo);
  });
});
