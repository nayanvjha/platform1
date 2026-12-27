import type { DirectoryCard as DirectoryResult, ProfessionalCard } from '@tatva/contracts';
import Link from 'next/link';
import { SiteImage } from '@/components/images/SiteImage';
import { SIZES } from '@/components/images/site-image';
import { replyTime } from '@/components/consultation/consultation-copy';
import { priceLine, ratingLine } from '@/lib/directory-filters';
import styles from '@/app/site/professionals/professionals.module.css';

/**
 * One professional as the public directory lists them. Without `href` it is the same card drawn for
 * the owner's preview. The rating, price and reason lines show when the directory answer has them;
 * the reply time (HZ-06 FR-5) only when the server measured one from 10 or more first replies.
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
  > &
    Partial<Pick<ProfessionalCard, 'first_reply_median_s'>> &
    Partial<
      Pick<
        DirectoryResult,
        'rating_avg' | 'review_count' | 'price_from_paise' | 'price_basis' | 'why'
      >
    >;
  href?: string;
  badgeLine?: string;
  priority?: boolean;
}) {
  const rating = ratingLine(card);
  const replies = replyTime(card.first_reply_median_s ?? null);
  const price =
    card.price_from_paise === undefined
      ? null
      : priceLine({
          price_from_paise: card.price_from_paise,
          price_basis: card.price_basis ?? null,
        });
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
      {rating ? <span className={styles.meta}>{rating}</span> : null}
      {replies ? <span className={styles.meta}>{replies}</span> : null}
      {price ? <span className={styles.meta}>{price}</span> : null}
      {card.why?.length ? (
        <span className={styles.why}>Why you see this: {card.why.join(', ')}</span>
      ) : null}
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
