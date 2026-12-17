'use client';

import {
  type AccessibilityPrefs,
  DEFAULT_ACCESSIBILITY_PREFS,
  type EffectiveAccessibility,
  PLAIN_SYSTEM,
  resolveAccessibility,
} from '@tatva/contracts';
import { useSyncExternalStore } from 'react';
import { REDUCED_MOTION_QUERY } from './motion';

/**
 * SMC-29: what a web screen acts on, the browser's own setting combined with the member's choice.
 * The choice is on <html> as attributes (the web app sets them, css/tatva-accessibility.css reads
 * them), so the styles and this hook can never disagree. With no attributes, as for a visitor or
 * while the switch is off, the answer is the browser's own setting.
 */
export const ACCESSIBILITY_EVENT = 'tatva-accessibility';
const CONTRAST_QUERY = '(prefers-contrast: more)';

const PLAIN = resolveAccessibility(null, PLAIN_SYSTEM);
let last: EffectiveAccessibility = PLAIN;

const asks = (query: string): boolean => {
  try {
    return window.matchMedia(query).matches;
  } catch {
    return false;
  }
};

function read(): EffectiveAccessibility {
  const d = document.documentElement.dataset;
  const prefs: AccessibilityPrefs = {
    ...DEFAULT_ACCESSIBILITY_PREFS,
    text_step: d.textStep === '1' ? 1 : d.textStep === '2' ? 2 : 0,
    motion: d.motion === 'reduce' || d.motion === 'full' ? d.motion : 'system',
    contrast: d.contrast === 'high' ? 'high' : 'system',
    autoplay: d.autoplay === 'on',
  };
  const next = resolveAccessibility(prefs, {
    reduceMotion: asks(REDUCED_MOTION_QUERY),
    highContrast: asks(CONTRAST_QUERY),
    fontScale: 1,
  });
  // One object per answer: useSyncExternalStore compares by identity.
  const same = (Object.keys(next) as (keyof EffectiveAccessibility)[]).every(
    (k) => next[k] === last[k],
  );
  if (!same) last = next;
  return last;
}

function subscribe(changed: () => void): () => void {
  const queries = [REDUCED_MOTION_QUERY, CONTRAST_QUERY].flatMap((q) => {
    try {
      return [window.matchMedia(q)];
    } catch {
      return [];
    }
  });
  window.addEventListener(ACCESSIBILITY_EVENT, changed);
  for (const q of queries) q.addEventListener?.('change', changed);
  return () => {
    window.removeEventListener(ACCESSIBILITY_EVENT, changed);
    for (const q of queries) q.removeEventListener?.('change', changed);
  };
}

export function useAccessibilityPrefs(): EffectiveAccessibility {
  return useSyncExternalStore(subscribe, read, () => PLAIN);
}
