import {
  type Locale,
  type LocaleTable,
  normaliseLocale,
  resolveLocalised,
  type Widen,
  isLocale,
} from '@tatva/core';
import * as SecureStore from 'expo-secure-store';
import { useSyncExternalStore } from 'react';

/**
 * P0.1: the app's active locale and the `localised()` helper every `copy.ts` opts in with.
 * Convention: `packages/core/src/i18n/README.md`.
 *
 * The active locale is the person's own choice on this phone when they have made one, else the
 * phone's language when that locale's words are reviewed (`REVIEWED_LOCALES`), else English. It is kept on the device only: `PATCH /me` accepts `locale: 'en-IN'` and
 * nothing else today (SC-32 gates Hindi there), so a server-side preference waits for P3.1.
 */

export const LOCALE_OVERRIDE_KEY = 'tatva.locale.override.v1';

/**
 * P3.1: locales whose words a native speaker has reviewed. Only these follow the phone's language
 * on their own. Hindi (screens 114 to 119) is written but not yet reviewed, so a phone set to
 * Hindi still opens in English; Hindi shows only after an explicit choice on the Language row,
 * which itself shows only in preview builds (`HINDI_PREVIEW`). Add 'hi' here once the review is
 * recorded (TODO(P3.1-hi-review)).
 */
export const REVIEWED_LOCALES: readonly Locale[] = ['en'];

/**
 * P3.1: the Language row (and so the Hindi preview) shows in development builds, or in a build made
 * with EXPO_PUBLIC_HINDI_PREVIEW=1. Read at call time so tests can set it.
 */
export function hindiPreview(): boolean {
  return (
    (typeof __DEV__ !== 'undefined' && __DEV__) || process.env.EXPO_PUBLIC_HINDI_PREVIEW === '1'
  );
}

/** The phone's language, from the JS engine's Intl (Hermes has it on both platforms). */
export function deviceLocale(): Locale {
  try {
    return normaliseLocale(Intl.DateTimeFormat().resolvedOptions().locale);
  } catch {
    return 'en';
  }
}

/** Read synchronously so the first screen already renders in the stored choice. */
function readOverride(): Locale | null {
  try {
    const raw =
      typeof SecureStore.getItem === 'function' ? SecureStore.getItem(LOCALE_OVERRIDE_KEY) : null;
    return isLocale(raw) ? raw : null;
  } catch {
    return null;
  }
}

let override: Locale | null | undefined; // undefined: not read yet
let device: Locale | undefined;
const listeners = new Set<() => void>();

/** The locale the app shows now. */
export function activeLocale(): Locale {
  if (override === undefined) override = readOverride();
  if (override) return override;
  if (device === undefined) {
    const phone = deviceLocale();
    device = REVIEWED_LOCALES.includes(phone) ? phone : 'en';
  }
  return device;
}

/** The person's explicit choice, or null when the app follows the phone's language. */
export function localeOverride(): Locale | null {
  if (override === undefined) override = readOverride();
  return override;
}

/**
 * Sets (or with `null`, clears) the person's choice on this phone. Screens that read copy while
 * rendering pick it up on their next render; `useLocale()` re-renders its subscriber at once.
 */
export async function setLocaleOverride(next: Locale | null): Promise<void> {
  override = next;
  for (const l of listeners) l();
  if (next) await SecureStore.setItemAsync(LOCALE_OVERRIDE_KEY, next).catch(() => undefined);
  else await SecureStore.deleteItemAsync(LOCALE_OVERRIDE_KEY).catch(() => undefined);
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};

/** The active locale as React state; mount it high (P3.1) so a change re-renders the tree. */
export function useLocale(): Locale {
  return useSyncExternalStore(subscribe, activeLocale, activeLocale);
}

/** Tests only. */
export function resetLocale(): void {
  override = undefined;
  device = undefined;
  listeners.clear();
}

/**
 * Wraps a copy file's words so it keeps exporting one plain-looking object:
 *
 *   export const COLLECTIONS = localised({ en: { title: 'Collections', ... } as const });
 *
 * Each property read resolves against the active locale (English per key where the locale has
 * no words), so call sites stay `COLLECTIONS.title` and a locale change needs no reload. Keep
 * reading copy inside render; a value copied out at module scope freezes in the locale of the
 * moment it was read.
 */
export function localised<T extends object>(table: LocaleTable<T>): Widen<T> {
  const cache = new Map<Locale, Widen<T>>();
  const current = (): Widen<T> => {
    const locale = activeLocale();
    let value = cache.get(locale);
    if (!value) {
      value = resolveLocalised(table, locale);
      cache.set(locale, value);
    }
    return value;
  };
  // The target is a copy of English, so keys, `in` and spreading see English's shape.
  return new Proxy(
    { ...table.en },
    {
      get: (_target, prop) => (current() as Record<PropertyKey, unknown>)[prop],
      getOwnPropertyDescriptor: (target, prop) => {
        const own = Reflect.getOwnPropertyDescriptor(target, prop);
        return own
          ? { ...own, value: (current() as Record<PropertyKey, unknown>)[prop] }
          : undefined;
      },
      set: () => false,
    },
  ) as Widen<T>;
}
