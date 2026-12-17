import type { ProfessionalCard } from '@tatva/contracts';

// SMC-16: the rules for what Community shows live in contracts, shared with the phone tab.
export {
  COMMUNITY_PROS,
  communityProjects,
  communitySegment,
  PER_PRO,
  type CommunitySegment,
} from '@tatva/contracts';

/** "Interior designer · DLF Phase 5", from the card's own data. */
export function proMeta(
  p: Pick<ProfessionalCard, 'primary_category' | 'localities' | 'is_sample'>,
) {
  return [p.primary_category.name, p.localities[0]?.name, p.is_sample ? 'Sample' : null]
    .filter(Boolean)
    .join(' · ');
}
