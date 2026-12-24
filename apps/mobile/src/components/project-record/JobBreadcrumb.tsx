import { router } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';
import { Icon } from '@tatva/icons/native';
import { Text } from '@/components/Text';
import { jobWords } from '@/lib/project-words';
import { projectHref } from '@/lib/project-routes';
import { color, size, space } from '@/theme';

/**
 * UX-07 FR-6: "Our flat, then Job with Asha Interiors", so a Job is never taken for the Project it
 * is on. Only the homeowner is told the Project's name (it is their own label), so the professional
 * reads "Job with <homeowner>" alone. Text wraps at large sizes, nothing is cut.
 */
export function JobBreadcrumb({
  owner,
  projectName,
  projectId,
  counterpart,
  onLink,
}: {
  owner: boolean;
  projectName: string | null | undefined;
  /** Null while unknown, or when the member may not open it: the name shows but is not a link. */
  projectId: string | null;
  counterpart: string;
  /** The homeowner may put this job on a project; absent while they may not. */
  onLink?: () => void;
}) {
  const words = jobWords();
  const job = words.with(counterpart);
  return (
    <View style={styles.row} testID="job-breadcrumb">
      {owner && projectName && projectId ? (
        <Pressable
          accessibilityRole="link"
          accessibilityLabel={words.openProject(projectName)}
          onPress={() => router.push(projectHref(projectId))}
          style={styles.link}
          testID="job-breadcrumb-project"
        >
          <Text variant="small" style={styles.linkText}>
            {projectName}
          </Text>
        </Pressable>
      ) : owner && projectName ? (
        <Text variant="small" tone="secondary">
          {projectName}
        </Text>
      ) : owner && projectName === null ? (
        <Text variant="small" tone="secondary" testID="job-unlinked">
          {words.unlinked}
        </Text>
      ) : null}
      {owner && projectName ? (
        <Icon name="chevron-right" size={size.iconSm} color={color.textSecondary} />
      ) : null}
      <Text variant="small" tone="secondary" style={styles.job}>
        {job}
      </Text>
      {owner && projectName === null && onLink ? (
        <Pressable
          accessibilityRole="button"
          onPress={onLink}
          style={[styles.link, styles.add]}
          testID="job-link-project"
        >
          <Text variant="small" style={styles.linkText}>
            {words.link}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: space[4],
    // The page's own padding gives the left edge; a second gutter here indented the line.
    marginBottom: space[8],
  },
  link: { minHeight: size.target, justifyContent: 'center', flexShrink: 1 },
  add: { marginStart: space[8] },
  linkText: { textDecorationLine: 'underline' },
  job: { flexShrink: 1 },
});
