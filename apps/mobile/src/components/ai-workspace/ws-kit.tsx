/*
 * 05-DESIGN-SYSTEM.md section 9 on the phone: the small themed controls every workspace screen in
 * 02-SCREEN-SPECS.md uses (sections 1 to 4). They read `workspaceColor`, which since D-UX-01b (21 Dec 2026)
 * equals the app's semantic roles: the forest-green identity (D-ARD-03) is retired. Gold is never
 * text; selected states also change weight and add a check mark (gold rule 4).
 */

import { Icon, type IconName } from '@tatva/icons/native';
import { createContext, useContext, type ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View, type ViewStyle } from 'react-native';
import { Text } from '@/components/Text';
import { radius, size, space, type typography } from '@/theme';
import { workspaceColor as c } from '@/theme/workspace';

type TextRole = keyof typeof typography;

/** Workspace text: a type role and a workspace text colour. */
export function WsText({
  children,
  variant = 'body',
  tone = 'primary',
  live,
  header,
  testID,
  numberOfLines,
  ownStop = live,
}: {
  children: ReactNode;
  variant?: TextRole;
  tone?: 'primary' | 'secondary' | 'tertiary' | 'danger' | 'onInverse';
  live?: boolean;
  header?: boolean;
  testID?: string;
  numberOfLines?: number;
  /**
   * A stop of its own for a screen reader. Inside a page or card that is itself one stop, TalkBack
   * passes over a plain line. On for news (`live`); ask for it on a line nobody may miss.
   */
  ownStop?: boolean;
}) {
  const colour = {
    primary: c.textPrimary,
    secondary: c.textSecondary,
    tertiary: c.textTertiary,
    danger: c.dangerText,
    onInverse: c.textOnInverse,
  }[tone];
  return (
    <Text
      variant={variant}
      style={{ color: colour }}
      accessibilityLiveRegion={live ? 'polite' : undefined}
      accessibilityRole={header ? 'header' : undefined}
      accessible={ownStop || undefined}
      testID={testID}
      numberOfLines={numberOfLines}
    >
      {children}
    </Text>
  );
}

const InMenu = createContext(false);

/**
 * UX w3: a quiet list of actions. Every `WsButton` inside is drawn as a full-width row with a
 * hairline above it instead of its own outlined box; what the buttons do and say is unchanged.
 */
export function WsMenu({
  children,
  label,
  testID,
}: {
  children: ReactNode;
  label?: string;
  testID?: string;
}) {
  return (
    <InMenu.Provider value>
      <View accessibilityLabel={label} testID={testID}>
        {children}
      </View>
    </InMenu.Provider>
  );
}

/** Workspace button: primary (ink, 05c), secondary (outline on ivory) or tertiary. */
export function WsButton({
  label,
  onPress,
  variant = 'primary',
  disabled = false,
  busy = false,
  icon,
  small = false,
  hint,
  testID,
  accessibilityLabel,
  expanded,
  grow = false,
}: {
  label: string;
  onPress: () => void;
  variant?: 'primary' | 'secondary' | 'tertiary';
  disabled?: boolean;
  busy?: boolean;
  icon?: IconName;
  small?: boolean;
  /** Read after the label (the reason under a disabled Generate, for example). */
  hint?: string;
  testID?: string;
  accessibilityLabel?: string;
  /** RR-4: a button that opens or closes a row (the result row's More). */
  expanded?: boolean;
  /** Shares the free width of its row with the buttons beside it. */
  grow?: boolean;
}) {
  const inMenu = useContext(InMenu);
  const primary = variant === 'primary' && !inMenu;
  const fg = disabled ? c.textDisabled : primary ? c.textOnAction : c.textPrimary;
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityHint={hint}
      accessibilityState={{
        disabled: disabled || busy,
        busy,
        ...(expanded !== undefined ? { expanded } : {}),
      }}
      // Disabled stays focusable so the reason can be read (screen spec 3.8).
      disabled={disabled || busy}
      onPress={onPress}
      style={({ pressed }) => [
        k.button,
        small ? k.buttonSmall : k.buttonLarge,
        grow && k.grow,
        primary && { backgroundColor: disabled ? c.bgSunken : c.actionPrimary },
        variant === 'secondary' &&
          !inMenu && {
            borderWidth: size.hairline,
            borderColor: c.actionSecondaryBorder,
          },
        inMenu && k.menuRow,
        pressed && !disabled && { opacity: 0.85 },
      ]}
    >
      {busy ? <ActivityIndicator size="small" color={fg} /> : null}
      {icon && !busy ? <Icon name={icon} size={size.iconSm} color={fg} /> : null}
      <Text variant="label" style={{ color: fg }}>
        {label}
      </Text>
      {inMenu && expanded !== undefined ? (
        <Icon name={expanded ? 'chevron-up' : 'chevron-down'} size={size.iconSm} color={fg} />
      ) : null}
    </Pressable>
  );
}

/** A section of the settings sheet: eyebrow header, optional count, body. */
export function WsSection({
  title,
  aside,
  children,
}: {
  title: string;
  aside?: ReactNode;
  children: ReactNode;
}) {
  return (
    <View style={k.section}>
      <View style={k.sectionHead}>
        <WsText variant="eyebrow" tone="secondary" header>
          {title}
        </WsText>
        {aside}
      </View>
      {children}
    </View>
  );
}

export interface ChipOption<T extends string> {
  value: T;
  label: string;
  /** RR-8: what a screen reader says when the label is short ("N" reads "North"). */
  a11y?: string;
}

/** A single choice chip group (`radiogroup`); wraps. */
export function WsChips<T extends string>({
  label,
  options,
  value,
  onChange,
  disabled = false,
  testID,
}: {
  label: string;
  options: readonly ChipOption<T>[];
  value: T;
  onChange: (v: T) => void;
  disabled?: boolean;
  testID?: string;
}) {
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label} style={k.chips} testID={testID}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable
            key={o.value}
            accessibilityRole="radio"
            accessibilityLabel={o.a11y ?? o.label}
            accessibilityState={{ checked: on, disabled }}
            onPress={disabled ? undefined : () => onChange(o.value)}
            style={[k.chip, on && k.chipOn, disabled && k.chipOff]}
          >
            {on ? <Icon name="check" size={size.iconSm} color={c.selectedText} /> : null}
            <Text
              variant="label"
              style={{ color: disabled ? c.textDisabled : on ? c.selectedText : c.textPrimary }}
            >
              {o.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** Two or three equal segments in a pill track (What stays, Camera mode). */
export function WsSegmented<T extends string>({
  label,
  options,
  value,
  onChange,
  disabled = false,
}: {
  label: string;
  options: readonly ChipOption<T>[];
  value: T;
  onChange: (v: T) => void;
  disabled?: boolean;
}) {
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label} style={k.track}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable
            key={o.value}
            accessibilityRole="radio"
            accessibilityLabel={o.label}
            accessibilityState={{ checked: on, disabled }}
            onPress={disabled ? undefined : () => onChange(o.value)}
            style={[k.segment, on && k.segmentOn]}
          >
            <Text
              variant="label"
              style={{ color: disabled ? c.textDisabled : on ? c.selectedText : c.textPrimary }}
            >
              {o.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** A calm note on the workspace ground (not set up, paused, limit, refresh stopped). */
export function WsNote({
  title,
  body,
  tone = 'neutral',
  action,
  testID,
}: {
  title: string;
  body?: string | null;
  tone?: 'neutral' | 'danger';
  action?: ReactNode;
  testID?: string;
}) {
  const style: ViewStyle = {
    backgroundColor: tone === 'danger' ? c.dangerBg : c.surfaceCard,
    borderColor: tone === 'danger' ? c.dangerText : c.borderSubtle,
  };
  return (
    <View
      style={[k.note, style]}
      accessibilityRole={tone === 'danger' ? 'alert' : 'summary'}
      accessibilityLiveRegion="polite"
      testID={testID}
    >
      <WsText variant="label" tone={tone === 'danger' ? 'danger' : 'primary'}>
        {title}
      </WsText>
      {body ? (
        <WsText variant="small" tone="secondary">
          {body}
        </WsText>
      ) : null}
      {action}
    </View>
  );
}

/**
 * Design parity P1.7: a small status tag that does nothing when pressed (the chat's "Working on"
 * chip, "Applied", "New"). Status roles only, so it keeps the workspace theme's colours.
 */
export function WsTag({
  label,
  tone = 'neutral',
  icon,
  live,
  testID,
}: {
  label: string;
  tone?: 'neutral' | 'success' | 'info' | 'danger';
  icon?: IconName;
  live?: boolean;
  testID?: string;
}) {
  const colours = {
    neutral: { bg: c.neutralBg, text: c.neutralText },
    success: { bg: c.successBg, text: c.successText },
    info: { bg: c.infoBg, text: c.infoText },
    danger: { bg: c.dangerBg, text: c.dangerText },
  }[tone];
  return (
    <View
      style={[k.tag, { backgroundColor: colours.bg, borderColor: c.borderSubtle }]}
      accessible
      accessibilityRole="text"
      accessibilityLabel={label}
      accessibilityLiveRegion={live ? 'polite' : undefined}
      testID={testID}
    >
      {icon ? <Icon name={icon} size={size.iconSm} color={colours.text} /> : null}
      <Text variant="caption" style={{ color: colours.text }}>
        {label}
      </Text>
    </View>
  );
}

export const wsStyles = StyleSheet.create({
  gutter: { paddingHorizontal: space[16] },
  row: { flexDirection: 'row', alignItems: 'center', gap: space[8] },
});

const k = StyleSheet.create({
  button: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space[8],
    borderRadius: radius.ctl,
  },
  buttonLarge: { minHeight: size.buttonLg, paddingHorizontal: space[20] },
  buttonSmall: { minHeight: size.target, paddingHorizontal: space[16] },
  grow: { flexGrow: 1 },
  menuRow: {
    justifyContent: 'flex-start',
    paddingHorizontal: 0,
    borderRadius: 0,
    borderTopWidth: size.hairline,
    borderColor: c.borderSubtle,
  },
  section: { gap: space[12], paddingVertical: space[12] },
  sectionHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space[8] },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[4],
    minHeight: size.target,
    paddingHorizontal: size.chipPadX,
    borderRadius: radius.ctl,
    borderWidth: size.hairline,
    borderColor: c.borderControl,
    backgroundColor: c.surfaceCard,
  },
  chipOn: { backgroundColor: c.selectedBg, borderColor: c.borderSelected },
  chipOff: { opacity: 0.6 },
  tag: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: space[4],
    paddingHorizontal: space[8],
    paddingVertical: space[2],
    borderRadius: radius.ctl,
    borderWidth: size.hairline,
  },
  track: {
    flexDirection: 'row',
    borderRadius: radius.ctl,
    borderWidth: size.hairline,
    borderColor: c.borderSubtle,
    backgroundColor: c.bgSunken,
    padding: space[2],
  },
  segment: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: size.target,
    borderRadius: radius.ctl,
  },
  segmentOn: { backgroundColor: c.selectedBg },
  note: {
    gap: space[4],
    padding: space[12],
    borderRadius: radius.tile,
    borderWidth: size.hairline,
  },
});
