import { createContext, useContext, useEffect } from 'react';
import type { NativeGesture } from 'react-native-gesture-handler';

/**
 * The workspace page scrolls under a finger that may also be on the picture. The picture asks for
 * the finger through this: its pinch runs beside the page's own scroll, and the page holds still
 * while the picture is zoomed in or a part of it is being marked. Null where nothing scrolls (the
 * tablet's two columns).
 */
export const PageScroll = createContext<{
  gesture: NativeGesture;
  lock: (locked: boolean) => void;
} | null>(null);

export function usePageScrollLock(locked: boolean): NativeGesture | null {
  const page = useContext(PageScroll);
  const lock = page?.lock;
  useEffect(() => {
    if (!locked || !lock) return;
    lock(true);
    return () => lock(false);
  }, [locked, lock]);
  return page?.gesture ?? null;
}

/** Holds the page still for as long as it is on screen. */
export function HoldPageStill() {
  usePageScrollLock(true);
  return null;
}
