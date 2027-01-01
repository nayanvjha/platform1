import { COMMUNITY_PROS, communityProjects, ProfessionalProfile } from '@tatva/contracts';
import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { DISCOVER } from '@/components/discovery/copy';
import { ProjectCard } from '@/components/discovery/ProjectCard';
import { EmptyState } from '@/components/EmptyState';
import { Bone, Bones } from '@/components/pro/parts';
import { ErrorState } from '@/components/States';
import { Text } from '@/components/Text';
import { formatTime } from '@/lib/dates';
import { discoveryApi, NO_FILTERS, usePublicRead } from '@/lib/discovery';
import { usePortfolioWords } from '@/lib/portfolio-words';
import { color, radius, space } from '@/theme';
import { COMMUNITY } from './community-tab-copy';

/** One schema for the life of the app: `usePublicRead` reads again whenever its schema changes, so
 * building it inside the component would load the section in an endless loop. */
const PROFILES = ProfessionalProfile.array();

/** The newest verified professionals' profiles, which carry their published projects. One profile
 * that fails is left out; the section only fails when none of them loads. */
async function loadProfiles(): Promise<ProfessionalProfile[]> {
  const pros = (await discoveryApi.list(NO_FILTERS)).data.slice(0, COMMUNITY_PROS);
  const reads = await Promise.allSettled(pros.map((p) => discoveryApi.profile(p.slug)));
  const ok = reads.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []));
  const failed = reads.find((r) => r.status === 'rejected');
  if (ok.length === 0 && failed) throw failed.reason;
  return ok;
}

/** SMC-16 S-18m Projects: published work of verified professionals, as on the web's /community. */
export function CommunityProjects() {
  const read = usePublicRead('community-projects', loadProfiles, PROFILES);
  const w = usePortfolioWords();
  if (!read.data) {
    if (read.status === 'failed')
      return (
        <ErrorState
          variant="region"
          title={w(COMMUNITY.failedTitle)}
          message={COMMUNITY.failedBody}
          onRetry={read.retry}
        />
      );
    return (
      <Bones label={w(COMMUNITY.loading)}>
        <Bone width="70%" height={space[24]} />
        {/* The shape of a project: its photo, then its title and one line. */}
        {[0, 1].map((i) => (
          <View key={i} style={styles.bone} testID="community-project-bone">
            <View style={styles.bonePhoto} />
            <Bone width="60%" height={space[20]} />
            <Bone width="45%" height={space[16]} />
          </View>
        ))}
      </Bones>
    );
  }
  const projects = communityProjects(read.data);
  if (projects.length === 0)
    return (
      <EmptyState icon="gallery" title={w(COMMUNITY.emptyTitle)} body={w(COMMUNITY.emptyBody)} />
    );
  return (
    <View style={styles.list} testID="community-projects">
      <View style={styles.heading}>
        <Text variant="title2" accessibilityRole="header">
          {read.data.some((x) => x.is_sample)
            ? COMMUNITY.projectsWithSamples
            : COMMUNITY.projectsHeading}
        </Text>
        {read.fromCache && read.loadedAt ? (
          <Text variant="caption" tone="tertiary">
            {DISCOVER.lastUpdated(formatTime(read.loadedAt))}
          </Text>
        ) : null}
      </View>
      {projects.map(({ project, pro }) => {
        const name = pro.business_name ?? pro.display_name;
        return (
          <ProjectCard
            key={project.id}
            project={project}
            trade={name}
            by={COMMUNITY.by(name)}
            compact={false}
            onPress={() =>
              router.push(`/professionals/${encodeURIComponent(pro.slug)}/work/${project.id}`)
            }
          />
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  list: { gap: space[32] },
  heading: { gap: space[4] },
  bone: { gap: space[8], paddingBottom: space[16] },
  bonePhoto: {
    width: '100%',
    aspectRatio: 4 / 3,
    borderRadius: radius.img,
    backgroundColor: color.bgSunken,
  },
});
