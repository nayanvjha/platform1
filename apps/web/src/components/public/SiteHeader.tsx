import { Icon } from '@tatva/icons/web';
import { buttonClass } from '@tatva/ui-web';
import Link from 'next/link';
import type { SiteFeatures } from '@/lib/site-features';
import {
  accountItem,
  createItems,
  HELP_ITEM,
  navItems,
  signInItem,
  START_DESIGNING,
} from '@/lib/site-nav';
import { HeaderCreate } from './HeaderCreate';
import { AiNavLink } from '../ai-helpers/AiNavLink';
import { SearchLink } from '../site/SearchLink';
import { Wordmark } from '../Wordmark';
import { SiteNavSheet } from './SiteNavSheet';
import { SignInNavLink } from './SignInNavLink';
import { SiteNavLink } from './SiteNavLink';
import { HeaderInboxBell } from './HeaderInboxBell';
import styles from './site-nav.module.css';

/**
 * G-03 task 4: the public top navigation. Wordmark, then only live destinations (a switched-off
 * feature is absent, never greyed), Sign in where the web has member sign-in, and one primary
 * "Start designing". Below 768 px: wordmark, search (when product search is on) and a menu sheet.
 */
export function SiteHeader({ features }: { features: SiteFeatures }) {
  const items = navItems(features);
  const signIn = signInItem(features);
  const account = accountItem(features);
  // SMC-16: with navigation V3 on, Help leaves the bar for a "?" icon but stays in the menu sheet.
  const v3 = features.navV3 === true;
  const sheetItems = v3 ? [...items, HELP_ITEM] : items;
  const start = (
    <SiteNavLink
      item="start_designing"
      placement="header"
      href={START_DESIGNING.href}
      className={buttonClass('primary', 'md')}
    >
      {START_DESIGNING.label}
    </SiteNavLink>
  );
  return (
    <header className={styles.header}>
      <div className={styles.inner}>
        <Link href="/" className={styles.home} aria-label="Tatva home" prefetch={false}>
          <Wordmark width={104} />
        </Link>
        <nav aria-label="Main" className={styles.wide} data-testid="site-nav">
          <ul className={styles.links}>
            {items.map((i, n) => (
              // G-04 (05_WEBSITE section 7): 4 links at 768 to 1023 px, 5 at 1024 to 1279 px, all
              // from 1280 px; the menu sheet holds the rest, so the bar never scrolls sideways.
              <li
                key={i.key}
                className={n >= 5 ? styles.from1280 : n >= 4 ? styles.from1024 : undefined}
              >
                <SiteNavLink item={i.key} placement="header" href={i.href} className={styles.link}>
                  {i.label}
                </SiteNavLink>
              </li>
            ))}
          </ul>
        </nav>
        <div className={styles.actions}>
          {/* Web AI helpers: signed-in members only (read from the CSRF cookie in the browser). */}
          {/* G-04: below 1024 px these two live in the menu sheet, so the bar fits at 768 px. */}
          {features.signIn ? (
            <span className={styles.from1024Inline}>
              <AiNavLink />
            </span>
          ) : null}
          {signIn ? (
            <span className={styles.from1024Inline}>
              <SignInNavLink
                signIn={signIn}
                account={account}
                placement="header"
                className={styles.link}
              />
            </span>
          ) : null}
          {v3 ? (
            <span className={styles.wide}>
              <SiteNavLink
                item="help"
                placement="header"
                href={HELP_ITEM.href}
                className={styles.link}
              >
                <Icon name="help" size={20} aria-hidden="true" />
                <span className="visually-hidden">{HELP_ITEM.label}</span>
              </SiteNavLink>
            </span>
          ) : null}
          {v3 ? <HeaderInboxBell /> : null}
          <span className={styles.wide}>
            {v3 ? <HeaderCreate items={createItems(features)} signedOut={start} /> : start}
          </span>
          {features.editorial && features.searchV2 ? (
            <SearchLink className={styles.narrowIcon} />
          ) : features.editorial || features.productSearch ? (
            <Link
              href={features.editorial ? '/search' : '/products/search'}
              className={styles.narrowIcon}
              aria-label={features.editorial ? 'Search' : 'Search products'}
              prefetch={false}
            >
              <Icon name="search" size={20} />
            </Link>
          ) : null}
          <span
            className={
              items.length > 5
                ? styles.until1280
                : items.length > 4 || signIn || features.signIn
                  ? styles.until1024
                  : styles.narrow
            }
          >
            <SiteNavSheet
              items={sheetItems}
              signIn={signIn}
              account={account}
              start={START_DESIGNING}
            />
          </span>
        </div>
      </div>
    </header>
  );
}
