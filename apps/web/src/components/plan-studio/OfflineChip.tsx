'use client';

import { offlineLine } from '@tatva/contracts';
import { Icon } from '@tatva/icons/web';
import { useOnline } from '@/components/ui/useOnline';
import styles from './studio.module.css';

/**
 * UX-03 FR-3 in Plan Studio: it fills the screen, over the site's own offline strip, so its top bar
 * says it. The full line is read aloud and shown on hover; nothing shows while there is a connection.
 */
export function OfflineChip() {
  const online = useOnline();
  if (online) return null;
  const line = offlineLine(null, 'web');
  return (
    <span
      className={`${styles.badge} ${styles.badgeIcon} ${styles.badgeWarn}`}
      role="status"
      title={line}
      data-testid="studio-offline"
    >
      <Icon name="offline" size={16} />
      <span aria-hidden="true">Offline</span>
      <span className={styles.srOnly}>{line}</span>
    </span>
  );
}
