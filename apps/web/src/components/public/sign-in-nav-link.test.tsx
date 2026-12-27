// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';

const session = vi.hoisted(() => ({ token: null as string | null }));
vi.mock('@/lib/member-api', () => ({ csrfToken: () => session.token }));
vi.mock('@/lib/web-events', () => ({ webEvent: vi.fn() }));
import { SignInNavLink } from './SignInNavLink';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const signIn = { key: 'sign_in', label: 'Sign in', href: '/sign-in' } as const;
const account = { key: 'account', label: 'Account', href: '/account' } as const;

afterEach(() => document.body.replaceChildren());

function links(token: string | null, to: typeof account | null) {
  session.token = token;
  const host = document.body.appendChild(document.createElement('div'));
  act(() =>
    createRoot(host).render(<SignInNavLink signIn={signIn} account={to} placement="header" />),
  );
  return [...host.querySelectorAll('a')].map((a) => [a.textContent, a.getAttribute('href')]);
}

it('a visitor is offered Sign in, a signed-in member their Account', () => {
  expect(links(null, account)).toEqual([['Sign in', '/sign-in']]);
  expect(links('t', account)).toEqual([['Account', '/account']]);
  expect(links('t', null)).toEqual([]);
});
