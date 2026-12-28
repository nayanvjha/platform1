import { OfflineBanner } from '@tatva/ui-web/states/OfflineBanner';
import type { ReactNode } from 'react';
import styles from './app-frame.module.css';

/** A page inside the phone app: the content alone, for the app has the bar, the menu and the tabs. */
export function AppFrame({ children }: { children: ReactNode }) {
  return (
    <>
      <OfflineBanner />
      <main id="content" className={styles.main} data-testid="app-frame">
        {children}
      </main>
    </>
  );
}
