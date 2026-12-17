// @vitest-environment jsdom
import { DEFAULT_ACCESSIBILITY_PREFS as D, TEXT_STEP_SCALE } from '@tatva/contracts';
import { ACCESSIBILITY_EVENT } from '@tatva/ui-web/smc';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  accessibilityAttributes,
  decodeAccessibility,
  encodeAccessibility,
  forgetAccessibility,
  keepAccessibility,
  readKeptAccessibility,
} from './accessibility';

const html = document.documentElement;
const chosen = {
  ...D,
  text_step: 2,
  motion: 'reduce',
  contrast: 'high',
  haptics: false,
} as const;

beforeEach(() => forgetAccessibility());

describe("SMC-29 this browser's copy of the accessibility choices", () => {
  it('comes back exactly as it was kept, and nothing else is accepted', () => {
    for (const saved of [
      { prefs: D, pending: false },
      { prefs: chosen, pending: true },
    ])
      expect(decodeAccessibility(encodeAccessibility(saved))).toEqual(saved);
    for (const bad of [
      '',
      null,
      'x',
      '3.system.system.1.0.0',
      '1.never.high.1.0.0',
      '1.full.high.1.0',
    ])
      expect(decodeAccessibility(bad)).toBeNull();
  });

  it('draws the choices on <html>, tells open screens, and takes them all off again', () => {
    const told = vi.fn();
    window.addEventListener(ACCESSIBILITY_EVENT, told);
    keepAccessibility({ prefs: chosen, pending: false });
    expect(html.dataset).toMatchObject({ textStep: '2', motion: 'reduce', contrast: 'high' });
    expect(readKeptAccessibility()).toEqual({ prefs: chosen, pending: false });
    forgetAccessibility();
    expect(Object.keys(html.dataset)).toEqual([]);
    expect(readKeptAccessibility()).toBeNull();
    expect(told).toHaveBeenCalledTimes(2);
    window.removeEventListener(ACCESSIBILITY_EVENT, told);
  });

  it('asks for nothing special when everything follows the device', () => {
    expect(accessibilityAttributes(D)).toEqual({ 'data-contrast': 'system' });
  });

  it('uses the same text steps as the phone', () => {
    const css = readFileSync(
      createRequire(import.meta.url).resolve('@tatva/tokens/css/accessibility'),
      'utf8',
    );
    const sizes = [...css.matchAll(/--tv-type-body-lg-size: (\d+)px/g)].map((m) => Number(m[1]));
    expect(sizes).toEqual(TEXT_STEP_SCALE.slice(1).map((by) => Math.round(17 * by)));
  });
});
