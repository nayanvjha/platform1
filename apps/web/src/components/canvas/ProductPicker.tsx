'use client';

import {
  CATALOGUE_CATEGORY_LABEL,
  CATALOGUE_COLOUR_LABEL,
  CATALOGUE_MATERIAL_LABEL,
  CATALOGUE_ROOM_SHORTCUTS,
  type CanvasImport,
  type CatalogueCard,
} from '@tatva/contracts';
import { useEffect, useState } from 'react';
import { browseProducts } from './canvas-client';
import styles from './canvas.module.css';

const FILTERS: readonly {
  key: string;
  label: string;
  options: readonly (readonly [string, string])[];
}[] = [
  {
    key: 'fits_room',
    label: 'Fits this room',
    options: CATALOGUE_ROOM_SHORTCUTS.map((r) => [r.id, r.label]),
  },
  { key: 'category', label: 'Type', options: Object.entries(CATALOGUE_CATEGORY_LABEL) },
  { key: 'material', label: 'Material', options: Object.entries(CATALOGUE_MATERIAL_LABEL) },
  { key: 'colour', label: 'Colour', options: Object.entries(CATALOGUE_COLOUR_LABEL) },
  { key: 'in_city', label: 'Where', options: [['gurugram', 'Available in Gurugram']] },
];

/** MB-06: the products of the Add panel, with the same filters as the phone and no price. */
export function ProductPicker({
  where,
  onPick,
}: {
  where: () => { x: number; y: number };
  onPick: (body: CanvasImport, name: string) => void;
}) {
  const [q, setQ] = useState<Record<string, string>>({});
  const [page, setPage] = useState(1);
  const [got, setGot] = useState<{ cards: CatalogueCard[]; total: number } | 'failed' | null>(null);
  useEffect(() => {
    let live = true;
    void browseProducts(q, page).then((r) => {
      if (!live) return;
      setGot((was) =>
        !r.ok
          ? 'failed'
          : {
              cards:
                page > 1 && was && was !== 'failed' ? [...was.cards, ...r.data.data] : r.data.data,
              total: r.data.total,
            },
      );
    });
    return () => {
      live = false;
    };
  }, [q, page]);
  return (
    <div data-testid="product-picker">
      <div className={styles.fields}>
        {FILTERS.map((f) => (
          <label key={f.key}>
            {f.label}{' '}
            <select
              value={q[f.key] ?? ''}
              onChange={(e) => {
                setPage(1);
                setGot(null);
                setQ({ ...q, [f.key]: e.target.value });
              }}
            >
              <option value="">Any</option>
              {f.options.map(([v, label]) => (
                <option key={v} value={v}>
                  {label}
                </option>
              ))}
            </select>
          </label>
        ))}
      </div>
      <p className={styles.muted} role="status">
        {got === null
          ? 'Loading products.'
          : got === 'failed'
            ? 'Products could not load. Try again.'
            : got.cards.length
              ? 'Price not shown on Tatva yet'
              : 'No products match. Try fewer filters.'}
      </p>
      {got && got !== 'failed' ? (
        <>
          <ul className={styles.importGrid}>
            {got.cards.map((c) => (
              <li key={c.id}>
                <button
                  type="button"
                  className={styles.importItem}
                  data-source="catalogue_product"
                  onClick={() =>
                    onPick({ source: 'catalogue_product', product_id: c.id, ...where() }, c.name)
                  }
                >
                  {c.cover ? (
                    // eslint-disable-next-line @next/next/no-img-element -- a short-lived catalogue address, already at thumbnail size
                    <img src={c.cover.image.url} alt="" className={styles.importThumb} />
                  ) : null}
                  <span>{c.name}</span>
                  <span className={styles.muted}>{c.brand}</span>
                </button>
              </li>
            ))}
          </ul>
          {got.cards.length < got.total ? (
            <button type="button" className={styles.textButton} onClick={() => setPage(page + 1)}>
              Show more
            </button>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
