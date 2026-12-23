'use client';

import {
  SIZE_LABEL_CONFIRMED,
  SIZE_LABEL_SAMPLE,
  type MoodboardProductList,
} from '@tatva/contracts';
import { scene } from '@tatva/core';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { itemPath } from '../products/paths';
import { readMoodboardProducts, readProduct } from './canvas-client';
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
 * real products by room with the size shown as words and no price. An editor may change the size of
 * one (a single undo step); "Ask the maker" opens the product's own page, where the enquiry is.
 */
export function MoodboardListDialog({
  docId,
  onSize,
  onClose,
}: {
  docId: string;
  /** Absent for people who may only look. */
  onSize?: (elementId: string, variantId: string, sizeLine: string | null) => void;
  onClose: () => void;
}) {
  const [list, setList] = useState<MoodboardProductList | 'error' | null>(null);
  const [note, setNote] = useState('');
  useEffect(() => {
    void readMoodboardProducts(docId).then((r) => setList(r.ok ? r.data : 'error'));
  }, [docId]);
  const size = async (p: Row, variantId: string) => {
    const r = await readProduct(p.product_id);
    const v = r.ok ? r.data.variants.find((x) => x.id === variantId) : undefined;
    if (!v) return setNote('The size could not be changed. Try again.');
    onSize?.(p.element_id, v.id, scene.sizeLine(v));
    setNote(`${p.name} is now ${v.label}. Undo takes it back.`);
    setList((l) =>
      l && l !== 'error'
        ? {
            ...l,
            items: l.items.map((x) =>
              x.element_id === p.element_id
                ? {
                    ...x,
                    variant_id: v.id,
                    size_provenance:
                      v.size_provenance === 'manufacturer_confirmed'
                        ? 'manufacturer_confirmed'
                        : 'demo_template',
                    size_label:
                      v.size_provenance === 'manufacturer_confirmed'
                        ? SIZE_LABEL_CONFIRMED
                        : SIZE_LABEL_SAMPLE,
                  }
                : x,
            ),
          }
        : l,
    );
  };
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
                        {onSize && p.status === 'active' && p.variants.length > 1 ? (
                          <label>
                            Size of {p.name}{' '}
                            <select
                              value={p.variant_id ?? p.variants[0]!.id}
                              onChange={(e) => void size(p, e.target.value)}
                            >
                              {p.variants.map((v) => (
                                <option key={v.id} value={v.id}>
                                  {v.label}
                                </option>
                              ))}
                            </select>
                          </label>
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
        <p className={styles.muted} role="status">
          {note}
        </p>
      </section>
      <div className={styles.dialogActions}>
        <button type="button" className={styles.textButton} onClick={onClose}>
          Close
        </button>
      </div>
    </div>
  );
}
