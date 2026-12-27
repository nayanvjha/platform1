// @vitest-environment jsdom
import { act, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** What a person chose or typed on the web stays with them, and is never swapped for a guess. */
type Init = { method?: string; body?: unknown };
type Reply =
  | { ok: true; status: number; data: unknown }
  | { ok: false; status: number; code: string; details: object };
const memberFetch = vi.fn<(path: string, schema: unknown, init?: Init) => Promise<Reply>>();
vi.mock('@/lib/member-api', () => ({
  memberFetch: (path: string, schema: unknown, init?: Init) => memberFetch(path, schema, init),
}));
const countFilters = vi.fn<(form: FormData) => Promise<number | null>>();
vi.mock('@/app/site/professionals/actions', () => ({
  countFilters: (form: FormData) => countFilters(form),
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock('@/components/images/SiteImage', () => ({ SiteImage: () => null }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const { SaveIdea, SAVE_IDEA_COPY: C } = await import('../ideas/SaveIdea');
const { ApplyFilters } = await import('../directory/ApplyFilters');
const { BoardPage } = await import('./BoardPage');
const { BoardsHome } = await import('./BoardsHome');

const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const IDEA = ID(9);
const KITCHEN = ID(1);
const STUDY = ID(2);
const ITEM = ID(50);
const ok = (data: unknown): Reply => ({ ok: true, status: 200, data });
const fail = (status: number, code = 'X', details = {}): Reply => ({
  ok: false,
  status,
  code,
  details,
});

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  memberFetch.mockReset();
  countFilters.mockReset();
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = '';
  window.sessionStorage.clear();
  vi.useRealTimers();
});
const flush = () =>
  act(async () => {
    for (let i = 0; i < 20; i += 1) await Promise.resolve();
  });
const draw = async (el: ReactElement) => {
  act(() => root.render(el));
  await flush();
};
const press = async (label: string) => {
  act(() => {
    [...document.querySelectorAll('button')].find((b) => b.textContent === label)!.click();
  });
  await flush();
};
const set = (el: HTMLSelectElement | HTMLTextAreaElement, value: string) => {
  act(() => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value')!.set!.call(el, value);
    el.dispatchEvent(
      new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }),
    );
  });
  return flush();
};

describe('a save the session ended on (UX-06 FR-8)', () => {
  let signedIn = true;
  const answer = (post: Reply, move: Reply = ok({})) =>
    memberFetch.mockImplementation((path, _s, init) =>
      Promise.resolve(
        path === '/boards?limit=50'
          ? ok({
              data: [
                { id: KITCHEN, name: 'Kitchen' },
                { id: STUDY, name: 'Study' },
              ],
            })
          : path.startsWith('/boards/suggestion')
            ? ok({ board_id: KITCHEN, reason: 'same_room' })
            : path.includes('/sections/suggest')
              ? ok({ section: null, create_name: 'Living room' })
              : init?.method === 'PATCH'
                ? move
                : init?.method === 'POST'
                  ? signedIn
                    ? ok({ item: { id: ITEM }, suggested: false, already_present: false })
                    : post
                  : fail(404),
      ),
    );
  const idea = (
    <SaveIdea ideaId={IDEA} title="Warm room" roomType="living" sections boardsPage={false} />
  );
  const comeBack = async () => {
    act(() => root.unmount());
    root = createRoot(host);
    signedIn = true;
    memberFetch.mockClear();
    await draw(idea);
  };
  const writes = () => memberFetch.mock.calls.filter(([, , i]) => i?.method);
  beforeEach(() => {
    signedIn = false;
    Object.defineProperty(window, 'location', {
      value: { ...window.location, assign: vi.fn() },
      configurable: true,
    });
  });

  it('comes back to the board that was picked, not saved to the suggested one', async () => {
    answer(fail(401));
    await draw(idea);
    await press(C.save);
    await set(document.querySelector('select')!, STUDY);
    act(() => document.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click());
    await press(C.submit);
    await comeBack();
    expect(writes()).toEqual([]);
    expect(document.querySelector('select')!.value).toBe(STUDY);
    expect(document.querySelector<HTMLInputElement>('input[type="checkbox"]')!.checked).toBe(false);
  });

  it('a move that ended the session never becomes a second save', async () => {
    answer(fail(409, 'BOARD_ITEM_EXISTS', { item: { id: ITEM } }), fail(401));
    await draw(idea);
    await press(C.save);
    await press(C.submit);
    await press(C.moveIt);
    await press(C.move);
    await comeBack();
    expect(writes()).toEqual([]);
    expect(document.querySelector('select')!.value).toBe(KITCHEN);
  });
});

describe('the board pages (PT-05 FR-9)', () => {
  it('a note that could not be added keeps its words and the board', async () => {
    let online = true;
    memberFetch.mockImplementation((path) =>
      Promise.resolve(
        !online
          ? fail(0, 'NETWORK')
          : path.endsWith('/as-member')
            ? ok({ id: KITCHEN, name: 'Our flat', items: [], palette: [] })
            : path.endsWith('/members')
              ? ok({ board_id: KITCHEN, viewer_role: 'editor', members: [] })
              : ok({ items: [] }),
      ),
    );
    await draw(<BoardPage boardId={KITCHEN} />);
    await set(document.querySelector('textarea')!, 'Brass taps');
    online = false;
    await press('Add note');
    expect(host.textContent).toContain("Couldn't add the note. Try again.");
    expect(host.textContent).toContain('Our flat');
    expect(document.querySelector('textarea')!.value).toBe('Brass taps');
  });

  it('with no board yet, the web Ideas page is the way to the first one', async () => {
    memberFetch.mockResolvedValue(ok({ data: [], next_cursor: null }));
    await draw(<BoardsHome ideasOn />);
    expect(host.querySelector('a[href="/ideas"]')).not.toBeNull();
    expect(host.textContent).not.toContain('in the Tatva app');
    await draw(<BoardsHome />);
    expect(host.querySelector('a[href="/ideas"]')).toBeNull();
  });
});

describe('the filter button (HZ-06 section 6)', () => {
  it('starts again when the pincode is removed, and stays the same focused button', async () => {
    const form = (applied: string, initial: number) => (
      <form>
        <input name="pincode" aria-label="Pincode" />
        <ApplyFilters applied={applied} initial={initial} />
      </form>
    );
    vi.useFakeTimers();
    let late: (n: number) => void = () => {};
    countFilters.mockImplementation(() => new Promise((r) => (late = r)));
    act(() => root.render(form('budget=5_to_15l#560034', 3)));
    const button = host.querySelector('button')!;
    button.focus();
    expect(button.textContent).toBe('Show 3 professionals');
    act(() => {
      host.querySelector('input')!.dispatchEvent(new Event('input', { bubbles: true }));
      vi.advanceTimersByTime(400);
    });
    act(() => root.render(form('budget=5_to_15l#', 20)));
    // The count asked for the old pincode arrives after it was removed.
    await act(async () => {
      late(3);
      await Promise.resolve();
    });
    expect(host.querySelector('button')!.textContent).toBe('Show 20 professionals');
    expect(document.activeElement).toBe(button);
  });
});
