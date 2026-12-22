import type { ProfessionalCard } from '@tatva/contracts';
import Link from 'next/link';
import { SiteImage } from '@/components/images/SiteImage';
import { SIZES } from '@/components/images/site-image';
import styles from '@/app/site/professionals/professionals.module.css';

/**
 * One professional as the public directory lists them. Without `href` it is the same card drawn for
 * the owner's preview.
 */
export function DirectoryCard({
  card,
  href,
  badgeLine,
  priority = false,
}: {
  card: Pick<
    ProfessionalCard,
    'display_name' | 'primary_category' | 'localities' | 'cover' | 'is_sample'
  >;
  href?: string;
  badgeLine?: string;
  priority?: boolean;
}) {
  const body = (
    <>
      {card.cover ? (
        <SiteImage
          fileId={card.cover.file_id}
          alt={card.cover.alt}
          ratio="landscape"
          sizes={SIZES.third}
          priority={priority}
        />
      ) : (
        <span className={styles.noCover} aria-hidden="true" />
      )}
      <span className="t-title-3">{card.display_name}</span>
      <span className={styles.meta}>
        {card.primary_category.name}
        {card.localities[0] ? ` · ${card.localities[0].name}` : ''}
        {card.is_sample ? ' · Sample' : ''}
      </span>
      {badgeLine ? <span className={styles.meta}>{badgeLine}</span> : null}
    </>
  );
  return href ? (
    <Link href={href} className={styles.card}>
      {body}
    </Link>
  ) : (
    <div className={styles.card}>{body}</div>
  );
}
