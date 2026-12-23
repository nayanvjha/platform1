import { router } from 'expo-router';
import { Icon } from '@tatva/icons/native';
import { Pressable, StyleSheet, View } from 'react-native';
import { track } from '@/lib/analytics';
import { useStudioEnabled } from '@/lib/studio';
import { useReducedMotion } from '@/lib/use-reduced-motion';
import { color, size, space } from '@/theme';
import { Text } from '../Text';
import { STUDIO } from './copy';

/**
 * The Design Studio entry on the Canvas tab (28-DESIGN-STUDIO doc 08, DS-01): a ruled row
 * with a quiet eyebrow, the serif title and one line of body; the whole row is one button. Drawn only
 * while `GET /studio/status` answers on, so nothing shows before the answer or on a failed read.
 * It sits under the hero on both Canvas layouts: the Ideas feed (C-01) and Boards only (B-01, D-TC-04).
 */
export function StudioEntry({ screen = 'C-01' }: { screen?: 'C-01' | 'B-01' } = {}) {
  const enabled = useStudioEnabled();
  const reduce = useReducedMotion();
  if (!enabled) return null;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={STUDIO.entryLabel}
      accessibilityHint={STUDIO.entryBody}
      testID="studio-entry"
      onPress={() => {
        track('studio_opened', { from: 'canvas' }, screen);
        router.push('/studio');
      }}
      style={({ pressed }) => [
        styles.card,
        // The Ideas feed runs edge to edge; the boards pages already have the page's own margin.
        screen === 'C-01' && styles.gutter,
        pressed && !reduce && styles.pressed,
      ]}
    >
      <View style={styles.texts}>
        <Text variant="eyebrow" tone="tertiary">
          {STUDIO.entryEyebrow}
        </Text>
        <Text variant="title2">{STUDIO.title}</Text>
        <Text variant="small" tone="secondary">
          {STUDIO.entryBody}
        </Text>
      </View>
      <Icon name="chevron-right" size={size.iconMd} color={color.textSecondary} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[12],
    paddingVertical: space[16],
    borderTopWidth: size.hairline,
    borderBottomWidth: size.hairline,
    borderColor: color.borderSubtle,
  },
  gutter: { marginHorizontal: size.gutter },
  pressed: { transform: [{ scale: 0.98 }], backgroundColor: color.bgSubtle },
  texts: { flex: 1, minWidth: 0, gap: space[4] },
});
