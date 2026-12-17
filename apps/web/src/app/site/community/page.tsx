import { ProfessionalList, type ProfessionalProfile } from '@tatva/contracts';
import { VerifiedMark } from '@tatva/ui-web/smc';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
import { SiteImage } from '@/components/images/SiteImage';
import { SIZES } from '@/components/images/site-image';
import { AiTag, projectSummaryMeta } from '@/components/public/WorkGrid';
import { EmptyState } from '@/components/states/EmptyState';
import {
  COMMUNITY_PROS,
  communityProjects,
  communitySegment,
  proMeta,
  type CommunitySegment,
} from '@/lib/community-page';
import { loadProfile } from '@/lib/public-pages';
import { publicRead } from '@/lib/public-api';
import { profilePath, projectPath } from '@/lib/seo';
import { siteFeatures } from '@/lib/site-features';
import styles from './community.module.css';

export const metadata: Metadata = {
  title: 'Community: verified professionals and their homes | Tatva',
  description: 'Real homes by verified professionals in Gurugram, and the people who made them.',
};

export const dynamic = 'force-dynamic';

/**
 * SMC-16 (doc 19 S-18, first release; section 3a.8): the public Community page, only while
 * `smc_nav_v3` is on (off: the same 404 as any unknown page). Two sections from live data:
 * verified professionals and their published projects. Design questions join with A18, public
 * boards with SMC-20, posts with community waves 2 and 3; until then they are absent, not empty.
 */
export default async function CommunityPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const features = await siteFeatures();
  if (!features.navV3) notFound();
  const segment = communitySegment((await searchParams).segment);
  const res = await publicRead(`/professionals?limit=${COMMUNITY_PROS}`, ProfessionalList);
  if (res.kind === 'failed') throw new Error(`community professionals ${res.status}`);
  const pros = res.kind === 'ok' ? res.data.data : [];
  const reads = await Promise.all(pros.map((p) => loadProfile(p.slug)));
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
          Verified professionals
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
                  <VerifiedMark />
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
        Real homes by verified professionals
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

  const order: Record<CommunitySegment, ReactNode[]> = {
    professionals: [prosSection, projectsSection],
    projects: [projectsSection, prosSection],
  };

  return (
    <div className={styles.page}>
      <header className={styles.hero}>
        <p className={styles.eyebrow}>Tatva community</p>
        <h1 className="t-title-1">Ask, learn and plan with people who build homes</h1>
        <p className={styles.lede}>Homeowners and verified professionals in Gurugram.</p>
        <nav aria-label="Community sections" className={styles.segments}>
          <a
            href="?segment=professionals#professionals"
            aria-current={segment === 'professionals' ? 'true' : undefined}
          >
            Professionals
          </a>
          <a
            href="?segment=projects#projects"
            aria-current={segment === 'projects' ? 'true' : undefined}
          >
            Projects
          </a>
        </nav>
      </header>
      {order[segment]}
    </div>
  );
}
