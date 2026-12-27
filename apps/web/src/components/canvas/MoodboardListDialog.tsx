'use client';

import type { MoodboardProductList } from '@tatva/contracts';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { itemPath } from '../products/paths';
import { readMoodboardProducts } from './canvas-client';
import styles from './canvas.module.css';
import { PRODUCT_SHEET as W } from './product-sheet-copy';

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

type Row = MoodboardProductList['items'][number];

/** Rows by the room the person gave them; the rest last, under "Other" (the phone's rule). */
export function byRoom(items: readonly Row[]): { room: string; items: Row[] }[] {
  const by = new Map<string, Row[]>();
  for (const p of items) by.set(p.room ?? '', [...(by.get(p.room ?? '') ?? []), p]);
  return [...by.entries()]
    .sort(([a], [b]) => (a === '' ? 1 : b === '' ? -1 : a.localeCompare(b)))
    .map(([room, list]) => ({ room: room || 'Other', items: list }));
}

/**
 * MB-06 (TODO(UX-03): the shared sheet kit replaces this dialog): "What is on this moodboard", the
 * real products by room with the size shown as words and no price. Each opens its own sheet, where an
 * editor changes the size and finish; "Ask the maker" opens the product's own page, where the enquiry is.
 */
export function MoodboardListDialog({
  docId,
  canEdit,
  onOpen,
  onClose,
}: {
  docId: string;
  canEdit: boolean;
  /** Opens the sheet of one product (MB-06 FR-2), where its size and finish are changed. */
  onOpen: (elementId: string) => void;
  onClose: () => void;
}) {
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
            <div data-testid="moodboard-products">
              {byRoom(list.items).map((g) => (
                <section key={g.room} aria-label={g.room}>
                  <h3 className={styles.panelTitle}>
                    {g.room} ({g.items.length})
                  </h3>
                  <ul className={styles.threadList}>
                    {g.items.map((p) => (
                      <li key={p.element_id} className={styles.thread}>
                        <p>{productLine(p)}</p>
                        {p.status === 'active' ? (
                          <button
                            type="button"
                            className={styles.textButton}
                            aria-label={`${canEdit ? W.change : W.view}, ${p.name}`}
                            onClick={() => onOpen(p.element_id)}
                          >
                            {canEdit ? W.change : W.view}
                          </button>
                        ) : null}
                        {p.status === 'active' ? (
                          <Link
                            href={itemPath(p.product_id)}
                            aria-label={`Ask the maker, ${p.name}`}
                          >
                            Ask the maker
                          </Link>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
              <p className={styles.muted}>{list.price_note}</p>
            </div>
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
