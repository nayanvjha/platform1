import type { TrustBadge } from '@tatva/contracts';
import { badgeDate } from './badge-words';
import styles from './trust-badges.module.css';

/** HZ-11 FR-3: each badge opens to what it means, the numbers behind it and when it was given. */
export function TrustBadges({
  badges,
  of,
}: {
  badges: TrustBadge[];
  /** On a card in a list: whose they are, so each card's badges are told apart. */
  of?: string;
}) {
  if (badges.length === 0) return null;
  return (
    <ul
      className={of ? `${styles.list} ${styles.onCard}` : styles.list}
      aria-label={of ? `Badges from Tatva for ${of}` : 'Badges from Tatva'}
    >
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
