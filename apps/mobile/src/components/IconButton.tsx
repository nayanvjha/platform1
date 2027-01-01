import { Icon, type IconName, type IconSize } from '@tatva/icons/native';
import type { Ref } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import { color, elevation, radius, size, space } from '@/theme';
import { Badge } from './Display';

export type IconButtonVariant = 'plain' | 'on-image' | 'filled' | 'outline';

/**
 * IconButton (06 §12.8, kit 40.2): one icon in a 44 × 44 target and always a name. Variants:
 * plain, on-image (white circle over a photograph), filled (bronze, the send control) and
 * outline (Stepper buttons). A toggle reports `selected` and switches to the soft bronze fill,
 * so the state is never icon colour alone. `badge` puts a count on the button (bell, cart);
 * the label must carry the count too, e.g. "Notifications, 3 unread".
 */
export function IconButton({
  icon,
  label,
  onPress,
  variant = 'plain',
  iconSize = size.iconLg,
  selected,
  loading = false,
  disabled = false,
  badge,
  badgeCap,
  touch,
  ref,
}: {
  icon: IconName;
  label: string;
  onPress: () => void;
  variant?: IconButtonVariant;
  iconSize?: IconSize;
  selected?: boolean;
  loading?: boolean;
  disabled?: boolean;
  badge?: number;
  /** Above this the badge reads "{cap}+" (cart: 9, D-70-6). */
  badgeCap?: number;
  /** A larger target for one place (48 dp on an Ideas tile). The icon keeps its size. */
  touch?: number;
  ref?: Ref<View>;
}) {
  const filled = variant === 'filled';
  const boxed = filled || variant === 'outline';
  const tint = disabled
    ? color.textDisabled
    : filled
      ? color.textOnAction
      : variant === 'plain' && !selected
        ? color.textSecondary
        : color.textPrimary;
  return (
    <Pressable
      ref={ref}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: disabled || loading, busy: loading, selected }}
      disabled={disabled || loading}
      onPress={onPress}
      // Drawn at 44; touches are taken over 48 unless the place asked for its own size.
      hitSlop={touch ? undefined : space[2]}
      style={({ pressed }) => [
        styles.base,
        touch ? { width: touch, height: touch } : null,
        variant === 'on-image' && styles.onImage,
        filled && styles.filled,
        variant === 'outline' && styles.outline,
        selected && styles.toggled,
        pressed && (filled ? styles.filledPressed : styles.pressed),
        disabled && boxed && styles.boxedDisabled,
      ]}
    >
      {loading ? (
        <ActivityIndicator size="small" color={tint} />
      ) : (
        <Icon name={icon} size={iconSize} color={tint} />
      )}
      {badge ? (
        <View style={styles.badge} pointerEvents="none">
          <Badge count={badge} cap={badgeCap} onIcon />
        </View>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    width: size.iconButton,
    height: size.iconButton,
    borderRadius: radius.round,
    alignItems: 'center',
    justifyContent: 'center',
  },
  onImage: { backgroundColor: color.surfaceRaised, ...elevation.soft },
  filled: { backgroundColor: color.actionPrimary },
  filledPressed: { backgroundColor: color.actionPrimaryPressed },
  outline: {
    backgroundColor: color.surfaceRaised,
    borderWidth: size.hairline,
    borderColor: color.borderDefault,
  },
  toggled: { backgroundColor: color.surfaceSelected },
  // A step darker than the page and a card, so the press shows on both.
  pressed: { backgroundColor: color.bgSunken },
  boxedDisabled: { backgroundColor: color.bgSubtle, borderColor: color.bgSubtle },
  // Up and out from the corner, so the icon under a wide count ("9+") can still be recognised.
  badge: { position: 'absolute', top: -space[4], right: -space[4] },
});
