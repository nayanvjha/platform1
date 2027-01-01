import { REFERENCE_COPY } from '@tatva/contracts';
import { ROOM_LABEL } from '@tatva/core';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { designerIdeaPath } from '@/components/ai-workspace/paths';
import { ReportHere } from '@/components/community/ReportHere';
import { IdeaMaker } from '@/components/ideas/IdeaMaker';
import { SaveIdea } from '@/components/ideas/SaveIdea';
import { ShareIdea } from '@/components/ideas/ShareIdea';
import { DeclaredAiLabel } from '@/components/site/DeclaredAiLabel';
import {
  IdeasGrid,
  ideasHref,
  projectAsked,
  WEB_IDEAS_COPY as C,
} from '@/components/ideas/IdeasGrid';
import styles from '@/components/ideas/ideas.module.css';
import { NotAvailable } from '@/components/states/NotAvailable';
import { publicOrigin } from '@/lib/public-api';
import { loadProfile, loadReviews } from '@/lib/public-pages';
import { projectPath } from '@/lib/seo';
import { signedIn } from '@/lib/signed-in';
import { readAppFeatures, siteFeatures } from '@/lib/site-features';
import { NOT_AVAILABLE_COPY } from '@/lib/web-features';
import { ideasOn, readIdea, readRelated } from '@/lib/web-ideas';

export const metadata: Metadata = {
  title: { absolute: 'Idea | Tatva' },
  robots: { index: false, follow: false },
};
export const dynamic = 'force-dynamic';

/**
 * EC-I-10 web idea detail (EC-007; PT-03 FR-4): the photo, what it is, its room and styles, who made
 * it, the three actions (Save, Find professionals, Share) and related ideas. No prices.
 */
export default async function IdeaPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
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
  const { id } = await params;
  const project = projectAsked((await searchParams)?.project);
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const [res, related, features] = await Promise.all([
    readIdea(id),
    readRelated(id),
    siteFeatures(),
  ]);
  if (res.kind !== 'ok') notFound();
  const idea = res.data;
  const slug = idea.professional.slug;
  const [app, member, profile, reviews] = await Promise.all([
    readAppFeatures(),
    signedIn(features),
    loadProfile(slug),
    loadReviews(slug),
  ]);
  const flags = app?.flags;
  // PT-03: the room, then the styles its maker tagged.
  const chips = [
    ...(idea.room_type ? [ROOM_LABEL[idea.room_type]] : []),
    ...idea.styles.map((s) => s.name),
  ];
  const lookOn = flags?.mvx_look_search?.state === 'on';
  // AI-07: the look as a reference for the member's own room (the server checks the rights there).
  const useLook =
    flags?.mvx_ai_references?.state === 'on' &&
    flags.mvx_ai_designer_entry?.state === 'on' &&
    flags.ai_workspace?.state === 'on';
  return (
    <article className={styles.page}>
      <Link href={ideasHref({}, null, false, project)} className={styles.link}>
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
                sharedBoards={features.boardCollab === true}
                concept={features.memberShell && features.journey && features.projectSpine}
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
          <p className={styles.muted}>{C.byAt(idea.professional.display_name, idea.place)}.</p>
          {idea.is_sample ? <p className={`t-small ${styles.sample}`}>{C.sample}</p> : null}
          {chips.length > 0 ? (
            <ul className={styles.chips} aria-label={C.chips}>
              {chips.map((c) => (
                <li key={c}>{c}</li>
              ))}
            </ul>
          ) : null}
          <div className={styles.actions}>
            {lookOn ? (
              <Link href={`/professionals/look?image=${idea.id}`} className={styles.link}>
                Find professionals for this look
              </Link>
            ) : null}
            {/* As on the phone: the project's public page carries the photo and its maker. */}
            <ShareIdea
              words={`${idea.project_title}${idea.source ? ` (${idea.source.label})` : ''} on Tatva`}
              url={`${publicOrigin()}${projectPath(slug, idea.project_id)}`}
            />
          </div>
          <IdeaMaker
            idea={idea}
            profile={profile.kind === 'ok' ? profile.data : null}
            reviews={reviews?.summary ?? null}
          />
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
          <IdeasGrid ideas={related.data.data} project={project} />
        </section>
      ) : null}
    </article>
  );
}
