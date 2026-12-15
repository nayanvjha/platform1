import { COMMUNITY_PROS, communityProjects, ProfessionalProfile } from '@tatva/contracts';
import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { ProjectCard } from '@/components/discovery/ProjectCard';
import { EmptyState } from '@/components/EmptyState';
import { ErrorState, Skeleton } from '@/components/States';
import { Text } from '@/components/Text';
import { discoveryApi, NO_FILTERS, usePublicRead } from '@/lib/discovery';
import { space } from '@/theme';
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
  if (!read.data) {
    if (read.status === 'failed')
      return (
        <ErrorState
          variant="region"
          title={COMMUNITY.failedTitle}
          message={COMMUNITY.failedBody}
          onRetry={read.retry}
        />
      );
    return (
      <View accessibilityLabel={COMMUNITY.loading} style={styles.list}>
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} preset="card" />
        ))}
      </View>
    );
  }
  const projects = communityProjects(read.data);
  if (projects.length === 0)
    return <EmptyState icon="gallery" title={COMMUNITY.emptyTitle} body={COMMUNITY.emptyBody} />;
  return (
    <View style={styles.list} testID="community-projects">
      <Text variant="title3" accessibilityRole="header">
        {COMMUNITY.projectsHeading}
      </Text>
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

const styles = StyleSheet.create({ list: { gap: space[24] } });
