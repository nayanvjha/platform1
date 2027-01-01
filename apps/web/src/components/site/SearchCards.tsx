import Link from 'next/link';
import { SEARCH_COPY as C } from '@/content/site/search';
import type { SearchHit } from '@/lib/site-search';
import styles from './search-cards.module.css';

/** Designs and products are chosen by eye, so each result shows its picture above its name. */
export function SearchCards({ hits }: { hits: readonly SearchHit[] }) {
  return (
    <ul className={styles.grid}>
      {hits.map((h) => (
        <li key={h.id}>
          <Link href={h.href} className={styles.card} prefetch={false}>
            {h.picture ? (
              // eslint-disable-next-line @next/next/no-img-element -- public or short-lived signed image link
              <img
                src={h.picture.src}
                alt={h.picture.alt}
                loading="lazy"
                className={styles.image}
              />
            ) : (
              <span className={`${styles.image} ${styles.none}`}>{C.noPicture}</span>
            )}
            <span className={styles.name}>{h.title}</span>
            <span className={styles.meta}>
              {h.meta}
              {h.sample ? ` · ${C.sample}` : ''}
            </span>
            {h.picture?.credit ? <span className={styles.meta}>{h.picture.credit}</span> : null}
          </Link>
        </li>
      ))}
    </ul>
  );
}
