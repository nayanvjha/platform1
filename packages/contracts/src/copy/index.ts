/**
 * UX-09 FR-1 and FR-2: the shape of the copy catalogue and the one helper that reads it. The words
 * themselves are in the namespace files beside this one, and each is its own entry point
 * (`@tatva/contracts/copy/nav`), so a web page loads only the namespaces it names. Never import a
 * namespace here, and add one to the main barrel only when every page already needs it.
 */
export type CopyLocale = 'en' | 'hi';

/** Reviewed only with the reviewer's name and the day (YYYY-MM-DD): never without both. */
type Review =
  | { review: 'draft'; reviewed_by?: undefined; reviewed_on?: undefined }
  | {
      review: 'reviewed';
      reviewed_by: string;
      reviewed_on: `${number}-${number}-${number}`;
    };

/** English is always there. `long` marks an entry that may pass 140 characters. */
export type CopyWords = { en: string; hi?: string; notes?: string; long?: true } & Review;
export type CopyEntry = CopyWords & { id: string };

/**
 * One namespace of entries, keyed by id: stable, lowercase and dotted, starting with the
 * namespace's name (`create.redesign.title`). Words are plain strings with `{name}` for what is
 * filled in, so `scripts/lint-copy.mjs` can read them from source.
 */
export function defineCopy<const T extends Record<string, CopyWords>>(
  words: T,
): { readonly [K in keyof T]: T[K] & { readonly id: K } } {
  return Object.fromEntries(
    Object.entries(words).map(([id, entry]) => [id, { id, ...entry }]),
  ) as never;
}

/** The `{name}` words in one string. */
export type Placeholders<S extends string> = S extends `${string}{${infer P}}${infer Rest}`
  ? P | Placeholders<Rest>
  : never;
type Params<S extends string> = [Placeholders<S>] extends [never]
  ? []
  : [params: Record<Placeholders<S>, string | number>];

/** What the helper asks the device: its language, and whether its owner asked for Hindi drafts. */
export interface CopyDevice {
  locale: () => CopyLocale;
  drafts: () => boolean;
}

/** The website, exports and messages: English until a language choice exists there. */
export const ENGLISH_DEVICE: CopyDevice = { locale: () => 'en', drafts: () => false };

/**
 * `t(id, params)` over the namespaces given. Hindi shows only when the device is in Hindi, the
 * entry has Hindi, and that Hindi is reviewed or the person turned the preview on; else English.
 */
export function createT<C extends Record<string, CopyEntry>>(
  catalogue: C,
  device: CopyDevice,
): <K extends keyof C & string>(id: K, ...params: Params<C[K]['en']>) => string {
  return (id, ...[params]) => {
    const entry: CopyEntry = catalogue[id]!;
    const hindi =
      device.locale() === 'hi' && (entry.review === 'reviewed' || device.drafts())
        ? entry.hi
        : undefined;
    const words = hindi?.trim() ? hindi : entry.en;
    if (!params) return words;
    const values = params as Record<string, string | number>;
    return words.replace(/\{(\w+)\}/g, (slot, name: string) => String(values[name] ?? slot));
  };
}
