import { Directory, File, Paths } from 'expo-file-system';
import type { ZodType } from 'zod';

/**
 * Offline copies of discovery reads (D-P8-37, DISCOVERY-009): JSON in the app's cache directory
 * for 24 hours, so a list opened offline shows what was last loaded with "Last updated {time}".
 * Only structured reads are cached (filters and ids); search text is never written to disk.
 * Every failure reads as "nothing cached": the cache can only help, never break a screen.
 */
export const CACHE_TTL_MS = 24 * 60 * 60 * 1000;

interface Entry {
  saved_at: string;
  value: unknown;
}

/** Every file this module writes starts with this, so a wipe never touches another library's. */
const PREFIX = 'tatva-discovery-';

/**
 * Whose cache is being read and written. Set on sign-in and cleared on sign-out, so one account's
 * copy can never be served to the next person on the same phone even if a wipe fails: the key, and
 * so the file name, differs. Null before sign-in, which keeps the signed-out reads separate again.
 */
let scope: string | null = null;

/** R-06: called by the auth provider on sign-in, on restore and on sign-out (with null). */
export function setCacheScope(userId: string | null): void {
  scope = userId;
}

/** Whose session this is, for lists kept in memory that must not outlive it (session-recents). */
export function cacheScope(): string | null {
  return scope;
}

/** A short stable name for a cache key (FNV-1a), so file names stay plain. */
export function cacheFileName(key: string, who: string | null = scope): string {
  const scoped = `${who ?? 'anon'}\u0000${key}`;
  let h = 0x811c9dc5;
  for (let i = 0; i < scoped.length; i++) {
    h ^= scoped.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return `${PREFIX}${(h >>> 0).toString(16)}.json`;
}

const fileFor = (key: string, who: string | null = scope) =>
  new File(Paths.cache, cacheFileName(key, who));

/**
 * R-06: deletes every offline copy this module wrote, for every account. Called on sign-out and
 * when a session is refused, because the copies carry job titles, milestone and snag titles,
 * people's names and dates, and those must not outlive the session that fetched them.
 */
export function wipeCache(): void {
  try {
    for (const entry of new Directory(Paths.cache).list()) {
      const name = entry.name;
      if (entry instanceof File && name.startsWith(PREFIX)) {
        try {
          entry.delete();
        } catch {
          // One stubborn file must not stop the rest being removed.
        }
      }
    }
  } catch {
    // No cache directory means nothing to wipe.
  }
}

export async function readCache<T>(
  key: string,
  schema: ZodType<T>,
  now = Date.now(),
  who: string | null = scope,
  ttlMs = CACHE_TTL_MS,
): Promise<{ value: T; savedAt: string } | null> {
  try {
    const file = fileFor(key, who);
    if (!file.exists) return null;
    const entry = JSON.parse(await file.text()) as Entry;
    if (now - Date.parse(entry.saved_at) > ttlMs) {
      file.delete();
      return null;
    }
    const parsed = schema.safeParse(entry.value);
    return parsed.success ? { value: parsed.data, savedAt: entry.saved_at } : null;
  } catch {
    return null;
  }
}

export function writeCache(
  key: string,
  value: unknown,
  now = new Date(),
  who: string | null = scope,
): void {
  try {
    const entry: Entry = { saved_at: now.toISOString(), value };
    const file = fileFor(key, who);
    if (!file.exists) file.create();
    file.write(JSON.stringify(entry));
  } catch {
    // A full or unavailable cache directory only means no offline copy.
  }
}

/**
 * What the app needs to open without a connection, before it can ask who is signed in: the account
 * and the feature switches. Kept outside any account's scope, for 24 hours, and removed with every
 * other copy on sign-out.
 */
const LAUNCH = 'launch';
export const readLaunch = <T>(key: string, schema: ZodType<T>): Promise<T | null> =>
  readCache(key, schema, Date.now(), LAUNCH).then((c) => c?.value ?? null);
export const writeLaunch = (key: string, value: unknown): void =>
  writeCache(key, value, new Date(), LAUNCH);

/** Forgets one copy (a profile or project that is no longer available). */
export function dropCache(key: string): void {
  try {
    const file = fileFor(key);
    if (file.exists) file.delete();
  } catch {
    // Nothing to forget.
  }
}
