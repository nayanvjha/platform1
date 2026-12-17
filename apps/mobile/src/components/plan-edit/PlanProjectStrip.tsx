import type { HomeProjectPerson } from '@tatva/contracts';
import { StyleSheet, View } from 'react-native';
import { homeProjectApi } from '@/components/plans/HomeProjectScreen';
import { Text } from '@/components/Text';
import { useLoad } from '@/lib/design';
import { planReviewApi } from '@/lib/plan-review';
import { color, size, space } from '@/theme';
import { PLAN_EDIT } from './copy';

/** Names shown before "and 2 more": the strip stays two lines on a small phone. */
const NAMED = 3;

/** "Owner Ananya, Editor Meera": the people who can change the plan and have joined, by name. */
export function whoCanChange(people: readonly HomeProjectPerson[]): string | null {
  const roles = PLAN_EDIT.projectRole;
  const named = people.flatMap((p) =>
    p.first_name && p.status !== 'invited' && p.role in roles
      ? [`${roles[p.role as keyof typeof roles]} ${p.first_name}`]
      : [],
  );
  if (named.length === 0) return null;
  const shown = named.slice(0, NAMED).join(', ');
  return named.length > NAMED ? `${shown} ${PLAN_EDIT.projectMore(named.length - NAMED)}` : shown;
}

/**
 * 064: whose home this plan is, above the drawing: the project, its city when the brief names one,
 * and who can change it. Each read stands alone; nothing is drawn for a project this person cannot
 * open, and the editor never waits for it.
 */
export function PlanProjectStrip({ projectId }: { projectId: string }) {
  const project = useLoad(() => homeProjectApi.detail(projectId), `plan-strip:${projectId}`);
  const people = useLoad(() => planReviewApi.people(projectId), `plan-strip-people:${projectId}`);
  if (!project.data) return null;
  const place = [project.data.name, project.data.requirements?.city].filter(Boolean).join(', ');
  const who = people.data ? whoCanChange(people.data.people) : null;
  return (
    <View style={styles.strip} accessible testID="plan-edit-project">
      <Text variant="small" tone="secondary">
        {place}
      </Text>
      {who ? (
        <Text variant="small" tone="secondary">
          {who}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  strip: {
    // Edge to edge under the bar, as the page itself is inset.
    marginHorizontal: -size.gutter,
    paddingHorizontal: size.gutter,
    paddingVertical: space[8],
    gap: space[2],
    backgroundColor: color.bgSubtle,
    borderBottomWidth: size.hairline,
    borderBottomColor: color.borderSubtle,
  },
});
