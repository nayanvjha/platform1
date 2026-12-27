// @vitest-environment jsdom
import { act, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** PT-01 FR-4 and UX-05 FR-8 on the web, against the member API mocked (TEST FIXTURES only). */
type Init = { method?: string; body?: Record<string, unknown> };
const memberFetch = vi.fn<(path: string, schema: unknown, init?: Init) => Promise<unknown>>();
vi.mock('@/lib/member-api', () => ({
  memberFetch: (path: string, schema: unknown, init?: Init) => memberFetch(path, schema, init),
}));

const { YourTaste } = await import('./YourTaste');
const { ChangeInterests } = await import('./ChangeInterests');

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLDivElement;
let root: Root;
let went: string[];
beforeEach(() => {
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
  memberFetch.mockReset();
  went = [];
  vi.stubGlobal('location', { assign: (to: string) => went.push(to) });
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});
const render = (ui: ReactElement) => act(() => Promise.resolve(root.render(ui)));
const ok = (data: unknown) => Promise.resolve({ ok: true, status: 200, data });
const button = (name: string) =>
  [...host.querySelectorAll('button')].find(
    (b) => b.textContent === name || b.getAttribute('aria-label') === name,
  );
const press = (name: string) => act(() => Promise.resolve(button(name)!.click()));
const writes = () => memberFetch.mock.calls.map(([, , i]) => i).filter((i) => i?.method);

const taste = (over: Record<string, unknown> = {}) => ({
  taste: {
    rooms: ['living', 'kitchen'],
    styles: ['japandi', 'minimal'],
    trades: [],
    city_slug: 'gurugram',
    city_name: 'Gurugram',
    budget_band: '5_to_15l',
    role: 'homeowner',
    onboarding: 'done',
    show_card: false,
    see_fewer: { styles: ['rustic'], rooms: [] },
    ...over,
  },
  options: {
    rooms: ['living', 'bedroom', 'kitchen'],
    styles: ['japandi', 'minimal', 'rustic'].map((slug) => ({
      slug,
      name: slug[0]!.toUpperCase() + slug.slice(1),
      swatch: [],
    })),
    trades: [],
    cities: [{ slug: 'gurugram', name: 'Gurugram' }],
  },
});

describe('Your taste', () => {
  it('lists every pick by group and removes one', async () => {
    memberFetch.mockImplementation((_p, _s, init) =>
      ok(init?.method ? taste({ rooms: ['living'] }) : taste()),
    );
    await render(<YourTaste />);
    for (const words of ['Living room', 'Kitchen', 'Japandi', 'Gurugram', '5 to 15 lakh'])
      expect(host.textContent).toContain(words);
    await press('Remove Kitchen');
    expect(writes()).toEqual([{ method: 'PUT', body: { rooms: ['living'] } }]);
    expect(button('Remove Kitchen')).toBeUndefined();
    await press('See Rustic again');
    expect(writes().at(-1)!.body).toEqual({ undo_see_fewer: { styles: ['rustic'] } });
  });

  it('never goes under three picks: it says why and sends nothing', async () => {
    memberFetch.mockImplementation(() => ok(taste({ rooms: ['living'] })));
    await render(<YourTaste />);
    await press('Remove Japandi');
    expect(writes()).toEqual([]);
    expect(host.querySelector('[role="alert"]')!.textContent).toBe(
      'Keep at least 3 picks, or reset your taste',
    );
  });

  it('a professional can tick no more trades than are kept', async () => {
    const trades = Array.from({ length: 9 }, (_, i) => ({
      slug: `trade-${i}`,
      name: `Trade ${i}`,
    }));
    const view = taste({ role: 'professional', trades: trades.slice(0, 7).map((t) => t.slug) });
    memberFetch.mockImplementation(() => ok({ ...view, options: { ...view.options, trades } }));
    await render(<YourTaste editing />);
    const box = (name: string) =>
      [...host.querySelectorAll('label')]
        .find((l) => l.textContent === name)!
        .querySelector('input')!;
    expect(box('Trade 8').disabled).toBe(false);
    act(() => box('Trade 7').click());
    expect(box('Trade 8').disabled).toBe(true);
    expect(box('Trade 7').disabled).toBe(false);
  });

  it('resets only after the question, and keeps the picks when that fails', async () => {
    let fail = true;
    memberFetch.mockImplementation((_p, _s, init) =>
      !init?.method
        ? ok(taste())
        : fail
          ? Promise.resolve({ ok: false, status: 500 })
          : ok(
              taste({
                rooms: [],
                styles: [],
                city_slug: null,
                city_name: null,
                budget_band: null,
                see_fewer: { styles: [], rooms: [] },
              }),
            ),
    );
    await render(<YourTaste />);
    await press('Reset my taste');
    expect(writes()).toEqual([]);
    await press('Reset');
    expect(writes()).toEqual([{ method: 'DELETE' }]);
    expect(host.querySelector('dialog')!.open).toBe(true);
    expect(button('Remove Kitchen')).toBeTruthy();
    fail = false;
    await press('Reset');
    expect(host.querySelector('dialog')!.open).toBe(false);
    expect(host.textContent).toContain('Your taste was reset');
    expect(host.textContent.match(/Nothing yet/g)).toHaveLength(4);
  });

  it('changes the picks in one save', async () => {
    memberFetch.mockImplementation(() => ok(taste()));
    await render(<YourTaste editing />);
    const box = host.querySelector<HTMLInputElement>('input[name="bedroom"]')!;
    act(() => box.click());
    await press('Save');
    expect(writes()).toEqual([
      {
        method: 'PUT',
        body: {
          rooms: ['living', 'kitchen', 'bedroom'],
          styles: ['japandi', 'minimal'],
          city_slug: 'gurugram',
          budget_band: '5_to_15l',
          onboarding: 'done',
        },
      },
    ]);
    // Back on the list.
    expect(button('Change my picks')).toBeTruthy();
  });

  it('a read that fails can be tried again, and a signed-out visitor signs in', async () => {
    memberFetch.mockResolvedValueOnce({ ok: false, status: 500 });
    await render(<YourTaste />);
    memberFetch.mockImplementation(() => ok(taste()));
    await press('Retry');
    expect(host.textContent).toContain('Kitchen');
    act(() => root.unmount());
    root = createRoot(host);
    memberFetch.mockResolvedValueOnce({ ok: false, status: 401 });
    await render(<YourTaste />);
    expect(went[0]).toContain('sign-in');
  });
});

describe('Change my interests and goals', () => {
  const state = {
    needed: false,
    completed: true,
    project_id: '00000000-0000-4000-8000-0000000000a1',
    intent: 'moodboard',
    answers: { city: 'Gurugram', pincode: '122001', room: 'kitchen', budget_band: null },
  };
  const submit = () => host.querySelector<HTMLButtonElement>('button[type="submit"]')!;

  it('starts from the answers given, and an emptied one is cleared on the same project', async () => {
    memberFetch.mockImplementation((_p, _s, init) =>
      init?.method ? ok({ project_id: state.project_id, landing: 'plan' }) : ok(state),
    );
    await render(<ChangeInterests taste />);
    expect(host.querySelector<HTMLInputElement>('input[value="moodboard"]')!.checked).toBe(true);
    const city = host.querySelector<HTMLInputElement>('#welcome-city')!;
    expect(city.value).toBe('Gurugram');
    // eslint-disable-next-line @typescript-eslint/unbound-method -- called on the element below
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    act(() => {
      set.call(city, '');
      city.dispatchEvent(new Event('input', { bubbles: true }));
    });
    act(() => host.querySelector<HTMLInputElement>('input[value="plan"]')!.click());
    expect(submit().textContent).toBe('Save');
    await act(() => Promise.resolve(submit().click()));
    expect(memberFetch.mock.calls.at(-1)![0]).toBe('/me/onboarding/homeowner');
    expect(writes()).toEqual([
      {
        method: 'POST',
        body: { intent: 'plan', city: null, pincode: '122001', room: 'kitchen', budget_band: null },
      },
    ]);
    expect(went).toEqual(['/account/taste?edit=1']);
  });

  it('a save that fails keeps the answers here', async () => {
    memberFetch.mockImplementation((_p, _s, init) =>
      init?.method ? Promise.resolve({ ok: false, status: 500 }) : ok(state),
    );
    await render(<ChangeInterests taste={false} />);
    await act(() => Promise.resolve(submit().click()));
    expect(host.querySelector('[role="alert"]')!.textContent).toContain('Could not save.');
    expect(host.querySelector<HTMLInputElement>('#welcome-city')!.value).toBe('Gurugram');
    expect(went).toEqual([]);
  });
});
