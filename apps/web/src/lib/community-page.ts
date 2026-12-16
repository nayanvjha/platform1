import type { ProfessionalCard, ProfessionalProfile, PublicProjectSummary } from '@tatva/contracts';

/**
 * SMC-16 (doc 19 S-18 first release, section 3a.8): what the public Community page shows, from
 * live data only. Professionals are the newest verified ones (`GET /professionals`); projects are
 * those professionals' published portfolio projects, newest first, at most two each so one firm
 * never fills the section. No counts, ratings or followers (R-4); nothing invented.
 */
export const COMMUNITY_PROS = 6;
export const COMMUNITY_PROJECTS = 8;
export const PER_PRO = 2;

export type CommunitySegment = 'professionals' | 'projects';

/** `?segment=` from a deep link; an unknown or switched-off segment falls back to the default. */
export function communitySegment(raw: unknown): CommunitySegment {
  return raw === 'projects' ? 'projects' : 'professionals';
}

export interface CommunityProject {
  project: PublicProjectSummary;
  pro: Pick<ProfessionalProfile, 'slug' | 'display_name' | 'business_name'>;
}

export function communityProjects(
  profiles: readonly ProfessionalProfile[],
  limit = COMMUNITY_PROJECTS,
): CommunityProject[] {
  const all = profiles.flatMap((pro) =>
    [...pro.projects]
      .sort((a, b) => b.first_published_at.localeCompare(a.first_published_at))
      .slice(0, PER_PRO)
      .map((project) => ({
        project,
        pro: { slug: pro.slug, display_name: pro.display_name, business_name: pro.business_name },
      })),
  );
  return all
    .sort((a, b) => b.project.first_published_at.localeCompare(a.project.first_published_at))
    .slice(0, limit);
}

/** "Interior designer · DLF Phase 5", from the card's own data. */
export function proMeta(
  p: Pick<ProfessionalCard, 'primary_category' | 'localities' | 'is_sample'>,
) {
  return [p.primary_category.name, p.localities[0]?.name, p.is_sample ? 'Sample' : null]
    .filter(Boolean)
    .join(' · ');
}
