import { Icon } from '@tatva/icons/web';
import Link from 'next/link';
import type { ReactNode } from 'react';
import type { SiteFeatures } from '@/lib/site-features';
import {
  MEMBER_ITEMS,
  memberBarV3,
  memberModules,
  memberRailV3,
  START_DESIGNING,
} from '@/lib/site-nav';
import { Wordmark } from '../Wordmark';
import { MemberBar, MemberRail } from './MemberNav';
import { ProLink } from './ProLink';
import styles from './member-shell.module.css';

const byKey = (k: string) => MEMBER_ITEMS.find((i) => i.key === k)!;

/** G-03 task 7: the signed-in web frame (the kit AppShell pattern): header, rail, content, bar. */
export function MemberShell({
  features,
  children,
}: {
  features: SiteFeatures;
  children: ReactNode;
}) {
  // SMC-16 (doc 19 section 3a.8): with navigation V3 on, the rail is regrouped (Notifications and
  // Account stay in the header) and the compact bar mirrors the phone. Off: exactly today's.
  const v3 = features.navV3 === true;
  const bar = v3
    ? memberBarV3(features)
    : [
        byKey('home'),
        byKey('projects'),
        { ...START_DESIGNING, label: 'Start', icon: 'add' as const },
        byKey('library'),
        byKey('account'),
      ];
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
          {features.proPipeline ? <ProLink /> : null}
          <Link href="/notifications" className={styles.headerIcon} aria-label="Notifications">
            <Icon name="notifications" size={20} />
          </Link>
          <Link href="/account" className={styles.headerIcon} aria-label="Account">
            <Icon name="account" size={20} />
          </Link>
        </div>
      </header>
      <div className={styles.body}>
        <MemberRail
          places={v3 ? memberRailV3(features) : [...MEMBER_ITEMS]}
          modules={v3 ? [] : memberModules(features)}
        />
        <main id="content" className={styles.main} tabIndex={-1}>
          {children}
        </main>
      </div>
      <MemberBar items={bar} />
    </div>
  );
}
