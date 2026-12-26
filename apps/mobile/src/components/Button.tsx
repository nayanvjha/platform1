import { Icon, type IconName } from '@tatva/icons/native';
import type { Ref } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import { color, radius, size, space, typography } from '@/theme';
import { Text } from './Text';

export type ButtonVariant =
  'primary' | 'secondary' | 'tertiary' | 'destructive' | 'destructive-confirm';

const FILL: Record<ButtonVariant, { bg: string; pressed: string; text: string; border?: string }> =
  {
    primary: {
      bg: color.actionPrimary,
      pressed: color.actionPrimaryPressed,
      text: color.textOnAction,
    },
    secondary: {
      bg: 'transparent',
      pressed: color.surfaceRaised,
      text: color.textPrimary,
      border: color.actionSecondaryBorder,
    },
    tertiary: {
      bg: 'transparent',
      pressed: color.actionTertiaryBgHover,
      text: color.actionTertiaryText,
    },
    destructive: {
      bg: 'transparent',
      pressed: color.destructiveBgSoft,
      text: color.destructiveText,
      border: color.destructiveText,
    },
    'destructive-confirm': {
      bg: color.destructiveBg,
      pressed: color.destructiveBg,
      text: color.textOnAction,
    },
  };

/** The touch height a small button is topped up to (dp). */
const TOUCH = space[48];
const SMALL_SLOP = {
  top: (TOUCH - size.button.sm.height) / 2,
  bottom: (TOUCH - size.button.sm.height) / 2,
};

/**
 * Button (06 §12.7). Sizes sm 40 (hit area 48, above and below), md 48, lg 56. Loading keeps the
 * width and shows a spinner with the present-participle label; disabled shows its reason below.
 */
export function Button({
  label,
  onPress,
  onTouch,
  variant = 'primary',
  size: sz = 'lg',
  icon,
  trailingIcon: TrailingIcon,
  loading = false,
  loadingLabel,
  disabled = false,
  reason,
  fullWidth = true,
  accessibilityLabel,
  accessibilityHint,
  ref,
  testID,
}: {
  label: string;
  onPress: () => void;
  /** The finger is on the button (true) or has left it (false), whether or not it was a press. */
  onTouch?: (down: boolean) => void;
  variant?: ButtonVariant;
  size?: 'sm' | 'md' | 'lg';
  icon?: IconName;
  /** After the label, e.g. external-link on a button that leaves the app. */
  trailingIcon?: IconName;
  loading?: boolean;
  loadingLabel?: string;
  disabled?: boolean;
  /** Why the button is disabled, shown under it when the reason is not obvious. */
  reason?: string;
  fullWidth?: boolean;
  /** When the name says more than the label: "Update Tatva, opens the store". */
  accessibilityLabel?: string;
  accessibilityHint?: string;
  /** For moving focus, e.g. a destructive dialog puts the first focus on Cancel. */
  ref?: Ref<View>;
  testID?: string;
}) {
  const inactive = disabled || loading;
  const fill = FILL[variant];
  const dims = size.button[sz];
  const textColor = disabled ? color.textDisabled : fill.text;
  const labelStyle =
    sz === 'lg'
      ? // The label's own 20 px line cuts the tails of g and p at this size, more so with large text.
        { ...typography.label, fontSize: typography.bodyLg.fontSize, lineHeight: space[24] }
      : sz === 'sm'
        ? { ...typography.label, fontSize: typography.small.fontSize }
        : typography.label;
  return (
    <View style={[styles.wrap, fullWidth && styles.full]}>
      <Pressable
        ref={ref}
        testID={testID}
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel ?? label}
        accessibilityHint={accessibilityHint ?? (disabled ? reason : undefined)}
        accessibilityState={{ disabled: inactive, busy: loading }}
        disabled={inactive}
        onPress={onPress}
        onPressIn={onTouch && (() => onTouch(true))}
        onPressOut={onTouch && (() => onTouch(false))}
        // A sm button is 40 high and at least 48 wide from its padding, so only its height is
        // topped up: two side by side never share a touch area.
        hitSlop={sz === 'sm' ? SMALL_SLOP : undefined}
        style={({ pressed }) => [
          styles.base,
          {
            minHeight: dims.height,
            // A full-width label is centred, so the wide padding only ever made two side by side
            // buttons break their words onto two lines.
            paddingHorizontal: fullWidth ? Math.min(dims.padX, space[12]) : dims.padX,
            backgroundColor: fill.bg,
          },
          fill.border ? { borderWidth: size.hairline, borderColor: fill.border } : null,
          pressed && { backgroundColor: fill.pressed, transform: [{ scale: 0.98 }] },
          disabled && styles.disabled,
        ]}
      >
        <View style={styles.row}>
          {loading ? (
            <ActivityIndicator size="small" color={textColor} />
          ) : icon ? (
            <Icon name={icon} size={size.iconMd} color={textColor} />
          ) : null}
          <Text style={[labelStyle, styles.label, { color: textColor }]}>
            {loading && loadingLabel ? loadingLabel : label}
          </Text>
          {TrailingIcon && !loading ? (
            <Icon name={TrailingIcon} size={size.iconMd} color={textColor} />
          ) : null}
        </View>
      </Pressable>
      {disabled && reason ? (
        <Text variant="caption" tone="tertiary">
          {reason}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: size.buttonGap },
  full: { alignSelf: 'stretch' },
  base: {
    borderRadius: radius.ctl,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: space[8],
  },
  label: { flexShrink: 1, textAlign: 'center' },
  disabled: { backgroundColor: color.bgSubtle, borderColor: color.bgSubtle },
  row: { flexDirection: 'row', alignItems: 'center', gap: size.buttonGap },
});
