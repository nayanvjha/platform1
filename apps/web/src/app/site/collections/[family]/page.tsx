import { TaxonomyKind } from '@tatva/contracts';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { CoverTiles } from '@/components/collections/CoverTiles';
import { ListingBeacon } from '@/components/collections/ViewBeacon';
import styles from '@/components/collections/collections.module.css';
import { siteFeatures } from '@/lib/site-features';
import { siteMetadata } from '@/lib/site-meta';
import { FAMILY_TITLES, readNodeCovers, readTree } from '@/lib/web-collections';

export const dynamic = 'force-dynamic';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ family: string }>;
}): Promise<Metadata> {
  const k = TaxonomyKind.safeParse((await params).family);
  if (!k.success) return {};
  return siteMetadata(
    `/collections/${k.data}`,
    `${FAMILY_TITLES[k.data]} designs and ideas`,
    `${FAMILY_TITLES[k.data]} designs on Tatva.`,
  );
}

/** G-07: a family page: its live nodes as tiles. A family with no live node answers 404. */
export default async function FamilyPage({ params }: { params: Promise<{ family: string }> }) {
  if (!(await siteFeatures()).collections) notFound();
  const k = TaxonomyKind.safeParse((await params).family);
  if (!k.success) notFound();
  const [tree, covers] = await Promise.all([readTree(), readNodeCovers()]);
  const nodes = tree.kind === 'ok' ? tree.data.data.filter((n) => n.kind === k.data) : [];
  if (!nodes.length) notFound();
  return (
    <div className={styles.page}>
      <ListingBeacon kind="family" />
      <nav aria-label="Breadcrumb">
        <ol className={styles.crumbs}>
          <li>
            <Link href="/collections" prefetch={false}>
              Collections
            </Link>
          </li>
          <li>
            <span aria-current="page">{FAMILY_TITLES[k.data]}</span>
          </li>
        </ol>
      </nav>
      <h1 className="t-title-1">{FAMILY_TITLES[k.data]}</h1>
      <CoverTiles
        tiles={nodes.map((n) => ({ path: n.path, title: n.title }))}
        covers={covers}
        what={FAMILY_TITLES[k.data].toLowerCase()}
      />
    </div>
  );
}
