import { z } from './zod';

/**
 * SMC-29 accessibility settings (S-26): one record per account, homeowner or professional
 * (`GET` and `PUT /me/accessibility-preferences`, behind `smc_accessibility_settings`). The
 * device's own setting always wins until the member chooses something else here.
 */

/** Steps of larger text on top of the device's own text size. */
export const TEXT_STEP_MAX = 2;
/** How much each step enlarges text: the device's size, one step up, two steps up. */
export const TEXT_STEP_SCALE: readonly number[] = [1, 1.125, 1.25];
/** The phone never enlarges text past this in total, so a layout that holds at 200% still holds. */
export const TEXT_SCALE_CAP = 2;

export const MotionChoice = z.enum(['system', 'reduce', 'full']).openapi('MotionChoice');
export type MotionChoice = z.infer<typeof MotionChoice>;
export const ContrastChoice = z.enum(['system', 'high']).openapi('ContrastChoice');
export type ContrastChoice = z.infer<typeof ContrastChoice>;

export const AccessibilityPrefs = z
  .object({
    /** 0 is the device's own size; 1 and 2 are one and two steps larger. */
    text_step: z.number().int().min(0).max(TEXT_STEP_MAX),
    motion: MotionChoice,
    contrast: ContrastChoice,
    /** Small vibrations on the phone; the web keeps the value and has no use for it. */
    haptics: z.boolean(),
    /** Video that starts by itself. Nothing plays video yet (SMC-19 reads this). */
    autoplay: z.boolean(),
  })
  .strict()
  .openapi('AccessibilityPrefs');
export type AccessibilityPrefs = z.infer<typeof AccessibilityPrefs>;

/** What an account that has never saved anything has: everything follows the device. */
export const DEFAULT_ACCESSIBILITY_PREFS: AccessibilityPrefs = Object.freeze({
  text_step: 0,
  motion: 'system',
  contrast: 'system',
  haptics: true,
  autoplay: false,
});

/** What the device or the browser itself asks for. */
export interface SystemAccessibility {
  reduceMotion: boolean;
  highContrast: boolean;
  /** The device's own text enlargement; 1 is normal. The web leaves it at 1 (browser zoom). */
  fontScale: number;
}
export const PLAIN_SYSTEM: SystemAccessibility = Object.freeze({
  reduceMotion: false,
  highContrast: false,
  fontScale: 1,
});

/** What a screen acts on. */
export interface EffectiveAccessibility {
  reduceMotion: boolean;
  highContrast: boolean;
  /** Multiply a type size by this, on top of the device's own enlargement. */
  textScale: number;
  haptics: boolean;
  autoplay: boolean;
}

/**
 * The device's setting and the member's choice, combined. Pass null for a signed-out visitor, or
 * while the switch is off: the answer is then exactly the device's setting.
 */
export function resolveAccessibility(
  prefs: AccessibilityPrefs | null,
  system: SystemAccessibility,
): EffectiveAccessibility {
  const p = prefs ?? DEFAULT_ACCESSIBILITY_PREFS;
  const reduceMotion = p.motion === 'system' ? system.reduceMotion : p.motion === 'reduce';
  const wanted = TEXT_STEP_SCALE[p.text_step] ?? 1;
  const room = TEXT_SCALE_CAP / Math.max(system.fontScale, 0.01);
  return {
    reduceMotion,
    highContrast: p.contrast === 'high' || system.highContrast,
    // Never below 1: a device already past the cap keeps its own size untouched.
    textScale: Math.max(1, Math.min(wanted, room)),
    haptics: p.haptics,
    autoplay: p.autoplay && !reduceMotion,
  };
}

/** The words on both screens (S-26), so web and phone say the same thing. */
export const ACCESSIBILITY_COPY = {
  title: 'Accessibility',
  intro: 'These settings apply to your account, on the web and in the app.',
  text: {
    label: 'Text size',
    options: ['Same as device', 'Larger', 'Largest'],
  },
  motion: {
    label: 'Motion',
    options: { system: 'Follow device', reduce: 'Reduce motion', full: 'Full motion' },
  },
  contrast: {
    label: 'Contrast',
    options: { system: 'Follow device', high: 'Higher contrast' },
    help: 'Stronger borders and darker small text.',
  },
  haptics: { label: 'Vibration', help: 'Small vibrations when you move or place things.' },
  always_on: 'Always on',
  reader: 'Screen reader support',
  keyboard: 'Keyboard navigation',
  following: 'Following your device setting',
  saved: 'Saved',
  save_failed: 'Not saved to your account. Your choice still applies on this device.',
  load_failed: 'We could not load your settings. Check your connection and try again.',
  retry: 'Try again',
  loading: 'Loading',
} as const;
