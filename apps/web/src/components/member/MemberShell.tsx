import { Icon } from '@tatva/icons/web';
import { OfflineBanner } from '@tatva/ui-web/states/OfflineBanner';
import Link from 'next/link';
import type { ReactNode } from 'react';
import type { SiteFeatures } from '@/lib/site-features';
import { createIntents, shellItems, type MemberRole } from '@/lib/site-nav';
import { SearchLink } from '../site/SearchLink';
import { Wordmark } from '../Wordmark';
import { AccountMenu, InboxBell, MemberBar, MemberRail } from './MemberNav';
import { ProLink } from './ProLink';
import styles from './member-shell.module.css';

/**
 * G-03 task 7 and UX-08: the signed-in web frame: header (search, Inbox bell, account menu), rail,
 * content and, below 768 px, the bottom bar. Rail and bar hold the same places in the same order.
 */
export function MemberShell({
  features,
  role = 'homeowner',
  children,
}: {
  features: SiteFeatures;
  role?: MemberRole;
  children: ReactNode;
}) {
  const items = shellItems(features, role);
  const intents = createIntents(features);
  return (
    <div className={styles.shell} data-testid="member-shell">
      <a className="skip-link" href="#content">
        Skip to content
      </a>
      <header className={styles.header}>
        <Link href="/home" className={styles.home} aria-label="Tatva home">
          <Wordmark width={96} />
        </Link>
        <div className={styles.headerActions}>
          {/* HZ-10: in the header so every width reaches it; drawn for professionals only. */}
          {features.proPipeline ? (
            <ProLink />
          ) : features.photoQuestions ? (
            <ProLink href="/pro/questions" label="Questions" />
          ) : null}
          {features.editorial && features.searchV2 ? (
            <SearchLink className={styles.headerIcon} />
          ) : features.editorial ? (
            <Link href="/search" className={styles.headerIcon} aria-label="Search" prefetch={false}>
              <Icon name="search" size={20} />
            </Link>
          ) : null}
          <InboxBell />
          <AccountMenu />
        </div>
      </header>
      <OfflineBanner />
      <div className={styles.body}>
        <MemberRail items={items} intents={intents} />
        <main id="content" className={styles.main} tabIndex={-1}>
          {children}
        </main>
      </div>
      <MemberBar items={items} intents={intents} />
    </div>
  );
}
