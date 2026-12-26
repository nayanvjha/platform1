import { LOOKS_COPY } from '@tatva/contracts';
import type { Metadata } from 'next';
import Link from 'next/link';
import {
  BandLinks,
  ConceptsGrid,
  ConceptsLink,
  conceptsHref,
  IdeasGrid,
  MemberConceptsGrid,
  ideasHref,
  WEB_IDEAS_COPY as C,
} from '@/components/ideas/IdeasGrid';
import styles from '@/components/ideas/ideas.module.css';
import { LOOKS_PATH } from '@/components/ai-workspace/paths';
import { NotAvailable } from '@/components/states/NotAvailable';
import { NOT_AVAILABLE_COPY } from '@/lib/web-features';
import {
  bandsFrom,
  conceptsOpen,
  ideasOn,
  looksOpen,
  readCities,
  readConcepts,
  readFeed,
  readMemberConcepts,
} from '@/lib/web-ideas';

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
  const cursor = typeof sp.cursor === 'string' ? sp.cursor : undefined;
  const concepts = await conceptsOpen();
  if (concepts && sp.made_with === 'tatva-ai') {
    return sp.from === 'members' ? memberConceptsPage(cursor) : conceptsPage(cursor);
  }
  const [cities, looks] = await Promise.all([readCities(), looksOpen()]);
  const bands = bandsFrom(sp, cities);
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
      {concepts ? <ConceptsLink on={false} /> : null}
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

/** PT-02 FR-6 (D-SMC-16): the same page with "Made with Tatva AI" picked; only labelled concepts. */
async function conceptsPage(cursor: string | undefined) {
  // PT-08 FR-5: members' own come first on the first page, and have their own pages after it.
  const [res, members] = await Promise.all([
    readConcepts(cursor),
    cursor ? null : readMemberConcepts(),
  ]);
  const own = members?.kind === 'ok' && members.data.data.length > 0 ? members.data : null;
  return (
    <article className={styles.page}>
      <header className={styles.head}>
        <h1 className="t-title-1">{C.title}</h1>
        <p>{C.conceptsNote}</p>
      </header>
      <ConceptsLink on />
      {own ? (
        <section aria-labelledby="by-members" className={styles.related}>
          <h2 id="by-members" className="t-title-2">
            {C.conceptsMembers}
          </h2>
          <MemberConceptsGrid concepts={own.data} />
          {own.next_cursor ? (
            <Link href={conceptsHref(own.next_cursor, 'members')} className={styles.link}>
              {C.conceptsMembersMore}
            </Link>
          ) : null}
        </section>
      ) : null}
      {res.kind !== 'ok' ? (
        <p role="status" className={styles.status}>
          {C.failed}
          <a href={conceptsHref(cursor)} className={styles.link}>
            {C.retry}
          </a>
        </p>
      ) : res.data.data.length === 0 ? (
        own ? null : (
          <p role="status" className={styles.status}>
            {C.conceptsEmpty}{' '}
            <Link href="/ideas" className={styles.link}>
              {C.conceptsBack}
            </Link>
          </p>
        )
      ) : (
        <>
          <ConceptsGrid concepts={res.data.data} />
          {res.data.next_cursor ? (
            <Link href={conceptsHref(res.data.next_cursor)} className={styles.link}>
              {C.more}
            </Link>
          ) : null}
        </>
      )}
    </article>
  );
}

/** PT-08 FR-5: the later pages of what members published. */
async function memberConceptsPage(cursor: string | undefined) {
  const res = await readMemberConcepts(cursor);
  const list = res.kind === 'ok' ? res.data : null;
  return (
    <article className={styles.page}>
      <header className={styles.head}>
        <h1 className="t-title-1">{C.conceptsMembers}</h1>
        <p>{C.conceptsNote}</p>
      </header>
      <Link href={conceptsHref()} className={styles.link}>
        {C.conceptsAll}
      </Link>
      {list && list.data.length > 0 ? (
        <>
          <MemberConceptsGrid concepts={list.data} />
          {list.next_cursor ? (
            <Link href={conceptsHref(list.next_cursor, 'members')} className={styles.link}>
              {C.conceptsMembersMore}
            </Link>
          ) : null}
        </>
      ) : (
        <p role="status" className={styles.status}>
          {res.kind === 'failed' ? C.failed : C.conceptsMembersEmpty}
        </p>
      )}
    </article>
  );
}
