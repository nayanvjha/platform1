'use client';

import { NotificationList } from '@tatva/contracts';
import { Icon } from '@tatva/icons/web';
import Link from 'next/link';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { csrfToken, memberFetch } from '@/lib/member-api';
import styles from './site-nav.module.css';

/** UX-02 FR-2 and FR-7: "Inbox, 3 unread". Over 9 the name says "more than 9", matching "9+". */
export function inboxLabel(unread: number): string {
  if (unread <= 0) return 'Inbox';
  return unread > 9 ? 'Inbox, more than 9 unread' : `Inbox, ${unread} unread`;
}

export const INBOX_PATH = '/notifications';

const noSubscribe = () => () => undefined;
const hasSession = () => csrfToken() !== null;

/**
 * UX-02 FR-7: the signed-in public header's one Inbox bell (navigation V3 only). Signed in is read
 * from the CSRF cookie, as `AiNavLink` does, so signed-out pages make no request. The unread count
 * is one read of the member's own notifications (`unread_count`); a failed read shows the bell with
 * no count, never a guessed one. The count is in the link's name, never only in the badge.
 */
export function HeaderInboxBell() {
  const signedIn = useSyncExternalStore(noSubscribe, hasSession, () => false);
  const [unread, setUnread] = useState(0);
  useEffect(() => {
    if (!signedIn) return;
    const ctrl = new AbortController();
    void memberFetch('/notifications?limit=1', NotificationList, { signal: ctrl.signal }).then(
      (r) => {
        if (r.ok) setUnread(r.data.unread_count);
      },
    );
    return () => ctrl.abort();
  }, [signedIn]);
  if (!signedIn) return null;
  return (
    <Link
      href={INBOX_PATH}
      className={styles.bell}
      aria-label={inboxLabel(unread)}
      data-testid="header-inbox"
      prefetch={false}
    >
      <Icon name="notifications" size={20} aria-hidden="true" />
      {unread > 0 ? (
        <span className={styles.bellBadge} aria-hidden="true">
          {unread > 9 ? '9+' : unread}
        </span>
      ) : null}
    </Link>
  );
}
