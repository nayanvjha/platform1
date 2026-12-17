import { cacheScope } from './offline-cache';

/**
 * A short "Recent" list kept in memory for the session only, never on disk (D-A2-14), and only for
 * the account that made it. The owner is checked on every read, so when one person signs out and
 * another signs in on the same phone without closing the app, the second never sees the first
 * one's searches or projects.
 */
export function sessionRecents<T>(max: number, keyOf: (item: T) => string) {
  let owner: string | null = null;
  let items: readonly T[] = [];
  const listeners = new Set<(list: readonly T[]) => void>();
  const mine = () => (owner === cacheScope() ? items : []);
  const set = (next: readonly T[]) => {
    owner = cacheScope();
    items = next;
    for (const l of listeners) l(items);
  };
  return {
    list: (): readonly T[] => mine(),
    /** Puts the item first; one already listed moves up instead of repeating. */
    add(item: T): void {
      set([item, ...mine().filter((x) => keyOf(x) !== keyOf(item))].slice(0, max));
    },
    remove(key: string): void {
      set(mine().filter((x) => keyOf(x) !== key));
    },
    clear: (): void => set([]),
    subscribe(listener: (list: readonly T[]) => void): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
