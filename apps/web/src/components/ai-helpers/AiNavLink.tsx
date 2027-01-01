'use client';

import Link from 'next/link';
import { useSignedIn } from '@/lib/use-signed-in';
import { NAV } from './copy';
import { AI_HUB_PATH } from './paths';
import styles from './ai.module.css';

/**
 * The main navigation's link to the web AI helpers, for signed-in members only. Signed in is read
 * from the CSRF cookie the web sign-in sets beside the session (DS-008), so no request is made on
 * every public page; a stale cookie only shows the link, and the hub then asks to sign in. The
 * server snapshot is signed out, so the server and the first browser render agree.
 */

export function AiNavLink() {
  const signedIn = useSignedIn();
  if (!signedIn) return null;
  return (
    <nav aria-label={NAV.label} className={styles.navLink}>
      <Link href={AI_HUB_PATH}>{NAV.link}</Link>
    </nav>
  );
}
