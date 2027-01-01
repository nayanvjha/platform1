'use client';

import { FIRM_WORDS, InboxSummary } from '@tatva/contracts';
import { Icon } from '@tatva/icons/web';
import { Menu } from '@tatva/ui-web/kit/Menu';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { inboxLabel } from '@/components/public/HeaderInboxBell';
import { SiteNavLink } from '@/components/public/SiteNavLink';
import { signOut } from '@/components/plan-studio/account/member-client';
import { clearAllOutboxes } from '@/components/plan-studio/account/outbox';
import { memberFetch } from '@/lib/member-api';
import { clearDrafts } from '@/lib/reply-draft';
import { latestProject, type LatestWebProject } from '@/lib/latest-project';
import { START_PROJECT, type CreateIntent, type ShellItem } from '@/lib/site-nav';
import { webEvent } from '@/lib/web-events';
import styles from './member-shell.module.css';

const isCurrent = (path: string, href: string) => {
  const base = href.split('?')[0]!;
  return path === base || path.startsWith(`${base}/`);
};

/** The Create button and its menu of the live intents (arrow keys, Escape returns focus). */
function CreateMenu({
  intents,
  lastProject,
  className,
  labelClass,
  placement,
}: {
  intents: CreateIntent[];
  lastProject: boolean;
  className: string;
  labelClass?: string;
  placement: 'member_rail' | 'member_bar';
}) {
  const router = useRouter();
  const path = usePathname();
  const [mine, setMine] = useState<LatestWebProject | null | undefined>(undefined);
  /** The page the answer was read on: the menu outlives the page, and the next may open a project. */
  const askedOn = useRef<string | null>(null);
  const continues = intents.some((i) => i.key === 'continue');
  // Read when the button is reached, once a page; a failed read is asked again next time.
  const ask = () => {
    if (!continues || askedOn.current === path) return;
    askedOn.current = path;
    // Until the new answer is here the row opens the list, never the project that was the latest.
    setMine(undefined);
    void latestProject(lastProject).then((p) => {
      if (askedOn.current !== path) return;
      setMine(p);
      if (p === undefined) askedOn.current = null;
    });
  };
  const menu = (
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
        // UX-02 FR-4: with no project yet there is nothing to continue, so the row starts one.
        label: i.key === 'continue' && mine === null ? START_PROJECT : i.label,
        icon: i.icon,
        onSelect: () => {
          webEvent('site_nav_clicked', { item: 'create', placement });
          // The next time the menu opens, another project may be the latest.
          askedOn.current = null;
          router.push(
            i.key !== 'continue' || mine === undefined
              ? i.href
              : mine
                ? mine.href
                : '/projects?new=1',
          );
        },
      }))}
    />
  );
  return (
    <span className={styles.createAsk} onPointerEnter={ask} onPointerDown={ask} onFocus={ask}>
      {menu}
    </span>
  );
}

/**
 * G-03 task 7 (06_APPLICATION section 3.1) and UX-08: the member rail. From 1024 px a labelled
 * rail; from 768 to 1023 px the same rail as icons, the label kept as the accessible name and shown
 * on hover and focus; below 768 px the bottom bar.
 */
interface NavProps {
  items: ShellItem[];
  intents: CreateIntent[];
  /** INT-08: "Continue my project" goes where the member left off. */
  lastProject?: boolean;
}

export function MemberRail({ items, intents, lastProject = false }: NavProps) {
  const path = usePathname() ?? '';
  return (
    <nav aria-label="Your Tatva" className={styles.rail} data-testid="member-rail">
      <ul className={styles.railList}>
        {items.map((i) => (
          <li key={i.key}>
            {i.key === 'create' ? (
              <CreateMenu
                intents={intents}
                lastProject={lastProject}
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

export function MemberBar({ items, intents, lastProject = false }: NavProps) {
  const path = usePathname() ?? '';
  return (
    <nav aria-label="Your Tatva" className={styles.bar} data-testid="member-bar">
      <ul className={styles.barList}>
        {items.map((i) => (
          <li key={i.key}>
            {i.key === 'create' ? (
              <CreateMenu
                intents={intents}
                lastProject={lastProject}
                className={styles.barLink!}
                placement="member_bar"
              />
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
export function AccountMenu({ firms = false }: { firms?: boolean }) {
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
          ...(firms
            ? [{ id: 'firm', label: FIRM_WORDS.title, onSelect: () => router.push('/firm') }]
            : []),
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
