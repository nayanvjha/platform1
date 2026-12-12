/**
 * P0.1 (design parity, Wave 0): the locale string layer. Pure functions only; no stored state, so
 * the API, web and app can all import it. The app's "which locale is active" store lives in
 * `apps/mobile/src/lib/i18n.ts`. Convention and reasons: `./README.md`.
 *
 * English is the source of truth and the only complete locale. Every other locale is a partial
 * override; anything it leaves out (or leaves blank) falls back to English, key by key, so a
 * screen never shows a blank string or a raw key.
 */

/** Locales the product knows. English first; Hindi arrives with Wave 3 (screens 114 to 119). */
export const LOCALES = ['en', 'hi'] as const;
export type Locale = (typeof LOCALES)[number];
export const DEFAULT_LOCALE: Locale = 'en';

export function isLocale(value: unknown): value is Locale {
  return typeof value === 'string' && (LOCALES as readonly string[]).includes(value);
}

/**
 * A BCP 47 tag from the device, the server (`users.locale` is `en-IN`) or storage, reduced to a
 * locale we hold strings for: `hi`, `hi-IN` and `hi_IN` become `hi`; anything unknown, empty or
 * malformed becomes English.
 */
export function normaliseLocale(tag: string | null | undefined): Locale {
  if (typeof tag !== 'string') return DEFAULT_LOCALE;
  const language = tag.trim().toLowerCase().split(/[-_]/)[0] ?? '';
  return isLocale(language) ? language : DEFAULT_LOCALE;
}

/**
 * The type a copy object has once resolved: string literals (from `as const`) widen to `string`,
 * because another locale's words are not the English literal. Keys, nesting and function
 * parameters stay exactly as English declares them.
 */
export type Widen<T> = T extends string
  ? string
  : T extends number
    ? number
    : T extends boolean
      ? boolean
      : T extends (...args: infer A) => infer R
        ? (...args: A) => Widen<R>
        : T extends readonly (infer U)[]
          ? readonly Widen<U>[]
          : T extends object
            ? { -readonly [K in keyof T]: Widen<T[K]> }
            : T;

/**
 * What a non-English locale may supply: any subset of English's keys, at any depth. Functions and
 * arrays are replaced whole (their parameters must match English); plain objects merge key by key.
 * An unknown key is a type error.
 */
export type LocaleOverrides<T> = T extends (...args: never[]) => unknown
  ? Widen<T>
  : T extends readonly unknown[]
    ? Widen<T>
    : T extends object
      ? { [K in keyof T]?: LocaleOverrides<T[K]> }
      : Widen<T>;

/**
 * One copy file's words: English in full, every other locale optional and partial. `NoInfer`
 * keeps a partial locale from widening what English's type is inferred to be.
 */
export type LocaleTable<T> = { en: T } & {
  [L in Exclude<Locale, 'en'>]?: LocaleOverrides<NoInfer<T>>;
};

const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** A value counts as missing when absent, `null` or blank, so English shows instead. */
const isMissing = (v: unknown) =>
  v === undefined || v === null || (typeof v === 'string' && v.trim() === '');

function merge(base: unknown, over: unknown): unknown {
  if (isMissing(over)) return base;
  if (isPlainObject(base)) {
    if (!isPlainObject(over)) return base;
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(base)) out[key] = merge(base[key], over[key]);
    return out;
  }
  // A leaf (string, number, function, array): the override must be the same kind, else English.
  if (typeof over !== typeof base || Array.isArray(over) !== Array.isArray(base)) return base;
  return over;
}

/**
 * The copy object for `locale`: English with the locale's overrides laid over it, key by key.
 * Always has exactly English's keys; never returns a blank string where English has words.
 */
export function resolveLocalised<T extends object>(
  table: LocaleTable<T>,
  locale: Locale,
): Widen<T> {
  if (locale === 'en') return table.en as unknown as Widen<T>;
  return merge(table.en, table[locale]) as Widen<T>;
}
