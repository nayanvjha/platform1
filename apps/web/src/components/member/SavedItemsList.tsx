'use client';

import { SavedItems, type SavedItem } from '@tatva/contracts';
import { buttonClass } from '@tatva/ui-web';
import { EmptyState } from '@tatva/ui-web/states/EmptyState';
import { ErrorPanel } from '@tatva/ui-web/states/ErrorPanel';
import { HonestyLabel } from '@tatva/ui-web/states/HonestyLabel';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { conceptHref } from '@/components/ideas/IdeasGrid';
import { SiteImage } from '@/components/images/SiteImage';
import { ProductImage } from '@/components/products/ProductCard';
import { itemPath } from '@/components/products/paths';
import { useOnline } from '@/components/ui/useOnline';
import { memberFetch } from '@/lib/member-api';
import { signInFor } from '@/lib/member-shell';
import { ProjectSkeleton } from './ProjectSkeleton';
import styles from './projects.module.css';

/** The phone's words (`saved-items-copy.ts`), so one save never reads two ways. */
export const SAVED_ITEMS = {
  ideas: 'Ideas',
  products: 'Products',
  ideasList: 'Your saved ideas',
  productsList: 'Your saved products',
  count: (n: number, more: boolean) => `${n}${more ? '+' : ''} saved, across your boards`,
  onBoard: (name: string) => `On ${name}`,
  onBoards: (name: string, others: number) =>
    others === 1 ? `On ${name} and 1 more board` : `On ${name} and ${others} more boards`,
  gone: 'No longer on Tatva',
  more: 'Show more',
  loadingMore: 'Loading more',
  loading: 'Loading what you saved',
  failed: 'We could not load your saves',
  failedBody: 'Check your connection and try again. Nothing you saved is lost.',
  emptyIdeas: 'You have not saved any ideas yet',
  emptyProducts: 'You have not saved any products yet',
  emptyBody: 'What you save is kept on your boards and shown here.',
  findIdeas: 'Find ideas',
  findProducts: 'Find products',
} as const;
const C = SAVED_ITEMS;

type Kind = 'idea' | 'product';
type Load =
  | { kind: 'loading' }
  | { kind: 'failed' }
  | { kind: 'ready'; items: readonly SavedItem[]; cursor: string | null };

const read = (kind: Kind, cursor?: string) =>
  memberFetch(
    `/boards/saved?kind=${kind}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`,
    SavedItems,
  );
const where = (i: SavedItem) =>
  i.board_count > 1 ? C.onBoards(i.board.name, i.board_count - 1) : C.onBoard(i.board.name);

/**
 * UX-08 FR-3 (UX-06 FR-1 on the web): Saved's Ideas and Products. Nothing is kept here: both read
 * what is on the member's own boards, once per thing, newest save first. What is no longer on Tatva
 * keeps its words and opens the board it is on, where it can be taken off.
 */
export function SavedItemsList({ kind, canFind }: { kind: Kind; canFind: boolean }) {
  const online = useOnline();
  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  const [more, setMore] = useState<'idle' | 'loading' | 'failed'>('idle');
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let live = true;
    void read(kind).then((r) => {
      if (!live) return;
      if (r.ok) return setLoad({ kind: 'ready', items: r.data.data, cursor: r.data.next_cursor });
      if (r.status === 401)
        return window.location.assign(
          signInFor(`/library?segment=${kind === 'idea' ? 'ideas' : 'products'}`),
        );
      setLoad({ kind: 'failed' });
    });
    return () => {
      live = false;
    };
  }, [kind, tick]);

  if (load.kind === 'loading') return <ProjectSkeleton label={C.loading} />;
  if (load.kind === 'failed')
    return (
      <ErrorPanel
        title={C.failed}
        line={C.failedBody}
        onRetry={() => {
          setLoad({ kind: 'loading' });
          setTick((n) => n + 1);
        }}
      />
    );
  if (load.items.length === 0)
    return (
      <EmptyState
        icon="saved"
        title={kind === 'idea' ? C.emptyIdeas : C.emptyProducts}
        action={
          canFind ? (
            <Link
              href={kind === 'idea' ? '/ideas' : '/products'}
              className={buttonClass('primary', 'md')}
            >
              {kind === 'idea' ? C.findIdeas : C.findProducts}
            </Link>
          ) : undefined
        }
      >
        {C.emptyBody}
      </EmptyState>
    );

  const { items, cursor } = load;
  const showMore = async () => {
    if (!cursor || more === 'loading') return;
    setMore('loading');
    const r = await read(kind, cursor);
    if (!r.ok) return setMore('failed');
    const known = new Set(items.map((i) => i.id));
    setLoad({
      kind: 'ready',
      items: [...items, ...r.data.data.filter((i) => !known.has(i.id))],
      cursor: r.data.next_cursor,
    });
    setMore('idle');
  };
  return (
    <div className={styles.section}>
      <p className={styles.muted} role="status">
        {C.count(items.length, cursor !== null)}
      </p>
      <ul
        className={styles.grid}
        aria-label={kind === 'idea' ? C.ideasList : C.productsList}
        data-testid={`saved-${kind}`}
      >
        {items.map((i) => (
          <Saved key={i.id} item={i} pages={canFind} />
        ))}
      </ul>
      {more === 'failed' ? <p role="alert">{C.failed}</p> : null}
      {cursor ? (
        <p className={styles.nextActions}>
          <button
            type="button"
            className={buttonClass('secondary', 'md')}
            disabled={!online || more === 'loading'}
            onClick={() => void showMore()}
          >
            {more === 'loading' ? C.loadingMore : C.more}
          </button>
        </p>
      ) : null}
    </div>
  );
}

/**
 * One saved thing: its picture, name and who made it, and the board it is on. A licensed photo has
 * no page of its own on the web, so it opens its board, like one that is gone and like every idea
 * while the Ideas pages are off (`pages`).
 */
function Saved({ item: i, pages }: { item: SavedItem; pages: boolean }) {
  const board = `/boards/${encodeURIComponent(i.board.id)}`;
  const concept = i.design?.label === 'ai_concept' ? i.design : null;
  const href = !pages
    ? board
    : i.idea
      ? `/ideas/${encodeURIComponent(i.idea.portfolio_image_id)}`
      : concept
        ? conceptHref(concept.id)
        : i.product
          ? itemPath(i.product.id)
          : board;
  const name = i.product?.name ?? i.design?.title ?? i.snapshot.title ?? 'Saved picture';
  const by =
    i.product?.brand ??
    i.idea?.professional.display_name ??
    i.design?.source_name ??
    i.snapshot.professional_name;
  const image = i.idea?.image ?? i.design?.image ?? null;
  return (
    <li className={styles.small}>
      <Link href={href} prefetch={false} className={`${styles.link} ${styles.small}`}>
        {image ? (
          <SiteImage
            fileId={image.file_id}
            alt={image.alt}
            ratio="landscape"
            sizes="(min-width: 768px) 33vw, 50vw"
            className={styles.cover}
          />
        ) : i.product ? (
          <ProductImage img={i.product.cover} size="card" />
        ) : (
          <span className={styles.blank} aria-hidden="true">
            <span className={styles.letter}>{[...name.trim()][0]?.toLocaleUpperCase()}</span>
          </span>
        )}
        <span className={styles.words}>
          <span className={`t-title-3 ${styles.name}`}>{name}</span>
          {by ? <span className={styles.muted}>{by}</span> : null}
          {i.state === 'unavailable' ? <span className={styles.muted}>{C.gone}</span> : null}
        </span>
      </Link>
      {concept ? <HonestyLabel kind="ai_concept" /> : null}
      <Link href={board} prefetch={false} className={`${styles.muted} ${styles.back}`}>
        {where(i)}
      </Link>
    </li>
  );
}
