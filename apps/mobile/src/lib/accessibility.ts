import { AccessibilityPrefs, type EffectiveAccessibility } from '@tatva/contracts';
import { useEffect } from 'react';
import { AppState } from 'react-native';
import {
  currentAccessibility,
  effectiveAccessibility,
  followPhoneContrast,
  type KeptAccessibility,
  setAccessibility,
  useKeptAccessibility,
} from './accessibility-store';
import { api, ApiError } from './api';
import { useAuth } from './auth';
import { featureOn, featuresLoaded, useFeatures } from './features';
import { usePhoneReducedMotion } from './use-reduced-motion';

/** SMC-29: `GET` and `PUT /me/accessibility-preferences` (S-26), and keeping this phone in step. */
const PATH = '/me/accessibility-preferences';
export const accessibilityApi = {
  get: () => api.request(PATH, { schema: AccessibilityPrefs, screenId: 'A-09' }),
  put: (body: AccessibilityPrefs) =>
    api.request(PATH, { method: 'PUT', body, schema: AccessibilityPrefs, screenId: 'A-09' }),
};

/**
 * Brings this phone and the account together: a choice that never reached the account is sent
 * first; otherwise the account's record wins, so a change made on the web arrives here.
 */
export async function syncAccessibility(
  userId: string,
  live: () => boolean = () => true,
): Promise<AccessibilityPrefs> {
  const mine = currentAccessibility();
  // A slow answer never undoes a newer choice, and never comes back after sign-out.
  const apply = (next: KeptAccessibility | null) => {
    if (live() && currentAccessibility() === mine) setAccessibility(next);
  };
  try {
    const prefs =
      mine?.pending && mine.userId === userId
        ? await accessibilityApi.put(mine.prefs)
        : await accessibilityApi.get();
    apply({ userId, prefs, pending: false });
    return prefs;
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) apply(null);
    throw e;
  }
}

let wanted: { userId: string; prefs: AccessibilityPrefs } | null = null;
let saving: Promise<boolean> | null = null;
/**
 * Applies a choice at once, then saves it. Only the newest choice is sent when several are made
 * quickly. Answers false when it did not reach the account: it stays on this phone and is sent again.
 */
export function chooseAccessibility(userId: string, prefs: AccessibilityPrefs): Promise<boolean> {
  setAccessibility({ userId, prefs, pending: true });
  wanted = { userId, prefs };
  saving ??= (async () => {
    let ok = true;
    while (wanted) {
      const next: { userId: string; prefs: AccessibilityPrefs } = wanted;
      wanted = null;
      ok = await accessibilityApi.put(next.prefs).then(
        () => true,
        () => false,
      );
      const now = currentAccessibility();
      if (ok && !wanted && now?.userId === next.userId)
        setAccessibility({ ...next, pending: false });
    }
    return ok;
  })().finally(() => {
    saving = null;
  });
  return saving;
}

/**
 * Mounted once in the root layout: loads the choices after sign-in, drops them on sign-out, for
 * another member, and when the switch is off, and reads them again when the app comes back.
 */
export function AccessibilitySync(): null {
  const { state } = useAuth();
  const on = featureOn(useFeatures(), 'smc_accessibility_settings');
  const answered = featuresLoaded();
  const userId = state.kind === 'signed_in' ? state.me.id : null;
  useEffect(() => {
    if (state.kind === 'loading') return;
    const mine = currentAccessibility();
    if (mine && (mine.userId !== userId || (answered && !on))) setAccessibility(null);
    if (userId === null || !on) return;
    let live = true;
    const load = () => void syncAccessibility(userId, () => live).catch(() => undefined);
    load();
    const stop = followPhoneContrast();
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') load();
    });
    return () => {
      live = false;
      stop();
      sub.remove();
    };
  }, [state.kind, userId, on, answered]);
  return null;
}

/** The phone's own settings with the member's choices on top; the SMC screens read this. */
export function useAccessibilityPrefs(): EffectiveAccessibility {
  return effectiveAccessibility(useKeptAccessibility(), usePhoneReducedMotion());
}
