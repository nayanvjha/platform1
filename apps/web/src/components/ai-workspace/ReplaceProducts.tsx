'use client';

/*
 * AI-05 FR-2: "Replace with" a listed product, the phone's panel. Choosing one writes its name and
 * material into the words of the change, where they can still be edited; nothing is sent until
 * Preview. The maker's photo is never sent, and the panel says so, because the picture will look
 * similar and not be that product. No price shows.
 */

import {
  OBJECT_EDIT_COPY as C,
  productCategoryOf,
  productWords,
  type CatalogueCard,
} from '@tatva/contracts';
import { useEffect, useId, useState } from 'react';
import { browseProducts } from '@/components/canvas/canvas-client';
import styles from './workspace.module.css';

interface Found {
  /** The search this answers; an older answer is never shown under newer words. */
  at: string;
  cards: CatalogueCard[];
  total: number;
  failed: boolean;
}

const withPage = (cards: CatalogueCard[], more: CatalogueCard[]) => [
  ...cards,
  ...more.filter((m) => !cards.some((c) => c.id === m.id)),
];

export function ReplaceProducts({
  object,
  words,
  online,
  search = false,
  onPick,
}: {
  /** The object being replaced ("sofa"), so the list opens on its own kind; null when marked. */
  object: string | null;
  /** The words of the change as they are now. */
  words: string;
  online: boolean;
  /** Product search is on; without it the server refuses a search, so no box is drawn. */
  search?: boolean;
  onPick: (words: string) => void;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState('');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [attempt, setAttempt] = useState(0);
  const [found, setFound] = useState<Found | null>(null);
  const [picked, setPicked] = useState<{ name: string; line: string } | null>(null);
  // A search looks through everything; only the first list keeps to the object's kind.
  const category = q ? null : productCategoryOf(object);
  const at = `${category ?? ''}|${q}`;

  useEffect(() => {
    if (!open || !online) return;
    let live = true;
    void browseProducts({ q, category: category ?? '' }, page).then((r) => {
      if (!live) return;
      setFound((was) => {
        const before = was?.at === at ? was : null;
        return r.ok
          ? {
              at,
              // A page read again (the list was closed, or the connection came back) adds nothing twice.
              cards: page > 1 && before ? withPage(before.cards, r.data.data) : r.data.data,
              total: r.data.total,
              failed: false,
            }
          : { at, cards: before?.cards ?? [], total: before?.total ?? 0, failed: true };
      });
    });
    return () => {
      live = false;
    };
  }, [open, online, at, q, category, page, attempt]);

  const shown = found?.at === at ? found : null;
  return (
    <div className={styles.fineRow} data-object-products="">
      <p>
        <button
          type="button"
          className={styles.iconButton}
          aria-expanded={open}
          data-object-action="products"
          onClick={() => setOpen((v) => !v)}
        >
          {C.products}
        </button>
      </p>
      <p className={styles.help} role="status">
        {picked && picked.line === words ? C.productPicked(picked.name) : ''}
      </p>
      {open ? (
        <>
          <p className={styles.help}>{C.productsNote}</p>
          {!online ? (
            <p className={styles.help}>{C.productsOffline}</p>
          ) : (
            <>
              {search ? (
                <form
                  role="search"
                  className={styles.row}
                  onSubmit={(e) => {
                    e.preventDefault();
                    setPage(1);
                    setQ(typed.trim());
                  }}
                >
                  <label className={styles.label} htmlFor={`${id}-q`}>
                    {C.productSearch}
                  </label>
                  <input
                    id={`${id}-q`}
                    type="search"
                    className={styles.input}
                    maxLength={60}
                    value={typed}
                    data-object-product-search=""
                    onChange={(e) => setTyped(e.target.value)}
                  />
                  <button type="submit" className={styles.iconButton}>
                    {C.productFind}
                  </button>
                </form>
              ) : null}
              <p className={styles.help} role="status" data-object-products-state="">
                {!shown
                  ? C.productsLoading
                  : !shown.failed && shown.cards.length === 0
                    ? search
                      ? C.productsNone
                      : C.productsNoneHere
                    : ''}
              </p>
              {shown && shown.cards.length > 0 ? (
                <ul className={styles.productRows}>
                  {shown.cards.map((card) => (
                    <li key={card.id}>
                      <button
                        type="button"
                        className={styles.productRow}
                        data-object-product={card.id}
                        onClick={() => {
                          const line = productWords(card);
                          setPicked({ name: card.name, line });
                          setOpen(false);
                          onPick(line);
                        }}
                      >
                        {card.cover ? (
                          // A catalogue photo by its own address; never next/image (hosts vary).
                          // eslint-disable-next-line @next/next/no-img-element
                          <img className={styles.versionThumb} src={card.cover.image.url} alt="" />
                        ) : null}
                        <span className={styles.spineText}>
                          <span>{card.name}</span>
                          <span className={styles.help}>{card.brand}</span>
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : null}
              {shown?.failed ? (
                <p className={styles.error} role="alert">
                  {C.productsFailed}{' '}
                  <button
                    type="button"
                    className={styles.linkButton}
                    onClick={() => setAttempt((n) => n + 1)}
                  >
                    {C.tryAgain}
                  </button>
                </p>
              ) : shown && shown.cards.length < shown.total ? (
                <p>
                  <button
                    type="button"
                    className={styles.linkButton}
                    onClick={() => setPage((n) => n + 1)}
                  >
                    {C.productsMore}
                  </button>
                </p>
              ) : null}
            </>
          )}
        </>
      ) : null}
    </div>
  );
}
