import type { UserRole } from '@tatva/contracts';
import { Icon } from '@tatva/icons/native';
import { router } from 'expo-router';
import { Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useFeatures } from '@/lib/features';
import { useLatestProjectLoad } from '@/lib/latest-project';
import { createChoices } from '@/lib/nav-v3';
import { spineOn } from '@/lib/project-spine';
import { color, radius, size, space } from '@/theme';
import { Text } from '../Text';

/**
 * UX-04 FR-1 and FR-6: the intents on Home, from the same `createChoices` the Create sheet uses
 * (UX-02), never a second list. Two columns, the whole tile is the target, at most six, and one
 * whose flow is off is absent, not greyed. Large text (font scale 1.3 and up) stacks them into one
 * column, and no line is cut short: the tile grows with its words (UX-03 phone walk, 21 Dec).
 */
// Android's "1.3" text size reaches the app as a little under 1.3 (phone walk, 21 Dec), so the
// line sits just below it.
export const INTENT_STACK_SCALE = 1.25;

/** Two columns at normal text, one at large text, so nothing is cut with "...". */
export function intentCellWidth(fontScale: number): '50%' | '100%' {
  return fontScale >= INTENT_STACK_SCALE ? '100%' : '50%';
}

export function IntentTiles({ boards, role }: { boards: boolean; role: UserRole }) {
  const features = useFeatures();
  const { fontScale } = useWindowDimensions();
  const cellWidth = intentCellWidth(fontScale);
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
        <View key={c.id} style={[styles.cell, { width: cellWidth }]}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={c.title}
            accessibilityHint={c.body}
            onPress={() => router.push(c.route)}
            style={({ pressed }) => [styles.tile, pressed && styles.pressed]}
          >
            <Icon name={c.icon} size={size.iconMd} color={color.textSecondary} />
            <Text variant="label">{c.title}</Text>
            <Text variant="small" tone="secondary">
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
  cell: { padding: space[4] },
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
