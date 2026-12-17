import { describe, expect, it } from 'vitest';
import {
  AccessibilityPrefs,
  DEFAULT_ACCESSIBILITY_PREFS as D,
  PLAIN_SYSTEM,
  resolveAccessibility,
} from './accessibility';

describe('SMC-29 accessibility preferences', () => {
  it('follows the device until the member chooses, and again after going back', () => {
    const device = { reduceMotion: true, highContrast: true, fontScale: 1.3 };
    const plain = { reduceMotion: true, highContrast: true, textScale: 1 };
    expect(resolveAccessibility(null, device)).toMatchObject(plain);
    expect(resolveAccessibility(D, device)).toMatchObject(plain);
    expect(resolveAccessibility({ ...D, motion: 'full' }, device).reduceMotion).toBe(false);
    expect(resolveAccessibility({ ...D, motion: 'system' }, device).reduceMotion).toBe(true);
  });

  it('lets the member override the device', () => {
    const r = resolveAccessibility(
      { ...D, motion: 'reduce', contrast: 'high', text_step: 2, haptics: false },
      PLAIN_SYSTEM,
    );
    expect(r).toEqual({
      reduceMotion: true,
      highContrast: true,
      textScale: 1.25,
      haptics: false,
      autoplay: false,
    });
  });

  it('never enlarges text past 200 percent in total, and never shrinks it', () => {
    const at = (fontScale: number) =>
      resolveAccessibility({ ...D, text_step: 2 }, { ...PLAIN_SYSTEM, fontScale }).textScale;
    expect(at(1)).toBe(1.25);
    expect(at(1.8) * 1.8).toBeCloseTo(2);
    expect(at(3.1)).toBe(1);
  });

  it('keeps video still while motion is reduced, whoever asked for it', () => {
    const on = { ...D, autoplay: true };
    expect(resolveAccessibility(on, PLAIN_SYSTEM).autoplay).toBe(true);
    expect(resolveAccessibility(on, { ...PLAIN_SYSTEM, reduceMotion: true }).autoplay).toBe(false);
    expect(resolveAccessibility({ ...on, motion: 'reduce' }, PLAIN_SYSTEM).autoplay).toBe(false);
  });

  it('refuses a value outside the list, a missing field and an extra one', () => {
    expect(AccessibilityPrefs.safeParse(D).success).toBe(true);
    for (const bad of [
      { ...D, text_step: 3 },
      { ...D, text_step: 0.5 },
      { ...D, motion: 'off' },
      { ...D, user_id: 'x' },
      { text_step: 1 },
    ])
      expect(AccessibilityPrefs.safeParse(bad).success).toBe(false);
  });
});
