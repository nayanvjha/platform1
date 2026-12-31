import Link from 'next/link';
import { SiteImage } from '@/components/images/SiteImage';
import { CARD_SIZES } from './CollectionCard';
import styles from './collections.module.css';

export interface CoverTile {
  /** Below `/collections/`: `rooms/kitchen` or `c/sofas`. */
  path: string;
  title: string;
  count?: number;
}

/** How many covers a section shows before "Show all". */
export const COVERS_SHOWN = 8;

/**
 * Design Library: a section's entries as covers with their names. A long section shows its first
 * eight; the rest open in place, and their pictures load only then (they are lazy).
 */
export function CoverTiles({
  tiles,
  covers,
  what,
}: {
  tiles: readonly CoverTile[];
  covers: ReadonlyMap<string, string | null>;
  /** "collections", "styles": for "Show all 38 collections". */
  what: string;
}) {
  const list = (part: readonly CoverTile[]) => (
    <ul className={styles.covers}>
      {part.map((t) => {
        const cover = covers.get(t.path);
        return (
          <li key={t.path}>
            <Link href={`/collections/${t.path}`} className={styles.cover} prefetch={false}>
              {cover ? (
                <SiteImage fileId={cover} alt="" ratio="landscape" sizes={CARD_SIZES} />
              ) : null}
              <span className={styles.coverTitle}>{t.title}</span>
              {t.count === undefined ? null : (
                <span className={styles.coverCount}>{t.count} designs</span>
              )}
            </Link>
          </li>
        );
      })}
    </ul>
  );
  // One or two more are simply shown: a button for them would cost more than it saves.
  if (tiles.length <= COVERS_SHOWN + 2) return list(tiles);
  return (
    <div>
      {list(tiles.slice(0, COVERS_SHOWN))}
      <details className={styles.rest}>
        <summary>
          Show all {tiles.length} {what}
        </summary>
        {list(tiles.slice(COVERS_SHOWN))}
      </details>
    </div>
  );
}
