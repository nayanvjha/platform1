'use client';

import type { NavItem } from '@/lib/site-nav';
import { useSignedIn } from '@/lib/use-signed-in';
import { SiteNavLink } from './SiteNavLink';

/**
 * "Sign in", or for a signed-in member `account` in its place (nothing while there is no Account
 * page). Signed in is read from the CSRF cookie, as `AiNavLink` does; the server render is signed out.
 * The header stays mounted from page to page, so the cookie is read again when the path changes.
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
  const signedIn = useSignedIn();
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
