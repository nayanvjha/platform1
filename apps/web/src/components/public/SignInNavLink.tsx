'use client';

import { useSyncExternalStore } from 'react';
import { csrfToken } from '@/lib/member-api';
import type { NavItem } from '@/lib/site-nav';
import { SiteNavLink } from './SiteNavLink';

const noSubscribe = () => () => undefined;
const hasSession = () => csrfToken() !== null;

/**
 * "Sign in", or for a signed-in member `account` in its place (nothing while there is no Account
 * page). Signed in is read from the CSRF cookie, as `AiNavLink` does; the server render is signed out.
 */
export function SignInNavLink({
  signIn,
  account,
  placement,
  className,
  onNavigate,
}: {
  signIn: NavItem;
  account: NavItem | null;
  placement: 'header' | 'menu';
  className?: string;
  onNavigate?: () => void;
}) {
  const signedIn = useSyncExternalStore(noSubscribe, hasSession, () => false);
  const item = signedIn ? account : signIn;
  if (!item) return null;
  return (
    <SiteNavLink
      item={item.key}
      placement={placement}
      href={item.href}
      className={className}
      onNavigate={onNavigate}
    >
      {item.label}
    </SiteNavLink>
  );
}
