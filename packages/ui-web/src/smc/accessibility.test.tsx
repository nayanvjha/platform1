// @vitest-environment jsdom
import { act, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ACCESSIBILITY_EVENT, useAccessibilityPrefs } from './accessibility';
import { prefersReducedMotion, smcMotion } from './motion';

/** SMC-29: a fixture screen that uses the hook and a named motion, as an SMC screen does. */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const html = document.documentElement;
let host: HTMLDivElement;
let root: Root;

function Fixture(): ReactElement {
  const a = useAccessibilityPrefs();
  return <p>{JSON.stringify({ ...a, enter: smcMotion('enter', a.reduceMotion).duration })}</p>;
}
const shown = () => JSON.parse(host.textContent) as Record<string, unknown>;
const set = (attributes: Record<string, string>) =>
  act(() => {
    for (const [k, v] of Object.entries(attributes)) html.setAttribute(k, v);
    window.dispatchEvent(new Event(ACCESSIBILITY_EVENT));
  });
const device = (asks: string[]) =>
  vi.spyOn(window, 'matchMedia').mockImplementation(
    (q) =>
      ({
        matches: asks.some((a) => q.includes(a)),
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
      }) as unknown as MediaQueryList,
  );

beforeEach(() => {
  // jsdom has no matchMedia of its own.
  if (!('matchMedia' in window)) Object.assign(window, { matchMedia: () => ({ matches: false }) });
  device([]);
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
  act(() => root.render(<Fixture />));
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  for (const name of [...html.getAttributeNames()]) html.removeAttribute(name);
  vi.restoreAllMocks();
});

describe('useAccessibilityPrefs on the web (SMC-29)', () => {
  it('re-renders an open screen for each setting, without a reload', () => {
    expect(shown()).toMatchObject({ reduceMotion: false, highContrast: false, textScale: 1 });
    expect(shown().enter).not.toBe('0ms');
    set({ 'data-motion': 'reduce' });
    expect(shown()).toMatchObject({ reduceMotion: true, enter: '0ms' });
    set({ 'data-text-step': '2' });
    expect(shown().textScale).toBe(1.25);
    set({ 'data-contrast': 'high' });
    expect(shown().highContrast).toBe(true);
    set({ 'data-autoplay': 'on' });
    expect(shown().autoplay).toBe(false);
    set({ 'data-motion': 'full' });
    expect(shown()).toMatchObject({ reduceMotion: false, autoplay: true });
  });

  it("follows the browser's own settings until a member chooses otherwise", () => {
    device(['prefers-reduced-motion', 'prefers-contrast']);
    set({});
    expect(shown()).toMatchObject({ reduceMotion: true, highContrast: true });
    expect(prefersReducedMotion()).toBe(true);
    set({ 'data-motion': 'full' });
    expect(shown().reduceMotion).toBe(false);
    expect(prefersReducedMotion()).toBe(false);
  });
});
