import type { ProfessionalProfile, PublicProjectSummary } from './discovery';

/**
 * SMC-16 (doc 19 S-18 first release, sections 3a.4 and 3a.8): what Community shows, from live data
 * only, shared by the web page and the phone tab. Projects are the published portfolio projects of
 * the newest verified professionals, newest first, at most two each so one firm never fills the
 * section. No counts, ratings or followers (R-4); nothing invented.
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
  profiles: readonly Pick<
    ProfessionalProfile,
    'slug' | 'display_name' | 'business_name' | 'projects'
  >[],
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
