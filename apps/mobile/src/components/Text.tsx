import type { ReactNode } from 'react';
import { Platform, StyleSheet, Text as RNText, type TextProps } from 'react-native';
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
        hindiHeight(props.children, variant, style, scale),
      ]}
      {...(Platform.OS === 'android' ? hindiFit(props.children) : null)}
    />
  );
}

const DEVANAGARI = /[\u0900-\u097F]/;

/**
 * Android measures Devanagari in our Latin typefaces a little narrower than it then draws it, so a
 * short label lost its last word ("जारी रखें" showed as "जारी"). Two fixed spaces at the end give
 * back the width, and simple breaking keeps the measured and the drawn lines the same.
 */
export function hindiFit(children: ReactNode): TextProps | null {
  const text = Array.isArray(children)
    ? children.every((c) => typeof c === 'string' || typeof c === 'number')
      ? children.join('')
      : null
    : children;
  if (typeof text !== 'string' || !DEVANAGARI.test(text)) return null;
  return { textBreakStrategy: 'simple', children: `${text}\u00A0\u00A0` };
}

/**
 * The same fault for a chip's few words in Latin ("Anyone with the link" lost "link"): the chip is
 * wide enough, but Android breaks the line. One fixed space on each side gives the width and keeps
 * the words centred; the chip carries its own spoken label, so they are never read out. Null when
 * the label needs nothing.
 */
export function chipFit(label: string): string | null {
  if (Platform.OS !== 'android' || !label.includes(' ') || DEVANAGARI.test(label)) return null;
  return `\u00A0${label}\u00A0`;
}

/**
 * Devanagari marks stand above and below the letters, and a heading's Latin line height cut their
 * tips at large text. Hindi gets at least one and a half times its size.
 */
export function hindiHeight(
  children: ReactNode,
  variant: TypeRole,
  style: TextProps['style'],
  scale = 1,
): { lineHeight: number } | null {
  const text = Array.isArray(children)
    ? children.filter((c) => typeof c === 'string').join('')
    : children;
  if (typeof text !== 'string' || !DEVANAGARI.test(text)) return null;
  const own = { ...typography[variant], ...StyleSheet.flatten(style) };
  const need = Math.ceil(own.fontSize * scale * 1.5);
  return Math.round(own.lineHeight * scale) >= need ? null : { lineHeight: need };
}

/** The size and line height this text would have had, enlarged; a style's own size is enlarged too. */
function larger(variant: TypeRole, style: TextProps['style'], scale: number) {
  const base = { ...typography[variant], ...StyleSheet.flatten(style) };
  return {
    ...(base.fontSize ? { fontSize: Math.round(base.fontSize * scale) } : {}),
    ...(base.lineHeight ? { lineHeight: Math.round(base.lineHeight * scale) } : {}),
  };
}
