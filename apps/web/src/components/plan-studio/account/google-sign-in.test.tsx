// @vitest-environment jsdom
import { act, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SignInForm, SIGN_IN_COPY } from './SignInForm';

const me = (required: boolean) => ({
  id: '0190a000-0000-7000-8000-000000000001',
  name: null,
  phone_last2: null,
  email: null,
  email_verified: false,
  email_pending: false,
  locale: 'en-IN',
  roles: [],
  active_role: null,
  status: required ? 'pending_consent' : 'active',
  push_quiet_hours: true,
  contact_warning_seen: false,
  consent: { required, reason: required ? 'first_consent' : null, notice_ids: [] },
  onboarding: {
    name_done: false,
    role_done: false,
    homeowner_done: null,
    professional_step: null,
    professional_done: null,
  },
  suspension: null,
  deletion: null,
  professional: null,
  created_at: '2026-12-27T00:00:00.000Z',
});

function api(google: boolean, consentRequired = false) {
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string) => {
      const body = url.endsWith('/auth/google/status')
        ? { enabled: google }
        : url.endsWith('/auth/web/status')
          ? { enabled: true }
          : url.endsWith('/legal/notices/current')
            ? { data: [] }
            : me(consentRequired);
      return Promise.resolve(new Response(JSON.stringify(body), { status: 200 }));
    }),
  );
}

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | null = null;
let host: HTMLElement;

/** Draws the form and waits for its questions to the server to be answered. */
async function show(form: ReactElement): Promise<void> {
  await clear();
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
  await act(async () => {
    root!.render(form);
    await new Promise((r) => setTimeout(r, 20));
  });
}
async function clear(): Promise<void> {
  await act(() => Promise.resolve(root?.unmount()));
  root = null;
  document.body.replaceChildren();
}
const google = () => host.querySelector<HTMLAnchorElement>('[data-testid="google-sign-in"]');

afterEach(async () => {
  await clear();
  vi.unstubAllGlobals();
});

describe('Continue with Google', () => {
  it('shows only while the server offers it, and comes back to the same page', async () => {
    api(true);
    await show(<SignInForm onSignedIn={vi.fn()} google={{ next: '/studio/room?a=1' }} />);
    expect(google()?.textContent).toBe('Continue with Google');
    expect(google()?.getAttribute('href')).toBe(
      '/api/v1/auth/google/start?next=%2Fstudio%2Froom%3Fa%3D1',
    );
    expect(host.querySelector('#tatva-sign-in-phone')).not.toBeNull();
    api(false);
    await show(<SignInForm onSignedIn={vi.fn()} google={{ next: '/' }} />);
    expect(fetch).toHaveBeenCalled();
    expect(google()).toBeNull();
  });

  it('is never offered where a phone number decides the account', async () => {
    api(true);
    await show(<SignInForm onSignedIn={vi.fn()} />);
    expect(fetch).not.toHaveBeenCalled();
    expect(google()).toBeNull();
  });

  it('finishes for a member, and asks a new one to agree first', async () => {
    api(true);
    const done = vi.fn();
    await show(<SignInForm onSignedIn={done} google={{ next: '/', outcome: 'done' }} />);
    expect(done).toHaveBeenCalledTimes(1);
    api(true, true);
    const early = vi.fn();
    await show(<SignInForm onSignedIn={early} google={{ next: '/', outcome: 'done' }} />);
    expect(host.querySelector('[data-testid="sign-in-consent"]')).not.toBeNull();
    expect(early).not.toHaveBeenCalled();
  });

  it('says what happened when Google did not finish', async () => {
    api(true);
    await show(<SignInForm onSignedIn={vi.fn()} google={{ next: '/', outcome: 'cancelled' }} />);
    expect(host.querySelector('[role="alert"]')?.textContent).toBe(SIGN_IN_COPY.google_cancelled);
    expect(google()).not.toBeNull();
  });
});
