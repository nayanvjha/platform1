'use client';

import { MyBadges } from '@tatva/contracts';
import { useEffect, useState } from 'react';
import { badgeDate } from '@/components/public/badge-words';
import { memberFetch } from '@/lib/member-api';
import styles from './pro-pipeline.module.css';

/** HZ-11 FR-4: the badges held, how to earn the rest and what staff removed. Nothing while off. */
export function MyTrustBadges() {
  const [data, setData] = useState<MyBadges | null>(null);
  useEffect(() => {
    let active = true;
    void memberFetch('/professionals/me/badges', MyBadges).then((r) => {
      if (active && r.ok) setData(r.data);
    });
    return () => {
      active = false;
    };
  }, []);
  if (!data) return null;
  return (
    <section aria-labelledby="my-badges" className={styles.badges}>
      <h2 id="my-badges" className="t-title-3">
        How to earn badges
      </h2>
      <ul className={styles.plain}>
        {data.held.map((b) => (
          <li key={b.code}>
            {b.label} <span className={styles.muted}>Held since {badgeDate(b.granted_at)}</span>
          </li>
        ))}
        {data.to_earn.map((b) => (
          <li key={b.code}>
            {b.label} <span className={styles.muted}>{b.how}</span>
          </li>
        ))}
        {data.removed.map((b) => (
          <li key={b.code}>
            {b.label}{' '}
            <span className={styles.muted}>
              Removed by Tatva until {badgeDate(b.held_until)}: {b.reason}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
