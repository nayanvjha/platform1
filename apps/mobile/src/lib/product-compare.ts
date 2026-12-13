import { useSyncExternalStore } from 'react';

/**
 * Design parity P2.14 (screens 069 and 070): the products a member has picked to compare, held
 * on this phone for the session only. Nothing is stored on the server: the compare screen reads
 * each product from the same `GET /catalogue/items/:id` the product page uses, so there is no
 * second product model and no new product data.
 */

/** The compare view holds at most this many products side by side (reference 070). */
export const COMPARE_MAX = 3;

export type ComparePick = { id: string; name: string };

let picks: readonly ComparePick[] = [];
const listeners = new Set<() => void>();

const emit = () => {
  for (const l of listeners) l();
};

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};

const snapshot = () => picks;

export const compareStore = {
  list: snapshot,
  has: (id: string) => picks.some((p) => p.id === id),
  /** Adds a product; false when it is already there or the list is full. */
  add(pick: ComparePick): boolean {
    if (picks.some((p) => p.id === pick.id) || picks.length >= COMPARE_MAX) return false;
    picks = [...picks, pick];
    emit();
    return true;
  },
  remove(id: string) {
    if (!picks.some((p) => p.id === id)) return;
    picks = picks.filter((p) => p.id !== id);
    emit();
  },
  clear() {
    if (picks.length === 0) return;
    picks = [];
    emit();
  },
};

/** The current picks as React state. */
export function useComparePicks(): readonly ComparePick[] {
  return useSyncExternalStore(subscribe, snapshot, snapshot);
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The ids from `?ids=a,b,c`: well-formed, de-duplicated, at most `COMPARE_MAX`. */
export function parseCompareIds(raw: string | string[] | undefined): string[] {
  const text = Array.isArray(raw) ? raw.join(',') : (raw ?? '');
  const out: string[] = [];
  for (const part of text.split(',')) {
    const id = part.trim().toLowerCase();
    if (UUID.test(id) && !out.includes(id)) out.push(id);
    if (out.length === COMPARE_MAX) break;
  }
  return out;
}

/** The route to the compare screen for these ids. */
export const comparePath = (ids: readonly string[]) =>
  `/products/compare?ids=${ids.map(encodeURIComponent).join(',')}`;
