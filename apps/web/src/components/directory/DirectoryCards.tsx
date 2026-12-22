import type { DirectoryCard as DirectoryResult, ProfessionalCard } from '@tatva/contracts';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { DirectoryCard as PublicDirectoryCard } from '@/components/public/DirectoryCard';
import { profilePath } from '@/lib/seo';
import styles from '@/app/site/professionals/professionals.module.css';

export type CardRow = ProfessionalCard & Partial<DirectoryResult>;

/** One professional per row of facts, shared by the server list and the signed-in list. */
export function DirectoryCards({
  list,
  badges,
  firstPage = false,
  action,
}: {
  list: CardRow[];
  badges: ReadonlyMap<string, string>;
  firstPage?: boolean;
  /** Drawn under the card, outside its link. */
  action?: (card: CardRow) => ReactNode;
}) {
  return (
    <ul className={styles.grid} data-testid="professionals-list">
      {list.map((p, i) => (
        <li key={p.id}>
          <PublicDirectoryCard
            card={p}
            href={profilePath(p.slug)}
            badgeLine={badges.get(p.id)}
            priority={i === 0 && firstPage}
          />
          {action?.(p)}
        </li>
      ))}
    </ul>
  );
}
