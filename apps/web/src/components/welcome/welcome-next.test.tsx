import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';

/** UX-06 FR-8 for a new member: sign in, be welcomed, and come back to the page that asked. */
const push = vi.hoisted(() => vi.fn());
const flags = vi.hoisted(() => ({ registration: 'on' }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }), notFound: vi.fn() }));
vi.mock('@/lib/site-editorial', () => ({
  requireEditorial: () => Promise.resolve({ signIn: true, memberShell: true }),
}));
vi.mock('@/lib/site-features', () => ({
  readAppFeatures: () =>
    Promise.resolve({ flags: { mvx_pro_registration_web: { state: flags.registration } } }),
}));
const signedIn = vi.hoisted(() => ({ done: null as ((me: unknown) => void) | null }));
vi.mock('@/components/plan-studio/account/SignInForm', async (original) => ({
  ...(await original<object>()),
  SignInForm: (p: { onSignedIn: (me: unknown) => void }) => {
    signedIn.done = p.onSignedIn;
    return null;
  },
}));
import WelcomePage from '@/app/site/welcome/page';
import { SignInPage } from '@/components/plan-studio/account/AccountPages';

const page = async (next?: string) =>
  (
    (await WelcomePage({ searchParams: Promise.resolve(next ? { next } : {}) })) as ReactElement<{
      doneHref: string;
      registerHref: string | null;
    }>
  ).props;
afterEach(() => {
  vi.unstubAllEnvs();
  push.mockReset();
  flags.registration = 'on';
});

describe('sign-in', () => {
  const me = (done: boolean) => ({ onboarding: { name_done: done, role_done: done } });
  it.each([
    ['/ideas/1?from=a', false, '/welcome?next=%2Fideas%2F1%3Ffrom%3Da'],
    ['/', false, '/welcome'],
    ['/ideas/1', true, '/ideas/1'],
  ])('to %s (welcomed: %s) goes to %s', (next, done, to) => {
    renderToStaticMarkup(<SignInPage next={next} welcome="/welcome" />);
    signedIn.done!(me(done));
    expect(push).toHaveBeenCalledWith(to);
  });

  it.each([
    ['/account/delete?confirmed=1', 'active', '/account/delete?confirmed=1'],
    ['/ideas/1', 'deletion_pending', '/account/delete'],
  ])('a leaving member, to %s (%s), goes to %s and is not welcomed', (next, status, to) => {
    renderToStaticMarkup(<SignInPage next={next} welcome="/welcome" />);
    signedIn.done!({ ...me(false), status });
    expect(push).toHaveBeenCalledWith(to);
  });
});

describe('the welcome page', () => {
  it.each([
    ['/ideas/1', '/ideas/1'],
    [undefined, '/home'],
    ['https://elsewhere.example', '/home'],
    ['/welcome', '/home'],
    ['/welcome?next=/welcome', '/home'],
  ])('asked for %s ends on %s', async (next, done) => {
    expect((await page(next)).doneHref).toBe(done);
  });

  it('sends a professional to the web registration while it is on', async () => {
    vi.stubEnv('WEB_MEMBER_SIGNIN', 'on');
    expect((await page()).registerHref).toBe('/professionals/register');
    flags.registration = 'off';
    expect((await page()).registerHref).toBeNull();
  });
});
