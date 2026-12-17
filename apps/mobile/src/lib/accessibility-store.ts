import {
  AccessibilityPrefs,
  type EffectiveAccessibility,
  PLAIN_SYSTEM,
  resolveAccessibility,
} from '@tatva/contracts';
import * as SecureStore from 'expo-secure-store';
import { useSyncExternalStore } from 'react';
import { AccessibilityInfo, PixelRatio } from 'react-native';

/**
 * SMC-29: the signed-in member's accessibility choices on this phone. Kept apart from the network
 * code (`accessibility.ts`) because every `Text` reads it. Null means nobody chose anything here
 * (signed out, or `smc_accessibility_settings` is off): every screen then looks exactly as it does
 * without this file.
 */
export const ACCESSIBILITY_KEY = 'tatva.accessibility.v1';

export interface KeptAccessibility {
  /** Whose choices these are: another person signing in on this phone never gets them. */
  userId: string;
  prefs: AccessibilityPrefs;
  /** The last save did not reach the account; it is sent again. */
  pending: boolean;
}

/** Read synchronously so the first screen already draws with the member's choices. */
function readKept(): KeptAccessibility | null {
  try {
    const raw =
      typeof SecureStore.getItem === 'function' ? SecureStore.getItem(ACCESSIBILITY_KEY) : null;
    if (!raw) return null;
    const v = JSON.parse(raw) as Partial<KeptAccessibility>;
    const prefs = AccessibilityPrefs.safeParse(v.prefs);
    return prefs.success && typeof v.userId === 'string'
      ? { userId: v.userId, prefs: prefs.data, pending: v.pending === true }
      : null;
  } catch {
    return null;
  }
}

let kept: KeptAccessibility | null = readKept();
let phoneContrast = false;
const listeners = new Set<() => void>();
const emit = () => {
  for (const l of listeners) l();
};

export const currentAccessibility = (): KeptAccessibility | null => kept;

/** Applies to every open screen at once and keeps a copy for the next launch. */
export function setAccessibility(next: KeptAccessibility | null): void {
  if (next === null && kept === null) return;
  kept = next;
  const done = next
    ? SecureStore.setItemAsync(ACCESSIBILITY_KEY, JSON.stringify(next))
    : SecureStore.deleteItemAsync(ACCESSIBILITY_KEY);
  void Promise.resolve(done).catch(() => undefined);
  emit();
}

/** Asks the phone for its own contrast setting and follows it; the answer is used only with `kept`. */
export function followPhoneContrast(): () => void {
  let live = true;
  const take = (on: boolean) => {
    if (!live || phoneContrast === on) return;
    phoneContrast = on;
    emit();
  };
  const asks = [
    ['highTextContrastChanged', AccessibilityInfo.isHighTextContrastEnabled],
    ['darkerSystemColorsChanged', AccessibilityInfo.isDarkerSystemColorsEnabled],
  ] as const;
  const answers = asks.map(([, ask]) =>
    new Promise<boolean>((resolve) => resolve(ask?.())).catch(() => false),
  );
  void Promise.all(answers).then((a) => take(a.some((on) => on === true)));
  const subs = asks.map(([event]) => AccessibilityInfo.addEventListener(event, take));
  return () => {
    live = false;
    for (const s of subs) s?.remove?.();
  };
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};

/** The member's own choices, or null. */
export function useKeptAccessibility(): KeptAccessibility | null {
  return useSyncExternalStore(subscribe, currentAccessibility, currentAccessibility);
}
const readContrast = () => kept !== null && (kept.prefs.contrast === 'high' || phoneContrast);
export function useHighContrast(): boolean {
  return useSyncExternalStore(subscribe, readContrast, readContrast);
}
const readStep = () => kept?.prefs.text_step ?? 0;
/** Multiplies a type size on top of the phone's own enlargement; 1 unless the member chose larger. */
export function useTextScale(): number {
  const step = useSyncExternalStore(subscribe, readStep, readStep);
  return step === 0 || !kept ? 1 : textScaleOf(kept.prefs, PixelRatio.getFontScale());
}
const textScaleOf = (prefs: AccessibilityPrefs, fontScale: number) =>
  resolveAccessibility(prefs, { ...PLAIN_SYSTEM, fontScale }).textScale;

/** Everything a screen acts on, given whether the phone itself reduces motion. */
export function effectiveAccessibility(
  k: KeptAccessibility | null,
  phoneReducesMotion: boolean,
): EffectiveAccessibility {
  return resolveAccessibility(k?.prefs ?? null, {
    reduceMotion: phoneReducesMotion,
    highContrast: k !== null && phoneContrast,
    fontScale: PixelRatio.getFontScale(),
  });
}
