import { Icon } from '@tatva/icons/native';
import { Pressable, StyleSheet } from 'react-native';
import { color, size, space } from '@/theme';
import { Text } from '../Text';
import { ANYWHERE } from './copy';

/**
 * The area pill (H-30): the chosen locality, or "Anywhere in Gurugram", opening the area sheet.
 * Disabled offline and while rate limited, with the reason shown by the screen.
 */
export function AreaPill({
  name,
  onPress,
  disabled = false,
}: {
  name: string | null;
  onPress: () => void;
  disabled?: boolean;
}) {
  const label = name ?? ANYWHERE;
  const tint = disabled ? color.textDisabled : color.textPrimary;
  return (
    <Pressable
      hitSlop={space[2]}
      accessibilityRole="button"
      accessibilityLabel={`Area: ${label}. Change area`}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.pill, pressed && styles.pressed, disabled && styles.off]}
    >
      <Icon name="location" size={size.iconSm} color={tint} />
      <Text variant="label" numberOfLines={1} style={[styles.text, { color: tint }]}>
        {label}
      </Text>
      <Icon name="chevron-down" size={size.iconSm} color={tint} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  // Prototype 9 (05c): the area reads as a quiet line with a pin, not a boxed pill.
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: space[4],
    minHeight: size.target,
    minWidth: size.target,
    maxWidth: '100%',
  },
  pressed: { opacity: 0.6 },
  off: { opacity: 0.6 },
  text: { flexShrink: 1 },
});
