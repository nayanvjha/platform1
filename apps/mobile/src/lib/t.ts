import { createT } from '@tatva/contracts/copy';
import { CATALOGUE } from '@tatva/contracts/copy/all';
import { activeLocale, localeOverride } from './i18n';

/**
 * UX-09 FR-2: the phone's `t(id, params)` over the shared copy catalogue
 * (`packages/contracts/src/copy`). A Hindi draft shows only after an explicit choice of Hindi on
 * the Language row, which only preview builds draw; a phone set to Hindi is not such a choice.
 */
export const t = createT(CATALOGUE, {
  locale: activeLocale,
  drafts: () => localeOverride() === 'hi',
});

/**
 * Words the server also sends, in English: this phone's Hindi where Hindi is shown, else what the
 * server said, so a reworded server line still reads as sent.
 */
export const orServer = (server: string, hindi: () => string): string =>
  localeOverride() === 'hi' ? hindi() : server;

/** Ids whose words have nothing to fill in, so `t(id)` alone is the whole string. */
type PlainId = {
  [K in keyof typeof CATALOGUE]: (typeof CATALOGUE)[K]['en'] extends `${string}{${string}`
    ? never
    : K;
}[keyof typeof CATALOGUE];

type Ids = { readonly [key: string]: PlainId | ((...args: never[]) => string) | Ids };
type Words<T> = {
  readonly [K in keyof T]: T[K] extends string
    ? string
    : T[K] extends (...args: never[]) => string
      ? T[K]
      : Words<T[K]>;
};

/**
 * A copy object made of catalogue ids, for screens that read `SHELL.create` rather than call `t`.
 * Each read looks the words up again, so a language change shows on the next render; a function
 * calls `t` itself.
 */
export function catalogued<const T extends Ids>(ids: T): Words<T> {
  const out = {};
  for (const [key, value] of Object.entries(ids)) {
    if (typeof value === 'string')
      Object.defineProperty(out, key, { enumerable: true, get: () => t(value) });
    else
      Object.defineProperty(out, key, {
        enumerable: true,
        value: typeof value === 'function' ? value : catalogued(value),
      });
  }
  return out as Words<T>;
}

/**
 * `base` with some words said differently. A spread would read every word once, in the language of
 * the moment; this keeps each one a look-up.
 */
export function reworded<T extends object>(base: T, words: { [K in keyof T]?: T[K] | string }): T {
  return Object.defineProperties(
    Object.defineProperties({}, Object.getOwnPropertyDescriptors(base)),
    Object.getOwnPropertyDescriptors(words) as PropertyDescriptorMap,
  ) as T;
}
