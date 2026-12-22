import type { DirectoryCard, ProfessionalCard } from '@tatva/contracts';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { SiteImage } from '@/components/images/SiteImage';
import { SIZES } from '@/components/images/site-image';
import { priceLine, ratingLine } from '@/lib/directory-filters';
import { profilePath } from '@/lib/seo';
import styles from '@/app/site/professionals/professionals.module.css';

export type CardRow = ProfessionalCard & Partial<DirectoryCard>;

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
      {list.map((p, i) => {
        const price =
          p.price_from_paise !== undefined
            ? priceLine({
                price_from_paise: p.price_from_paise,
                price_basis: p.price_basis ?? null,
              })
            : null;
        return (
          <li key={p.id}>
            <Link href={profilePath(p.slug)} className={styles.card}>
              {p.cover ? (
                <SiteImage
                  fileId={p.cover.file_id}
                  alt={p.cover.alt}
                  ratio="landscape"
                  sizes={SIZES.third}
                  priority={i === 0 && firstPage}
                />
              ) : (
                <span className={styles.noCover} aria-hidden="true" />
              )}
              <span className="t-title-3">{p.display_name}</span>
              <span className={styles.meta}>
                {p.primary_category.name}
                {p.localities[0] ? ` · ${p.localities[0].name}` : ''}
                {p.is_sample ? ' · Sample' : ''}
              </span>
              {badges.get(p.id) ? <span className={styles.meta}>{badges.get(p.id)}</span> : null}
              {ratingLine(p) ? <span className={styles.meta}>{ratingLine(p)}</span> : null}
              {price ? <span className={styles.meta}>{price}</span> : null}
              {p.why?.length ? (
                <span className={styles.why}>Why you see this: {p.why.join(', ')}</span>
              ) : null}
            </Link>
            {action?.(p)}
          </li>
        );
      })}
    </ul>
  );
}
