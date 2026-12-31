import { OUTPUT_LEVEL_LABELS, type CollectionItemCard } from '@tatva/contracts';
import { Icon } from '@tatva/icons/web';
import type { RatioName } from '@tatva/ui-web/types';
import Link from 'next/link';
import { SiteImage } from '@/components/images/SiteImage';
import { designPath } from '@/lib/collections-query';
import { SaveButton } from './SaveButton';
import styles from './collections.module.css';

/** The grid `sizes` for 2, 3 and 4 cards per row. */
export const CARD_SIZES = '(min-width: 1024px) 25vw, (min-width: 768px) 33vw, 50vw';

/** One page of a listing; each page of cards is laid out on its own, so "Show more" moves nothing. */
const PAGE = 24;

/** The nearest ratio token to the picture's own shape (the box is reserved before it loads). */
export function shapeOf(p: NonNullable<CollectionItemCard['picture']>): RatioName {
  const r = p.width / p.height;
  return r < 0.9 ? 'portrait' : r < 1.2 ? 'square' : 'landscape';
}

/**
 * G-07 task 3 (07 section 5): one image, a title of up to two lines, up to two chips, the credit or
 * the "Made with Tatva AI" chip, and a save button. The whole card is one link; save is its own stop.
 * Never a price, a rating or an interstitial. Ratio: portrait on phone grids, landscape (G-01's
 * 3:2, which replaced 4:3) from 768 px; no new ratio token. With the picture's own size
 * (`picture`) the card keeps that shape instead, at every width.
 */
export function CollectionCard({
  item,
  priority = false,
  saveOn,
}: {
  item: CollectionItemCard;
  priority?: boolean;
  saveOn: boolean;
}) {
  return (
    <article className={styles.card} data-testid="collection-card" data-source={item.source}>
      <Link href={designPath(item.id, item.slug)} className={styles.cardLink} prefetch={false}>
        <SiteImage
          fileId={item.file_id}
          alt={item.made_with_ai ? `Made with Tatva AI. ${item.title}` : item.title}
          {...(item.picture
            ? { ratio: shapeOf(item.picture) }
            : { ratio: 'portrait', ratioMd: 'landscape' })}
          rungs={item.picture?.light ? ['w400', 'w800'] : undefined}
          sizes={CARD_SIZES}
          priority={priority}
        />
        <span className={styles.title}>{item.title}</span>
      </Link>
      <div className={styles.foot}>
        <div className={styles.words}>
          {item.chips.length ? (
            <ul className={styles.chips} aria-label="Details">
              {item.chips.map((c) => (
                <li key={c}>{c}</li>
              ))}
            </ul>
          ) : null}
          {item.made_with_ai ? (
            <span className={styles.ai}>
              {/* W1.01: plain words here; the whole card is one link, so no disclosure inside it. */}
              <Icon name="ai" size={16} /> Made with Tatva AI. {OUTPUT_LEVEL_LABELS[1]}
            </span>
          ) : item.credit ? (
            <span className={styles.credit}>{item.credit}</span>
          ) : null}
        </div>
        {saveOn ? (
          <span className={styles.save}>
            <SaveButton itemId={item.id} title={item.title} source={item.source} />
          </span>
        ) : null}
      </div>
    </article>
  );
}

export function CardGrid({
  items,
  saveOn,
  label,
}: {
  items: CollectionItemCard[];
  saveOn: boolean;
  label: string;
}) {
  const cards = (list: CollectionItemCard[], from: number) =>
    list.map((it, i) => (
      <div role="listitem" key={it.id} className={styles.brick}>
        <CollectionCard item={it} priority={from + i < 2} saveOn={saveOn} />
      </div>
    ));
  // Design Library: with every picture's own shape known, the cards stand in columns like a pinboard.
  if (items.length > 0 && items.every((i) => i.picture)) {
    const pages: CollectionItemCard[][] = [];
    for (let i = 0; i < items.length; i += PAGE) pages.push(items.slice(i, i + PAGE));
    return (
      <div role="list" aria-label={label} data-testid="collection-grid" data-layout="columns">
        {pages.map((p, n) => (
          <div role="presentation" key={p[0]!.id} className={styles.columns}>
            {cards(p, n * PAGE)}
          </div>
        ))}
      </div>
    );
  }
  return (
    <ul className={styles.grid} aria-label={label} data-testid="collection-grid">
      {items.map((it, i) => (
        <li key={it.id}>
          <CollectionCard item={it} priority={i < 2} saveOn={saveOn} />
        </li>
      ))}
    </ul>
  );
}
