import { StyleSheet, Text as RNText, type TextProps } from 'react-native';
import { useHighContrast, useTextScale } from '@/lib/accessibility-store';
import { useRevealInSheet } from '@/lib/sheet-reveal';
import { color, typography, type TypeRole } from '@/theme';

type Tone = 'primary' | 'secondary' | 'tertiary' | 'danger' | 'onInverse' | 'link';

const toneColor: Record<Tone, string> = {
  primary: color.textPrimary,
  secondary: color.textSecondary,
  tertiary: color.textTertiary,
  danger: color.dangerText,
  onInverse: color.textOnInverse,
  link: color.textLink,
};

/** Every string in the app goes through a type role; no ad hoc font sizes. */
export function Text({
  variant = 'body',
  tone = 'primary',
  style,
  ...props
}: TextProps & { variant?: TypeRole; tone?: Tone }) {
  const reveal = useRevealInSheet<RNText>(tone === 'danger' && !!props.accessibilityLiveRegion);
  // SMC-29: both are inert (1 and false) unless the member chose them in Accessibility.
  const step = useTextScale();
  // A text that limits its own growth (tab labels, initials in a circle) keeps that limit.
  const limited = props.allowFontScaling === false || props.maxFontSizeMultiplier != null;
  const scale = limited ? 1 : step;
  const strong = useHighContrast() && (tone === 'secondary' || tone === 'tertiary');
  return (
    <RNText
      {...reveal}
      {...props}
      style={[
        typography[variant],
        { color: toneColor[strong ? 'primary' : tone] },
        style,
        scale === 1 ? null : larger(variant, style, scale),
      ]}
    />
  );
}

/** The size and line height this text would have had, enlarged; a style's own size is enlarged too. */
function larger(variant: TypeRole, style: TextProps['style'], scale: number) {
  const base = { ...typography[variant], ...StyleSheet.flatten(style) };
  return {
    ...(base.fontSize ? { fontSize: Math.round(base.fontSize * scale) } : {}),
    ...(base.lineHeight ? { lineHeight: Math.round(base.lineHeight * scale) } : {}),
  };
}
