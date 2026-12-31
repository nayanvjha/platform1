import type { Metadata } from 'next';
import type { TaxonomyKind } from '@tatva/contracts';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { buttonClass } from '@tatva/ui-web';
import { CardGrid } from '@/components/collections/CollectionCard';
import { CoverTiles } from '@/components/collections/CoverTiles';
import { ListingBeacon } from '@/components/collections/ViewBeacon';
import styles from '@/components/collections/collections.module.css';
import { siteFeatures } from '@/lib/site-features';
import { siteMetadata } from '@/lib/site-meta';
import site from '@/components/site/site.module.css';
import { SEARCH_COPY } from '@/content/site/search';
import { QUERY_MAX } from '@/lib/site-search';
import {
  ALL_DESIGNS,
  FAMILY_TITLES,
  readEditorial,
  readHome,
  readItems,
  readNodeCovers,
  readTree,
} from '@/lib/web-collections';

export const dynamic = 'force-dynamic';

export function generateMetadata(): Metadata {
  return siteMetadata(
    '/collections',
    'Collections: rooms, styles and materials',
    'Designs for rooms, modular spaces and surfaces, by style, colour and material, from verified professionals and licensed sources.',
  );
}

/**
 * G-07 task 2 (07 section 4), Design Library: search, rooms and curated sets as covers, the sections
 * that meet their minimum from `GET /collections/home`, then the first page of the whole library.
 * A section below its minimum is not drawn; nothing is padded.
 */
export default async function CollectionsHomePage() {
  const features = await siteFeatures();
  if (!features.collections) notFound();
  const [home, tree, named, nodeCovers, all] = await Promise.all([
    readHome(),
    readTree(),
    readEditorial(),
    readNodeCovers(),
    readItems(ALL_DESIGNS, 'limit=24'),
  ]);
  const covers = new Map<string, string | null>([
    ...nodeCovers,
    ...(named.kind === 'ok'
      ? named.data.data.map((c) => [`c/${c.slug}`, c.cover_file_id] as const)
      : []),
  ]);
  const nodes = tree.kind === 'ok' ? tree.data.data : [];
  const live = new Set(nodes.map((n) => n.kind));
  // In the titles' own order: rooms first, never the alphabet's.
  const families = (Object.keys(FAMILY_TITLES) as TaxonomyKind[]).filter((k) => live.has(k));
  const rooms = nodes.filter((n) => n.kind === 'rooms');
  // The whole library has its own place at the end, and rooms their own at the top.
  const sections = (home.kind === 'ok' ? home.data.sections : [])
    .filter((s) => !(s.key === 'popular_rooms' && rooms.length))
    .map((s) => ({ ...s, tiles: s.tiles.filter((t) => t.path !== `c/${ALL_DESIGNS}`) }))
    .filter((s) => s.items.length || s.tiles.length);
  const feed = all.kind === 'ok' ? all.data.data : [];
  return (
    <div className={styles.page}>
      <ListingBeacon kind="home" />
      <header className={styles.head}>
        <h1 className="t-title-1">Collections</h1>
        <p className={styles.muted}>
          Designs by room, style, colour and material. Every picture has a recorded source.
        </p>
        {features.editorial ? (
          <form action="/search" method="get" role="search" className={site.searchForm}>
            <label htmlFor="collections-q" className="visually-hidden">
              {SEARCH_COPY.label}
            </label>
            <input
              id="collections-q"
              name="q"
              type="search"
              maxLength={QUERY_MAX}
              placeholder={SEARCH_COPY.placeholder}
              className={site.searchInput}
              autoComplete="off"
            />
            <button type="submit" className={buttonClass('primary', 'md')}>
              {SEARCH_COPY.submit}
            </button>
          </form>
        ) : null}
      </header>
      {families.length ? (
        <nav aria-label="Browse by">
          <ul className={styles.families}>
            {families.map((k) => (
              <li key={k}>
                <Link href={`/collections/${k}`} prefetch={false}>
                  {FAMILY_TITLES[k]}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      ) : null}
      {rooms.length ? (
        <section aria-labelledby="s-rooms" data-section="rooms" className={styles.section}>
          <h2 id="s-rooms" className="t-title-2">
            <Link href="/collections/rooms" prefetch={false}>
              Rooms
            </Link>
          </h2>
          <CoverTiles
            tiles={rooms.map((n) => ({ path: n.path, title: n.title }))}
            covers={covers}
            what="rooms"
          />
        </section>
      ) : null}
      {sections.map((s) => (
        <section
          key={s.key}
          aria-labelledby={`s-${s.key}`}
          data-section={s.key}
          className={styles.section}
        >
          <h2 id={`s-${s.key}`} className="t-title-2">
            {s.href ? (
              <Link href={s.href} prefetch={false}>
                {s.title}
              </Link>
            ) : (
              s.title
            )}
          </h2>
          {s.items.length ? (
            <CardGrid items={s.items} saveOn={features.signIn} label={s.title} />
          ) : null}
          {s.tiles.length ? (
            <CoverTiles
              tiles={s.tiles.map((t) => ({ path: t.path, title: t.title, count: t.item_count }))}
              covers={covers}
              what={s.key === 'collections' ? 'collections' : s.title.toLowerCase()}
            />
          ) : null}
        </section>
      ))}
      {feed.length ? (
        <section aria-labelledby="s-all" data-section="all" className={styles.section}>
          <h2 id="s-all" className="t-title-2">
            <Link href={`/collections/c/${ALL_DESIGNS}`} prefetch={false}>
              All designs
            </Link>
          </h2>
          <CardGrid items={feed} saveOn={features.signIn} label="All designs" />
          <Link
            href={`/collections/c/${ALL_DESIGNS}`}
            prefetch={false}
            className={buttonClass('secondary', 'md')}
          >
            See every design
          </Link>
        </section>
      ) : null}
      {families.length === 0 && sections.length === 0 ? (
        <p data-testid="collections-empty">
          Collections are being prepared. Browse Ideas in the meantime.
        </p>
      ) : null}
    </div>
  );
}
