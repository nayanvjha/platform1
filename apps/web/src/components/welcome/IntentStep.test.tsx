// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EMPTY_DRAFT, IntentStep, landingHref } from './IntentStep';
import { WelcomeFlow } from './WelcomeFlow';

/** UX-05: the web intent step. TEST FIXTURES only. */
const fetchMock = vi.fn<(path: string, schema?: unknown, init?: unknown) => Promise<unknown>>();
vi.mock('@/lib/member-api', () => ({
  memberFetch: (path: string, schema?: unknown, init?: unknown) => fetchMock(path, schema, init),
}));

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  fetchMock.mockReset();
});

const me = {
  consent: { required: false },
  onboarding: { name_done: true, role_done: true, homeowner_done: false },
  roles: ['homeowner'],
};
const radios = () => [...host.querySelectorAll<HTMLInputElement>('input[type=radio]')];
const submit = () => host.querySelector<HTMLButtonElement>('button[type=submit]')!;
const type = (selector: string, value: string) => {
  const el = host.querySelector<HTMLInputElement>(selector)!;
  // eslint-disable-next-line @typescript-eslint/unbound-method -- called on the element below
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
  act(() => {
    set.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
};

describe('welcome: intent', () => {
  it.each([
    [{ ok: true, data: { needed: true } }, 'intent'],
    [{ ok: true, data: { needed: false, completed: false } }, 'area'],
    [{ ok: true, data: { needed: false, completed: true } }, 'done'],
    [{ ok: false, status: 404 }, 'area'],
  ])('takes the area step place only when the member is needed (%#)', async (answer, step) => {
    fetchMock.mockImplementation((path: string) =>
      Promise.resolve(
        path === '/me'
          ? { ok: true, data: me }
          : path === '/me/onboarding/homeowner'
            ? answer
            : { ok: true, data: { data: [] } },
      ),
    );
    await act(() => Promise.resolve(root.render(<WelcomeFlow doneHref="/home" />)));
    await act(() => Promise.resolve());
    expect(host.querySelector<HTMLElement>('[data-testid=welcome]')!.dataset.step).toBe(step);
  });

  it.each([
    ['/professionals/register', '/professionals/register', 'Start registration'],
    [null, '/home', 'Continue'],
  ])('a new professional goes on to %s', async (registerHref, href, label) => {
    const pro = {
      ...me,
      onboarding: { ...me.onboarding, professional_done: false },
      roles: ['professional'],
    };
    fetchMock.mockImplementation(() => Promise.resolve({ ok: true, data: pro }));
    await act(() =>
      Promise.resolve(root.render(<WelcomeFlow doneHref="/home" registerHref={registerHref} />)),
    );
    await act(() => Promise.resolve());
    const link = host.querySelector('[data-step=pro] a')!;
    expect([link.getAttribute('href'), link.textContent]).toEqual([href, label]);
  });

  it('needs one choice, sends it alone and keeps it after a failure', async () => {
    // Taste off (404): no interests screen, the answers go at once.
    fetchMock.mockImplementation((path: string) =>
      Promise.resolve({ ok: false, status: path.includes('taste') ? 404 : 500 }),
    );
    act(() => root.render(<IntentStep doneHref="/home" />));
    expect(radios()).toHaveLength(7);
    expect(submit().disabled).toBe(true);
    const justLooking = radios().at(-1)!;
    act(() => justLooking.click());
    await act(() => Promise.resolve(submit().click()));
    expect(fetchMock.mock.calls[1]![2]).toEqual({
      method: 'POST',
      body: { intent: 'just_looking' },
    });
    expect(host.querySelector('[role=alert]')).toBeTruthy();
    expect(justLooking.checked).toBe(true);
    expect(submit().textContent).toBe('Try again');
  });

  const view = {
    ok: true,
    data: {
      taste: { rooms: [], styles: [], onboarding: null },
      options: { rooms: ['living', 'bedroom', 'kitchen'], styles: [], trades: [], cities: [] },
    },
  };
  const button = (name: string) =>
    [...host.querySelectorAll('button')].find((b) => b.textContent === name)!;
  const boxes = () => [...host.querySelectorAll<HTMLInputElement>('input[type=checkbox]')];
  const toInterests = async (taste: unknown) => {
    fetchMock.mockImplementation((path: string, _s, init) =>
      Promise.resolve(
        path.includes('taste') && !(init as { method?: string } | undefined)?.method
          ? taste
          : { ok: false, status: 500 },
      ),
    );
    act(() => root.render(<IntentStep doneHref="/home" />));
    act(() => radios()[0]!.click());
    await act(() => Promise.resolve(submit().click()));
    await act(() => Promise.resolve());
  };
  const bodies = () =>
    fetchMock.mock.calls
      .map((c) => [c[0], (c[2] as { method?: string; body?: unknown } | undefined) ?? {}] as const)
      .filter(([, i]) => i.method);

  it('asks interests on one screen, three at least, and Back keeps the choice', async () => {
    await toInterests(view);
    expect(button('Finish').disabled).toBe(true);
    expect(bodies()).toEqual([]);
    for (const box of boxes()) act(() => box.click());
    expect(button('Finish').disabled).toBe(false);
    act(() => button('Back').click());
    expect(radios()[0]!.checked).toBe(true);
    expect(bodies()).toEqual([]);
  });

  it('opens the second screen at its heading, and sends on the budget and city already given', async () => {
    const scroll = vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
    const known = {
      ok: true,
      data: {
        ...view.data,
        options: { ...view.data.options, cities: [{ slug: 'pune', name: 'Pune' }] },
      },
    };
    fetchMock.mockImplementation((path: string, _s, init) =>
      Promise.resolve(
        path.includes('taste') && !(init as { method?: string } | undefined)?.method
          ? known
          : { ok: false, status: 500 },
      ),
    );
    const draft = { ...EMPTY_DRAFT, intent: 'plan' as const, city: ' pune ', budget: '5_to_15l' };
    act(() => root.render(<IntentStep doneHref="/home" initial={draft} />));
    await act(() => Promise.resolve(submit().click()));
    await act(() => Promise.resolve());
    expect(scroll).toHaveBeenCalledWith(0, 0);
    expect(document.activeElement?.textContent).toBe('Pick what you like');
    for (const box of boxes()) act(() => box.click());
    await act(() => Promise.resolve(button('Finish').click()));
    expect(bodies()[0]![1].body).toMatchObject({ city_slug: 'pune', budget_band: '5_to_15l' });
    scroll.mockRestore();
  });

  it('keeps Skip when the choices cannot load, and Skip moves on even unsaved', async () => {
    await toInterests({ ok: false, status: 500 });
    expect(button('Try again')).toBeTruthy();
    await act(() => Promise.resolve(button('Skip').click()));
    await act(() => Promise.resolve());
    expect(bodies().map(([p, i]) => [p, i.method, i.body])).toEqual([
      ['/studio/preferences/taste', 'PUT', { onboarding: 'skipped' }],
      ['/me/onboarding/homeowner', 'POST', { intent: 'redesign' }],
    ]);
  });

  it('refuses a bad pincode', async () => {
    act(() => root.render(<IntentStep doneHref="/" />));
    act(() => radios()[0]!.click());
    type('#welcome-pincode', '012');
    await act(() => Promise.resolve(submit().click()));
    expect(host.querySelector('[role=alert]')!.textContent).toContain('6 digit');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('opens member pages only while the member Home is on', () => {
    expect(landingHref('start_project', 'p1', '/home')).toBe('/projects/p1');
    expect(landingHref('moodboard', 'p1', '/')).toBe('/');
    expect(landingHref('just_looking', 'p1', '/')).toBe('/ideas');
  });
});
