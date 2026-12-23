import type { TrustBadge } from '@tatva/contracts';
import { badgeDate } from './badge-words';
import styles from './trust-badges.module.css';

/** HZ-11 FR-3: each badge opens to what it means, the numbers behind it and when it was given. */
export function TrustBadges({ badges }: { badges: TrustBadge[] }) {
  if (badges.length === 0) return null;
  return (
    <ul className={styles.list} aria-label="Badges from Tatva">
      {badges.map((b) => (
        <li key={b.code}>
          <details>
            <summary className={`${styles.summary} t-label`}>{b.label}</summary>
            <div className={`${styles.body} t-small`}>
              <p>{b.meaning}</p>
              <dl>
                {b.basis.map((line) => (
                  <div key={line.label}>
                    <dt>{line.label}</dt>
                    <dd>{line.value}</dd>
                  </div>
                ))}
              </dl>
              <p>Given by Tatva on {badgeDate(b.granted_at)}. Badges cannot be bought.</p>
            </div>
          </details>
        </li>
      ))}
    </ul>
  );
}
