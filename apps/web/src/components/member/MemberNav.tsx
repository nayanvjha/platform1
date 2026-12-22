'use client';

import { InboxSummary } from '@tatva/contracts';
import { Icon } from '@tatva/icons/web';
import { Menu } from '@tatva/ui-web/kit/Menu';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { inboxLabel } from '@/components/public/HeaderInboxBell';
import { SiteNavLink } from '@/components/public/SiteNavLink';
import { signOut } from '@/components/plan-studio/account/member-client';
import { clearAllOutboxes } from '@/components/plan-studio/account/outbox';
import { memberFetch } from '@/lib/member-api';
import { clearDrafts } from '@/lib/reply-draft';
import type { HomeChoice, ShellItem } from '@/lib/site-nav';
import { webEvent } from '@/lib/web-events';
import styles from './member-shell.module.css';

const isCurrent = (path: string, href: string) => {
  const base = href.split('?')[0]!;
  return path === base || path.startsWith(`${base}/`);
};

/** The Create button and its menu of the live intents (arrow keys, Escape returns focus). */
function CreateMenu({
  intents,
  className,
  labelClass,
  placement,
}: {
  intents: HomeChoice[];
  className: string;
  labelClass?: string;
  placement: 'member_rail' | 'member_bar';
}) {
  const router = useRouter();
  return (
    <Menu
      label="Create"
      triggerClassName={className}
      trigger={
        <>
          <Icon name="add" size={20} />
          <span className={labelClass}>Create</span>
        </>
      }
      items={intents.map((i) => ({
        id: i.key,
        label: i.label,
        icon: i.icon,
        onSelect: () => {
          webEvent('site_nav_clicked', { item: 'create', placement });
          router.push(i.href);
        },
      }))}
    />
  );
}

/**
 * G-03 task 7 (06_APPLICATION section 3.1) and UX-08: the member rail. From 1024 px a labelled
 * rail; from 768 to 1023 px the same rail as icons, the label kept as the accessible name and shown
 * on hover and focus; below 768 px the bottom bar.
 */
export function MemberRail({ items, intents }: { items: ShellItem[]; intents: HomeChoice[] }) {
  const path = usePathname() ?? '';
  return (
    <nav aria-label="Your Tatva" className={styles.rail} data-testid="member-rail">
      <ul className={styles.railList}>
        {items.map((i) => (
          <li key={i.key}>
            {i.key === 'create' ? (
              <CreateMenu
                intents={intents}
                className={styles.railLink!}
                labelClass={styles.railLabel}
                placement="member_rail"
              />
            ) : (
              <SiteNavLink
                item={i.event}
                placement="member_rail"
                href={i.href}
                className={styles.railLink}
                current={isCurrent(path, i.href)}
              >
                <Icon name={i.icon} size={20} />
                <span className={styles.railLabel}>{i.label}</span>
              </SiteNavLink>
            )}
          </li>
        ))}
      </ul>
    </nav>
  );
}

export function MemberBar({ items, intents }: { items: ShellItem[]; intents: HomeChoice[] }) {
  const path = usePathname() ?? '';
  return (
    <nav aria-label="Your Tatva" className={styles.bar} data-testid="member-bar">
      <ul className={styles.barList}>
        {items.map((i) => (
          <li key={i.key}>
            {i.key === 'create' ? (
              <CreateMenu intents={intents} className={styles.barLink!} placement="member_bar" />
            ) : (
              <SiteNavLink
                item={i.event}
                placement="member_bar"
                href={i.href}
                className={styles.barLink}
                current={isCurrent(path, i.href)}
              >
                <Icon name={i.icon} size={20} />
                <span>{i.label}</span>
              </SiteNavLink>
            )}
          </li>
        ))}
      </ul>
    </nav>
  );
}

/**
 * The header bell: unread messages and updates in one read (`GET /me/inbox-summary`), again on each
 * page and every minute. A failed read shows the bell with no count, never a guessed one.
 */
export function InboxBell() {
  const path = usePathname() ?? '';
  const [unread, setUnread] = useState(0);
  useEffect(() => {
    let live = true;
    const read = () =>
      void memberFetch('/me/inbox-summary', InboxSummary).then((r) => {
        if (live && r.ok) setUnread(r.data.unread_messages + r.data.unread_updates);
      });
    read();
    const timer = window.setInterval(read, 60_000);
    return () => {
      live = false;
      window.clearInterval(timer);
    };
  }, [path]);
  return (
    <Link
      href="/inbox"
      className={styles.headerIcon}
      aria-label={inboxLabel(unread)}
      aria-current={path === '/inbox' ? 'page' : undefined}
      data-testid="member-bell"
      prefetch={false}
    >
      <Icon name="notifications" size={20} />
      {unread > 0 ? (
        <span className={styles.badge} aria-hidden="true">
          {unread > 9 ? '9+' : unread}
        </span>
      ) : null}
    </Link>
  );
}

/** Saved, Account, Help and Sign out, behind the account icon. */
export function AccountMenu() {
  const router = useRouter();
  const [failed, setFailed] = useState(false);
  const leave = async () => {
    const r = await signOut();
    if (!r.ok) return setFailed(true);
    clearDrafts();
    clearAllOutboxes();
    window.location.assign('/');
  };
  return (
    <>
      <Menu
        label="Account menu"
        triggerClassName={styles.headerIcon}
        trigger={<Icon name="account" size={20} />}
        items={[
          { id: 'saved', label: 'Saved', onSelect: () => router.push('/library') },
          { id: 'account', label: 'Account', onSelect: () => router.push('/account') },
          { id: 'help', label: 'Help', onSelect: () => router.push('/help') },
          {
            id: 'sign-out',
            label: 'Sign out',
            onSelect: () => void leave(),
            separatorBefore: true,
          },
        ]}
      />
      {failed ? (
        <span role="alert" className={styles.signOutFailed}>
          Could not sign out. Try again.
        </span>
      ) : null}
    </>
  );
}
