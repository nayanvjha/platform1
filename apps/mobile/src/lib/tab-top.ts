import { useEffect, useRef } from 'react';
import type { ScrollView } from 'react-native';
import { useReducedMotion } from './use-reduced-motion';

/**
 * Pressing the tab you are on takes its page back to the top. The tab bar says which tab was
 * pressed again; the page of that tab scrolls. Pages stay mounted behind each other, so each
 * listens under its own route name only.
 */
const listeners = new Map<string, Set<() => void>>();

export function tabPressedAgain(tab: string): void {
  listeners.get(tab)?.forEach((go) => go());
}

/** The ref for a tab page's own scroll view; without a name it does nothing. */
export function useTabTop(tab?: string) {
  const ref = useRef<ScrollView>(null);
  const still = useReducedMotion();
  useEffect(() => {
    if (!tab) return;
    const go = () => ref.current?.scrollTo({ y: 0, animated: !still });
    const set = listeners.get(tab) ?? new Set();
    listeners.set(tab, set);
    set.add(go);
    return () => {
      set.delete(go);
    };
  }, [tab, still]);
  return ref;
}
