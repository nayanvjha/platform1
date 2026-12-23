'use client';

import { SharedPlanView, type SharedSource } from './SharedPlanView';
import styles from '../studio.module.css';

/** BF-140: the page frame around a shared plan (a client boundary for the server routes). */
export function SharedPlanPage({ source }: { source: SharedSource }) {
  return (
    <div className={styles.sharedPage}>
      <SharedPlanView source={source} />
    </div>
  );
}
