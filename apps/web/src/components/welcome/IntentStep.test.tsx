// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { IntentStep, landingHref } from './IntentStep';
import { WelcomeFlow } from './WelcomeFlow';

/** UX-05: the web intent step. TEST FIXTURES only. */
const fetchMock = vi.fn<(...a: unknown[]) => Promise<unknown>>();
vi.mock('@/lib/member-api', () => ({
  memberFetch: (...a: unknown[]) => fetchMock(...a),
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
    [{ ok: true, data: { needed: false } }, 'area'],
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

  it('needs one choice, sends it alone and keeps it after a failure', async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 500 });
    act(() => root.render(<IntentStep doneHref="/home" />));
    expect(radios()).toHaveLength(7);
    expect(submit().disabled).toBe(true);
    const justLooking = radios().at(-1)!;
    act(() => justLooking.click());
    await act(() => Promise.resolve(submit().click()));
    expect(fetchMock.mock.calls[0]![2]).toEqual({
      method: 'POST',
      body: { intent: 'just_looking' },
    });
    expect(host.querySelector('[role=alert]')).toBeTruthy();
    expect(justLooking.checked).toBe(true);
    expect(submit().textContent).toBe('Try again');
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
