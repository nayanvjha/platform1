// @vitest-environment jsdom
import { DeletionPreview } from '@tatva/contracts';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** A-20 on the website, against the member API mocked (TEST FIXTURES only). */
type Init = { method?: string; body?: unknown; headers?: Record<string, string> };
const memberFetch = vi.fn<(path: string, schema: unknown, init?: Init) => Promise<unknown>>();
vi.mock('@/lib/member-api', () => ({
  memberFetch: (path: string, schema: unknown, init?: Init) => memberFetch(path, schema, init),
}));
const GOOGLE_MEMBER = {
  id: 'member-1',
  status: 'active',
  phone_last2: null as string | null,
  roles: ['homeowner'],
  deletion: null as { execute_after: string } | null,
};
let me = GOOGLE_MEMBER;
vi.mock('@/components/plan-studio/account/member-client', () => ({
  readMember: () => Promise.resolve({ kind: 'signed_in', me }),
  googleStartHref: (next: string) => `/start?next=${encodeURIComponent(next)}`,
}));

const { DeleteAccount } = await import('./DeleteAccount');
const { DELETE_COPY: C } = await import('./delete-account-copy');

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLDivElement;
let root: Root;
const ON = '2027-01-11T06:00:00.000Z';
let answer: unknown;
beforeEach(() => {
  // jsdom has no modal dialogs.
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
  me = GOOGLE_MEMBER;
  answer = { ok: true, status: 201, data: { execute_after: ON } };
  memberFetch.mockReset().mockImplementation((path) =>
    Promise.resolve(
      path === '/me/deletion-preview'
        ? {
            ok: true,
            status: 200,
            data: DeletionPreview.parse({
              grace_days: 14,
              execute_after_if_requested_now: ON,
              open_conversations: 1,
              upcoming_consultations: 0,
              requested_consultations: 0,
              is_professional: false,
              published_projects: 0,
              has_verified_email: false,
            }),
          }
        : answer,
    ),
  );
  window.sessionStorage.clear();
  window.history.replaceState(null, '', '/account/delete');
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const render = () => act(() => Promise.resolve(root.render(<DeleteAccount />)));
const text = () => document.body.textContent ?? '';
const button = (label: string) =>
  [...document.querySelectorAll('button')].find((b) => b.textContent === label);
const press = (el: HTMLElement | undefined) =>
  act(() => {
    el!.click();
    return Promise.resolve();
  });
const asked = () => memberFetch.mock.calls.filter(([path]) => path === '/me/deletion-request');
/** Leaves for Google from this page and comes back, as `id`. */
async function returnFromGoogle(id = me.id) {
  await render();
  const link = document.querySelector<HTMLAnchorElement>('[data-testid="google-sign-in"]')!;
  expect(link.getAttribute('href')).toContain(encodeURIComponent('/account/delete?confirmed=1'));
  link.addEventListener('click', (e) => e.preventDefault());
  await press(link);
  act(() => root.unmount());
  root = createRoot(host);
  window.history.replaceState(null, '', '/account/delete?confirmed=1');
  me = { ...me, id };
  await render();
}
async function confirm() {
  await press(document.querySelector<HTMLInputElement>('input[type="checkbox"]')!);
  await press(button(C.delete));
  await press(button(C.confirm));
}

describe('delete account on the website', () => {
  it('says what happens and asks for Google first', async () => {
    await render();
    expect(text()).toContain(C.erased('11 January 2027'));
    expect(text()).toContain('You have 1 conversation.');
    expect(text()).toContain(C.prove);
    expect(button(C.delete)).toBeUndefined();
  });

  it('deletes after Google, the tick and one more confirmation', async () => {
    await returnFromGoogle();
    await press(button(C.delete));
    expect(document.querySelector('dialog')!.open).toBe(false);
    expect(asked()).toHaveLength(0);
    await confirm();
    expect(asked()).toHaveLength(1);
    expect(asked()[0]![2]).toMatchObject({ method: 'POST', body: { confirmed_with: 'google' } });
    expect(asked()[0]![2]!.headers!['Idempotency-Key']).toBeTruthy();
    expect(text()).toContain(C.scheduled('11 January 2027'));
    expect(text()).toContain(C.signedOut);
  });

  it('deletes nothing when another Google account came back, or the address was typed', async () => {
    await returnFromGoogle('member-2');
    expect(text()).toContain(C.other);
    expect(button(C.delete)).toBeUndefined();
    act(() => root.unmount());
    root = createRoot(host);
    window.sessionStorage.clear();
    await render();
    expect(text()).toContain(C.prove);
    expect(button(C.delete)).toBeUndefined();
  });

  it('asks for Google again when the proof is too old, and keeps the page on a failure', async () => {
    await returnFromGoogle();
    answer = { ok: false, status: 500, code: 'INTERNAL', details: {} };
    await confirm();
    expect(text()).toContain(C.failed);
    const key = asked()[0]![2]!.headers!['Idempotency-Key'];
    answer = { ok: false, status: 403, code: 'STEP_UP_REQUIRED', details: {} };
    await press(button(C.confirm));
    expect(asked()[1]![2]!.headers!['Idempotency-Key']).toBe(key);
    expect(text()).toContain(C.stale);
    expect(button(C.delete)).toBeUndefined();
  });

  it('sends a phone member to the app and shows a deletion already asked for', async () => {
    me = { ...GOOGLE_MEMBER, phone_last2: '01' };
    await render();
    expect(text()).toContain(C.inApp);
    expect(memberFetch).not.toHaveBeenCalled();
    act(() => root.unmount());
    root = createRoot(host);
    me = { ...GOOGLE_MEMBER, status: 'deletion_pending', deletion: { execute_after: ON } };
    await render();
    expect(text()).toContain(C.scheduled('11 January 2027'));
    expect(text()).not.toContain(C.signedOut);
  });
});
