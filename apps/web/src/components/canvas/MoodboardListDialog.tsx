'use client';

import type { MoodboardProductList } from '@tatva/contracts';
import { useEffect, useState } from 'react';
import { readMoodboardProducts } from './canvas-client';
import styles from './canvas.module.css';

const STATUS_WORDS: Record<string, string> = {
  retired: 'No longer available',
  removed: 'No longer available',
};
const tidy = (s: string) => s.replace(/_/g, ' ');

/** The line a product row shows and a screen reader reads. */
export function productLine(p: MoodboardProductList['items'][number]): string {
  return [
    p.maker ? `${p.name} by ${p.maker}` : p.name,
    p.materials.slice(0, 2).map(tidy).join(' and '),
    p.colours.slice(0, 2).map(tidy).join(' and '),
    STATUS_WORDS[p.status] ?? p.size_label ?? '',
  ]
    .filter(Boolean)
    .join(', ');
}

/**
 * MB-06 (TODO(UX-03): the shared sheet kit replaces this dialog): "What is on this moodboard", the
 * real products with the size shown as words and no price. Shown only while
 * `mvx_moodboard_products` is on.
 */
export function MoodboardListDialog({ docId, onClose }: { docId: string; onClose: () => void }) {
  const [list, setList] = useState<MoodboardProductList | 'error' | null>(null);
  useEffect(() => {
    void readMoodboardProducts(docId).then((r) => setList(r.ok ? r.data : 'error'));
  }, [docId]);
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="mb-list-title"
      className={styles.dialog}
      data-testid="moodboard-list-dialog"
      onKeyDown={(e) => e.key === 'Escape' && onClose()}
    >
      <section aria-labelledby="mb-list-title">
        <h2 id="mb-list-title">What is on this moodboard</h2>
        {list === null ? <p className={styles.muted}>Loading products.</p> : null}
        {list === 'error' ? (
          <p className={styles.muted} role="status">
            Products could not load. Try again.
          </p>
        ) : null}
        {list && list !== 'error' ? (
          list.items.length ? (
            <>
              <ul data-testid="moodboard-products">
                {list.items.map((p) => (
                  <li key={p.element_id}>{productLine(p)}</li>
                ))}
              </ul>
              <p className={styles.muted}>{list.price_note}</p>
            </>
          ) : (
            <p className={styles.muted}>No products on this moodboard yet.</p>
          )
        ) : null}
      </section>
      <div className={styles.dialogActions}>
        <button type="button" className={styles.textButton} onClick={onClose}>
          Close
        </button>
      </div>
    </div>
  );
}
