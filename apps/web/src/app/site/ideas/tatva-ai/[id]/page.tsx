import type { TatvaAiConceptList } from '@tatva/contracts';
import { HonestyLabel } from '@tatva/ui-web/states/HonestyLabel';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ConceptsGrid, conceptsHref, WEB_IDEAS_COPY as C } from '@/components/ideas/IdeasGrid';
import styles from '@/components/ideas/ideas.module.css';
import { NotAvailable } from '@/components/states/NotAvailable';
import { NOT_AVAILABLE_COPY } from '@/lib/web-features';
import { conceptsOpen, ideasOn, readConcept } from '@/lib/web-ideas';

/** What a chat app shows for a shared link: the label goes with the picture (PT-03 step 5). */
export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const robots = { index: false, follow: false };
  const { id } = await params;
  const res =
    /^[0-9a-f-]{36}$/i.test(id) && (await ideasOn()) && (await conceptsOpen())
      ? await readConcept(id)
      : null;
  if (res?.kind !== 'ok' || res.data.label !== 'ai_concept') return { title: C.concepts, robots };
  const { title, image } = res.data;
  const text = { title: `${C.concepts}: ${title}`, description: C.conceptNote };
  return {
    ...text,
    robots,
    openGraph: { ...text, images: [{ url: image.w800 ?? image.display, alt: image.alt }] },
  };
}
export const dynamic = 'force-dynamic';

type Concept = TatvaAiConceptList['data'][number];

/**
 * PT-02 FR-6 (D-SMC-16): one picture made with Tatva AI. It says what it is and names no maker.
 * The route behind it also serves licensed and product photos; those are not found here.
 */
export default async function ConceptPage({ params }: { params: Promise<{ id: string }> }) {
  if (!(await ideasOn()) || !(await conceptsOpen())) {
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
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const res = await readConcept(id);
  if (res.kind !== 'ok' || res.data.label !== 'ai_concept') notFound();
  const d = res.data;
  const more = d.related.flatMap((r): Concept[] =>
    r.kind === 'library_design' && r.design.label === 'ai_concept'
      ? [{ ...r.design, label: r.design.label }]
      : [],
  );
  return (
    <article className={styles.page}>
      <Link href={conceptsHref()} className={styles.link}>
        {C.conceptsAll}
      </Link>
      <section className={styles.detail}>
        {/* eslint-disable-next-line @next/next/no-img-element -- immutable public image route */}
        <img
          src={d.image.w800 ?? d.image.display}
          alt={d.image.alt}
          width={d.image.width ?? undefined}
          height={d.image.height ?? undefined}
          className={styles.detailImage}
        />
        <div className={styles.facts}>
          <h1 className="t-title-1">{d.title}</h1>
          <p className={`t-small ${styles.sample}`} data-testid="idea-source">
            {C.concepts}
          </p>
          {d.summary ? <p>{d.summary}</p> : null}
          <p>
            <HonestyLabel kind="ai_concept" />
          </p>
          <p className="t-small">{C.conceptNote}</p>
          {d.is_seed ? <p className={`t-small ${styles.sample}`}>{C.sample}</p> : null}
        </div>
      </section>
      {more.length > 0 ? (
        <section aria-labelledby="related" className={styles.related}>
          <h2 id="related" className="t-title-2">
            {C.conceptsRelated}
          </h2>
          <ConceptsGrid concepts={more} />
        </section>
      ) : null}
    </article>
  );
}
