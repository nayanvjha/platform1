import { REFERENCE_COPY } from '@tatva/contracts';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { designerIdeaPath } from '@/components/ai-workspace/paths';
import { ReportHere } from '@/components/community/ReportHere';
import { SaveIdea } from '@/components/ideas/SaveIdea';
import { DeclaredAiLabel } from '@/components/site/DeclaredAiLabel';
import { IdeasGrid, WEB_IDEAS_COPY as C } from '@/components/ideas/IdeasGrid';
import styles from '@/components/ideas/ideas.module.css';
import { NotAvailable } from '@/components/states/NotAvailable';
import { signedIn } from '@/lib/signed-in';
import { readAppFeatures, siteFeatures } from '@/lib/site-features';
import { NOT_AVAILABLE_COPY } from '@/lib/web-features';
import { ideasOn, readIdea, readRelated } from '@/lib/web-ideas';

export const metadata: Metadata = {
  title: 'Idea | Tatva',
  robots: { index: false, follow: false },
};
export const dynamic = 'force-dynamic';

/** EC-I-10 web idea detail (EC-007): the photo, who made it, and related ideas. No prices. */
export default async function IdeaPage({ params }: { params: Promise<{ id: string }> }) {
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
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const [res, related, features] = await Promise.all([
    readIdea(id),
    readRelated(id),
    siteFeatures(),
  ]);
  if (res.kind !== 'ok') notFound();
  const idea = res.data;
  const flags = (await readAppFeatures())?.flags;
  const member = await signedIn(features);
  const lookOn = flags?.mvx_look_search?.state === 'on';
  // AI-07: the look as a reference for the member's own room (the server checks the rights there).
  const useLook =
    flags?.mvx_ai_references?.state === 'on' &&
    flags.mvx_ai_designer_entry?.state === 'on' &&
    flags.ai_workspace?.state === 'on';
  return (
    <article className={styles.page}>
      <Link href="/ideas" className={styles.link}>
        {C.back}
      </Link>
      <section className={styles.detail}>
        {/* eslint-disable-next-line @next/next/no-img-element -- immutable public image route */}
        <img
          src={idea.image.w800 ?? idea.image.display}
          alt={idea.image.alt}
          width={idea.image.width ?? undefined}
          height={idea.image.height ?? undefined}
          className={styles.detailImage}
        />
        <div className={styles.facts}>
          <div className={styles.heading}>
            <h1 className="t-title-1">{idea.project_title}</h1>
            {features.saveV2 ? (
              <SaveIdea
                ideaId={idea.id}
                title={idea.project_title}
                roomType={idea.room_type}
                sections={features.saveSections === true}
                boardsPage={features.boardCollab === true}
              />
            ) : null}
          </div>
          {useLook ? (
            <p>
              <Link className={styles.link} href={designerIdeaPath(id)}>
                {REFERENCE_COPY.useLook}
              </Link>
            </p>
          ) : null}
          {/* PT-03: the source label says it once; the SMC-07 line only when it is absent. */}
          {idea.source ? (
            <p className={`t-small ${styles.sample}`} data-testid="idea-source">
              {idea.source.label}
            </p>
          ) : (
            <DeclaredAiLabel value={idea.declared_ai} />
          )}
          {idea.caption ? <p>{idea.caption}</p> : null}
          <p className={styles.maker}>
            {C.byAt(idea.professional.display_name, idea.place)}.{' '}
            <Link href={`/professionals/${idea.professional.slug}`} className={styles.link}>
              {C.professional}
            </Link>
          </p>
          {idea.is_sample ? <p className={`t-small ${styles.sample}`}>{C.sample}</p> : null}
          {lookOn ? (
            <p>
              <Link href={`/professionals/look?image=${idea.id}`} className={styles.link}>
                Find professionals for this look
              </Link>
            </p>
          ) : null}
          {/* PT-10: members report the photo here, as on the phone. */}
          {member ? (
            <ReportHere
              target={{ type: 'portfolio_image', id: idea.id }}
              block={{ professional_id: idea.professional.id }}
              name={idea.professional.display_name}
              leaveTo="/ideas"
            />
          ) : null}
        </div>
      </section>
      {related.kind === 'ok' && related.data.data.length > 0 ? (
        <section aria-labelledby="related" className={styles.related}>
          <h2 id="related" className="t-title-2">
            {C.related}
          </h2>
          {related.data.relaxed ? <p className="t-small">{C.relatedRelaxed}</p> : null}
          <IdeasGrid ideas={related.data.data} />
        </section>
      ) : null}
    </article>
  );
}
