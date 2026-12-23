'use client';

import { buttonClass, Popover } from '@tatva/ui-web';
import { CreateTile } from '@tatva/ui-web/smc';
import { Icon } from '@tatva/icons/web';
import { usePathname, useRouter } from 'next/navigation';
import { useSyncExternalStore, type ReactNode } from 'react';
import { csrfToken } from '@/lib/member-api';
import type { CreateItem } from '@/lib/site-nav';
import { webEvent } from '@/lib/web-events';
import styles from './header-create.module.css';

/**
 * SMC-16 (doc 19 sections 3a.5 and 3a.8): the header "Create" menu for signed-in members, shown
 * only while `smc_nav_v3` is on. Signed in is read from the CSRF cookie, as `AiNavLink` does, so
 * the server render (and a signed-out visitor) gets `signedOut`, the "Start designing" link. The
 * kit Popover gives Escape, press-outside and focus return; it is keyed by the path, so it closes
 * once a choice has navigated. Only live items reach it (`createItems`), never a dead one.
 */
const noSubscribe = () => () => undefined;
const hasSession = () => csrfToken() !== null;

export function HeaderCreate({ items, signedOut }: { items: CreateItem[]; signedOut: ReactNode }) {
  const signedIn = useSyncExternalStore(noSubscribe, hasSession, () => false);
  const router = useRouter();
  const path = usePathname();
  if (!signedIn || items.length === 0) return <>{signedOut}</>;
  return (
    <Popover
      key={path}
      label="Create"
      triggerClassName={buttonClass('primary', 'md')}
      trigger={
        <>
          <Icon name="add" size={20} aria-hidden="true" />
          Create
        </>
      }
    >
      <div className={styles.grid} data-testid="create-menu">
        {items.map((i) => (
          <CreateTile
            key={i.key}
            icon={i.icon}
            label={i.label}
            line={i.body}
            onPress={() => {
              webEvent('site_nav_clicked', { item: 'create', placement: 'header' });
              router.push(i.href);
            }}
          />
        ))}
      </div>
    </Popover>
  );
}
