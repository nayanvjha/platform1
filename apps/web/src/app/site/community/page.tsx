import {
  CityList,
  HomesPage,
  ProfessionalList,
  StyleList,
  type ProfessionalProfile,
} from '@tatva/contracts';
import { VerifiedMark } from '@tatva/ui-web/smc';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
import { FollowingFeed } from '@/components/community/FollowingFeed';
import { HOMES } from '@/components/community/homes-copy';
import { HomesSection } from '@/components/community/HomesSection';
import { MyQuestions } from '@/components/community/Questions';
import { SiteImage } from '@/components/images/SiteImage';
import { SIZES } from '@/components/images/site-image';
import { AiTag, projectSummaryMeta } from '@/components/public/WorkGrid';
import { EmptyState } from '@/components/states/EmptyState';
import { COMMUNITY_PROS, communityProjects, proMeta } from '@/lib/community-page';
import { communityView, homesFilters, homesQuery, type CommunityView } from '@/lib/community-homes';
import { loadProfile } from '@/lib/public-pages';
import { publicRead } from '@/lib/public-api';
import { visitorRead } from '@/lib/signed-in';
import { profilePath, projectPath } from '@/lib/seo';
import { siteFeatures } from '@/lib/site-features';
import styles from './community.module.css';

export const metadata: Metadata = {
  title: { absolute: 'Community: verified professionals and their homes | Tatva' },
  description: 'Real homes by verified professionals in Gurugram, and the people who made them.',
};

export const dynamic = 'force-dynamic';

/**
 * SMC-16 (doc 19 S-18, first release; section 3a.8): the public Community page, only while
 * `smc_nav_v3` is on (off: the same 404 as any unknown page). Two sections from live data:
 * verified professionals and their published projects. Design questions join with A18, public
 * boards with SMC-20, posts with community waves 2 and 3; until then they are absent, not empty.
 *
 * PT-09 (`mvx_community_follows`): Homes takes the place of Projects, with Following beside it and,
 * with `mvx_photo_questions`, My questions. Off, the page is exactly as above.
 */
export default async function CommunityPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const features = await siteFeatures();
  if (!features.navV3) notFound();
  const params = await searchParams;
  const segment = communityView(params.segment, features);
  // The member's own lists are read in their browser; nothing else is read for them.
  if (segment === 'following')
    return (
      <Frame segment={segment} questions={features.photoQuestions === true}>
        <section aria-labelledby="c-following" className={styles.section}>
          <h2 id="c-following" className="t-title-2">
            {HOMES.following}
          </h2>
          <FollowingFeed />
        </section>
      </Frame>
    );
  if (segment === 'questions')
    return (
      <Frame segment={segment} questions>
        <section aria-labelledby="c-questions" className={styles.section}>
          <h2 id="c-questions" className="t-title-2">
            {HOMES.questions}
          </h2>
          <MyQuestions consult={features.consultation === true} />
        </section>
      </Frame>
    );
  const res = await publicRead(`/professionals?limit=${COMMUNITY_PROS}`, ProfessionalList);
  if (res.kind === 'failed') throw new Error(`community professionals ${res.status}`);
  const pros = res.kind === 'ok' ? res.data.data : [];
  const reads = features.communityFollows
    ? []
    : await Promise.all(pros.map((p) => loadProfile(p.slug)));
  const profiles = reads.flatMap((r): ProfessionalProfile[] => (r.kind === 'ok' ? [r.data] : []));
  const projects = communityProjects(profiles);

  const prosSection = (
    <section
      key="professionals"
      id="professionals"
      className={styles.section}
      aria-labelledby="c-pros"
    >
      <div className={styles.sectionHead}>
        <h2 id="c-pros" className="t-title-2">
          {pros.some((p) => p.is_sample) ? 'Professionals' : 'Verified professionals'}
        </h2>
        <Link href="/professionals" className={styles.more}>
          See all professionals
        </Link>
      </div>
      {pros.length === 0 ? (
        <EmptyState icon="people" title="No professionals listed yet">
          Profiles appear here once a professional has passed Tatva&apos;s checks.
        </EmptyState>
      ) : (
        <ul className={styles.grid} data-testid="community-pros">
          {pros.map((p) => (
            <li key={p.id}>
              <Link href={profilePath(p.slug)} className={styles.card}>
                {p.cover ? (
                  <SiteImage
                    fileId={p.cover.file_id}
                    alt={p.cover.alt}
                    ratio="landscape"
                    sizes={SIZES.third}
                  />
                ) : (
                  <span className={styles.noCover} aria-hidden="true" />
                )}
                <span className={styles.name}>
                  <span className="t-title-3">{p.display_name}</span>
                  {p.is_sample ? null : <VerifiedMark />}
                </span>
                <span className={styles.meta}>{proMeta(p)}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );

  const projectsSection = (
    <section key="projects" id="projects" className={styles.section} aria-labelledby="c-projects">
      <h2 id="c-projects" className="t-title-2">
        {profiles.some((x) => x.is_sample)
          ? 'Homes by professionals'
          : 'Real homes by verified professionals'}
      </h2>
      {projects.length === 0 ? (
        <EmptyState icon="gallery" title="No projects published yet">
          Projects appear here when a verified professional publishes their work.
        </EmptyState>
      ) : (
        <ul className={styles.grid} data-testid="community-projects">
          {projects.map(({ project, pro }) => (
            <li key={project.id}>
              <Link href={projectPath(pro.slug, project.id)} className={styles.card}>
                {project.cover ? (
                  <SiteImage
                    fileId={project.cover.file_id}
                    alt={project.cover.alt}
                    ratio="landscape"
                    sizes={SIZES.third}
                  />
                ) : (
                  <span className={styles.noCover} aria-hidden="true" />
                )}
                <span className="t-title-3">{project.title}</span>
                <span className={styles.meta}>
                  {[
                    projectSummaryMeta(project),
                    `by ${pro.business_name ?? pro.display_name}`,
                  ].join(' · ')}
                </span>
                {project.ai_edited ? (
                  <span className={styles.tag}>
                    <AiTag />
                  </span>
                ) : null}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );

  if (features.communityFollows) {
    const filters = homesFilters(params);
    const [homes, cities, looks] = await Promise.all([
      visitorRead(`/community/homes${homesQuery(filters)}`, HomesPage),
      publicRead('/taxonomy/cities', CityList),
      publicRead('/taxonomy/styles', StyleList),
    ]);
    const homesSection = (
      <HomesSection
        key="homes"
        page={homes.kind === 'ok' ? homes.data : null}
        filters={filters}
        cities={cities.kind === 'ok' ? cities.data.data : []}
        looks={looks.kind === 'ok' ? looks.data.data : []}
      />
    );
    return (
      <Frame segment={segment} questions={features.photoQuestions === true}>
        {segment === 'professionals' ? [prosSection, homesSection] : [homesSection, prosSection]}
      </Frame>
    );
  }

  return (
    <Frame segment={segment}>
      {segment === 'projects' ? [projectsSection, prosSection] : [prosSection, projectsSection]}
    </Frame>
  );
}

/** The page's heading and its sections' links. `questions` is set only with PT-09's Homes. */
function Frame({
  segment,
  questions,
  children,
}: {
  segment: CommunityView;
  questions?: boolean;
  children: ReactNode;
}) {
  const current = (v: CommunityView) => (segment === v ? 'true' : undefined);
  return (
    <div className={styles.page}>
      <header className={styles.hero}>
        <p className={styles.eyebrow}>Tatva community</p>
        <h1 className="t-title-1">Ask, learn and plan with people who build homes</h1>
        <p className={styles.lede}>Homeowners and verified professionals in Gurugram.</p>
        <nav aria-label="Community sections" className={styles.segments}>
          {questions === undefined ? (
            <>
              <a
                href="?segment=professionals#professionals"
                aria-current={current('professionals')}
              >
                Professionals
              </a>
              <a href="?segment=projects#projects" aria-current={current('projects')}>
                Projects
              </a>
            </>
          ) : (
            <>
              <Link href="/community" aria-current={current('homes')}>
                {HOMES.homes}
              </Link>
              <Link href="/community?segment=following" aria-current={current('following')}>
                {HOMES.following}
              </Link>
              {questions ? (
                <Link href="/community?segment=questions" aria-current={current('questions')}>
                  {HOMES.questions}
                </Link>
              ) : null}
            </>
          )}
        </nav>
      </header>
      {children}
    </div>
  );
}
