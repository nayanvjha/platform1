import type { UserRole } from '@tatva/contracts';
import { Icon } from '@tatva/icons/native';
import { router } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';
import { useFeatures } from '@/lib/features';
import { useLatestProjectLoad } from '@/lib/latest-project';
import { createChoices } from '@/lib/nav-v3';
import { spineOn } from '@/lib/project-spine';
import { color, radius, size, space } from '@/theme';
import { Text } from '../Text';

/**
 * UX-04 FR-1 and FR-6: the intents on Home, from the same `createChoices` the Create sheet uses
 * (UX-02), never a second list. Two columns, the whole tile is the target, at most six, and one
 * whose flow is off is absent, not greyed. Large text stacks them into one column through the
 * tile's own minimum height and wrapping text.
 */
export function IntentTiles({ boards, role }: { boards: boolean; role: UserRole }) {
  const features = useFeatures();
  const projectsOn = spineOn(features);
  const { latest } = useLatestProjectLoad(role === 'homeowner' && projectsOn);
  const choices = createChoices(features, boards, role, {
    latestProject: latest,
    projectsOn,
  }).slice(0, 6);
  if (choices.length === 0) return null;
  return (
    <View style={styles.grid} accessibilityRole="list" testID="intent-tiles">
      {choices.map((c) => (
        <View key={c.id} style={styles.cell}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={c.title}
            accessibilityHint={c.body}
            onPress={() => router.push(c.route)}
            style={({ pressed }) => [styles.tile, pressed && styles.pressed]}
          >
            <Icon name={c.icon} size={size.iconMd} color={color.textSecondary} />
            <Text variant="label" numberOfLines={3}>
              {c.title}
            </Text>
            <Text variant="small" tone="secondary" numberOfLines={3}>
              {c.body}
            </Text>
          </Pressable>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -space[4] },
  cell: { width: '50%', padding: space[4] },
  tile: {
    flex: 1,
    minHeight: size.target * 2,
    gap: space[4],
    padding: space[12],
    borderRadius: radius.tile,
    borderWidth: size.hairline,
    borderColor: color.borderSubtle,
    backgroundColor: color.surfaceCard,
  },
  pressed: { backgroundColor: color.surfaceRaised },
});
