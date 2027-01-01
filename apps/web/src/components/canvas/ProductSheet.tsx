'use client';

import { SIZE_LABELS, type CatalogueItemPage } from '@tatva/contracts';
import { scene } from '@tatva/core';
import Link from 'next/link';
import { useEffect, useId, useState } from 'react';
import { itemPath } from '../products/paths';
import { dimensionText, PriceLine, ProductImage, tagWords } from '../products/ProductCard';
import { readProduct } from './canvas-client';
import styles from './canvas.module.css';
import { PRODUCT_SHEET as W } from './product-sheet-copy';

/** The catalogue product an element stands for; null for anything else on the moodboard. */
export const productIdOf = (e: scene.SceneElement | undefined): string | null =>
  e?.type === 'product' && typeof e.props.product_id === 'string' ? e.props.product_id : null;

const text = (v: unknown) => (typeof v === 'string' ? v : null);

/**
 * MB-06 FR-2 and FR-3: the product that was clicked on the moodboard, beside the canvas and not over
 * it, so it can still be moved. Its sizes and finishes are previewed here first; Apply is one change
 * that one Undo takes back. The catalogue holds one set of photos for a product, not one for each
 * finish, so the preview shows the finish by its colour and name.
 */
export function ProductSheet({
  element,
  onApply,
  onClose,
}: {
  element: scene.SceneElement;
  /** Absent for people who may only look, and for a locked item. */
  onApply?: (props: Record<string, unknown>) => void;
  onClose: () => void;
}) {
  const title = useId();
  const productId = productIdOf(element)!;
  const [item, setItem] = useState<CatalogueItemPage | 'gone' | 'failed' | null>(null);
  const [tries, setTries] = useState(0);
  const [pick, setPick] = useState<{ variant?: string; finish?: string }>({});
  const [applied, setApplied] = useState(false);
  useEffect(() => {
    let live = true;
    void readProduct(productId).then((r) => {
      if (live) setItem(r.ok ? r.data : r.code === 'NOT_FOUND' ? 'gone' : 'failed');
    });
    return () => {
      live = false;
    };
  }, [productId, tries]);

  const page = item && typeof item === 'object' ? item : null;
  const was = { variant: text(element.props.variant_id), finish: text(element.props.finish) };
  const variant = page
    ? (page.variants.find((v) => v.id === (pick.variant ?? was.variant)) ?? page.variants[0]!)
    : null;
  // A finish belongs to a size: one the new size does not have falls back to its own first.
  const wanted = pick.finish ?? was.finish;
  const finish =
    variant?.finishes.find((f) => f.label === wanted) ??
    variant?.finishes.find((f) => f.is_default) ??
    variant?.finishes[0];
  const changed =
    (pick.variant != null && pick.variant !== was.variant) ||
    (pick.finish != null && finish?.label !== was.finish);
  const choose = (next: typeof pick) => {
    setApplied(false);
    setPick((p) => ({ ...p, ...next }));
  };
  const apply = () => {
    const props: Record<string, unknown> = { ...element.props, variant_id: variant!.id };
    const line = scene.sizeLine(variant!);
    if (line) props.size_line = line;
    else delete props.size_line;
    if (finish) props.finish = finish.label.slice(0, 60);
    else delete props.finish;
    onApply!(props);
    setPick({});
    setApplied(true);
  };

  return (
    <aside
      className={styles.productSheet}
      aria-labelledby={title}
      data-testid="product-sheet"
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Escape') onClose();
      }}
    >
      <h2 id={title}>{page?.card.name ?? text(element.props.name) ?? W.view}</h2>
      {item === null ? (
        <p className={styles.muted} role="status">
          {W.loading}
        </p>
      ) : null}
      {item === 'failed' ? (
        <p className={styles.muted} role="alert">
          {W.failed}{' '}
          <button
            type="button"
            className={styles.textButton}
            onClick={() => {
              setItem(null);
              setTries((n) => n + 1);
            }}
          >
            {W.retry}
          </button>
        </p>
      ) : null}
      {item === 'gone' ? (
        <p role="status">
          <strong>{W.gone}</strong>. {W.goneHelp}
        </p>
      ) : null}
      {page && variant ? (
        <>
          <ProductImage img={page.gallery[0] ?? page.card.cover} size="card" />
          <p className={styles.muted}>
            {[page.card.brand, tagWords(page.card)].filter(Boolean).join(', ')}
          </p>
          {onApply && page.variants.length > 1 ? (
            <Choice
              legend={W.size}
              items={page.variants.map((v) => ({ value: v.id, label: v.label }))}
              value={variant.id}
              onChange={(v) => choose({ variant: v })}
            />
          ) : null}
          <p data-testid="product-sheet-size">
            {dimensionText({
              min_width_mm: variant.width_mm,
              max_width_mm: variant.width_mm,
              min_depth_mm: variant.depth_mm,
              max_depth_mm: variant.depth_mm,
              min_height_mm: variant.height_mm,
              max_height_mm: variant.height_mm,
            })}
            <br />
            <span className={styles.muted}>{SIZE_LABELS[variant.size_provenance]}</span>
          </p>
          {onApply && variant.finishes.length > 1 ? (
            <Choice
              legend={W.finish}
              items={variant.finishes.map((f) => ({
                value: f.label,
                label: f.label,
                hex: f.swatch_hex,
              }))}
              value={finish?.label ?? null}
              onChange={(v) => choose({ finish: v })}
            />
          ) : null}
          {changed ? (
            <div data-testid="product-sheet-preview">
              <p className={styles.productChosen}>
                {finish ? <Dot hex={finish.swatch_hex} /> : null}
                <strong>
                  {[page.card.name, variant.label, finish?.label].filter(Boolean).join(', ')}
                </strong>
              </p>
              <p className={styles.muted}>{W.preview}</p>
              <button type="button" className={styles.primary} onClick={apply}>
                {W.apply}
              </button>{' '}
              <button type="button" className={styles.textButton} onClick={() => setPick({})}>
                {W.reset}
              </button>
            </div>
          ) : null}
          <p className={styles.muted}>
            <PriceLine />
          </p>
          <p>
            <Link href={itemPath(page.card.id)} aria-label={`${W.ask}, ${page.card.name}`}>
              {W.ask}
            </Link>
          </p>
        </>
      ) : null}
      <p className={styles.muted} role="status">
        {applied && !changed ? W.applied : ''}
      </p>
      <div className={styles.dialogActions}>
        <button type="button" className={styles.textButton} onClick={onClose}>
          {W.close}
        </button>
      </div>
    </aside>
  );
}

const Dot = ({ hex }: { hex: string }) => (
  <span className={styles.chip} style={{ background: hex }} aria-hidden="true" />
);

function Choice({
  legend,
  items,
  value,
  onChange,
}: {
  legend: string;
  items: { value: string; label: string; hex?: string }[];
  value: string | null;
  onChange: (value: string) => void;
}) {
  const name = useId();
  return (
    <fieldset className={styles.productChoice}>
      <legend>{legend}</legend>
      {items.map((i) => (
        <label key={i.value}>
          <input
            type="radio"
            name={name}
            value={i.value}
            checked={i.value === value}
            onChange={() => onChange(i.value)}
          />
          {i.hex ? <Dot hex={i.hex} /> : null}
          {i.label}
        </label>
      ))}
    </fieldset>
  );
}
