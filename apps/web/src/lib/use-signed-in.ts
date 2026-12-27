'use client';

import { usePathname } from 'next/navigation';
import { useSyncExternalStore } from 'react';
import { csrfToken } from './member-api';

const noSubscribe = () => () => undefined;
const hasSession = () => csrfToken() !== null;

/**
 * Whether this browser is signed in, read from the CSRF cookie the web sign-in sets beside the
 * session (DS-008), so no request is made. The server snapshot is signed out. The header stays
 * mounted from page to page, so the cookie is read again whenever the path changes.
 */
export function useSignedIn(): boolean {
  usePathname();
  return useSyncExternalStore(noSubscribe, hasSession, () => false);
}
