import { LOOKS_COPY } from '@tatva/contracts';
import type { Metadata } from 'next';
import Link from 'next/link';
import { BandLinks, IdeasGrid, ideasHref, WEB_IDEAS_COPY as C } from '@/components/ideas/IdeasGrid';
import styles from '@/components/ideas/ideas.module.css';
import { LOOKS_PATH } from '@/components/ai-workspace/paths';
import { NotAvailable } from '@/components/states/NotAvailable';
import { NOT_AVAILABLE_COPY } from '@/lib/web-features';
import { bandsFrom, ideasOn, looksOpen, readCities, readFeed } from '@/lib/web-ideas';

/** Not indexed until the founder signs off production (spec EC-I-10). */
export const metadata: Metadata = {
  title: 'Ideas | Tatva',
  robots: { index: false, follow: false },
};
export const dynamic = 'force-dynamic';

/**
 * EC-I-10 web Ideas feed (EC-007): the same published Ideas as the app, server-rendered, with the
 * home type, budget and room size filters as links. No prices or product names on any card.
 */
export default async function IdeasPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  if (!(await ideasOn())) {
    return (
      <NotAvailable
        title={NOT_AVAILABLE_COPY.title}
        code={NOT_AVAILABLE_COPY.code}
        action={<Link href="/">{NOT_AVAILABLE_COPY.action}</Link>}
      >
        {NOT_AVAILABLE_COPY.body}
      </NotAvailable>
    );
  }
  const sp = await searchParams;
  const [cities, looks] = await Promise.all([readCities(), looksOpen()]);
  const bands = bandsFrom(sp, cities);
  const cursor = typeof sp.cursor === 'string' ? sp.cursor : undefined;
  const res = await readFeed(bands, cursor);
  const filtered = Object.keys(bands).length > 0;
  return (
    <article className={styles.page}>
      <header className={styles.head}>
        <h1 className="t-title-1">{C.title}</h1>
        <p>{C.lede}</p>
        {looks ? (
          <p>
            <Link href={LOOKS_PATH} className={styles.link}>
              {LOOKS_COPY.title}
            </Link>
          </p>
        ) : null}
      </header>
      <BandLinks bands={bands} cities={cities} />
      {res.kind !== 'ok' ? (
        <p role="status" className={styles.status}>
          {C.failed}
          {/* The same address again: a plain link, so it works without script. */}
          <a href={ideasHref(bands, cursor)} className={styles.link}>
            {C.retry}
          </a>
        </p>
      ) : res.data.data.length === 0 ? (
        <p role="status" className={styles.status}>
          {C.empty}{' '}
          {filtered ? (
            <Link href="/ideas" className={styles.link}>
              {C.clear}
            </Link>
          ) : null}
        </p>
      ) : (
        <>
          <IdeasGrid ideas={res.data.data} />
          {res.data.next_cursor ? (
            <Link href={ideasHref(bands, res.data.next_cursor)} className={styles.link}>
              {C.more}
            </Link>
          ) : null}
        </>
      )}
    </article>
  );
}
