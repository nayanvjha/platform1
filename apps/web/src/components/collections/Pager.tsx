import Link from 'next/link';
import styles from './collections.module.css';

/**
 * The numbers a long listing shows: the first, the last, and two either side of this page. 0 stands
 * for a gap. Every page stays reachable by its neighbours, and the sitemap lists every design.
 */
export function pageNumbers(page: number, count: number): number[] {
  const near = Array.from({ length: count }, (_, i) => i + 1).filter(
    (n) => count <= 9 || n === 1 || n === count || Math.abs(n - page) <= 2,
  );
  return near.flatMap((n, i) => (i > 0 && n - near[i - 1]! > 1 ? [0, n] : [n]));
}

/** G-07 task 5: numbered, crawlable pages for unfiltered listings. */
export function Pager({ base, page, count }: { base: string; page: number; count: number }) {
  if (count <= 1) return null;
  return (
    <nav aria-label="Pages">
      <ul className={styles.pager}>
        {pageNumbers(page, count).map((n, i) =>
          n === 0 ? (
            <li key={`gap-${i}`} aria-hidden="true" className={styles.gap}>
              …
            </li>
          ) : (
            <li key={n}>
              <Link
                href={n === 1 ? base : `${base}?page=${n}`}
                aria-current={n === page ? 'page' : undefined}
                prefetch={false}
              >
                {n}
              </Link>
            </li>
          ),
        )}
      </ul>
    </nav>
  );
}
