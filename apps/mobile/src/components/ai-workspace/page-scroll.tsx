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
  /** A part of the picture is being marked: the sheet rests and the page shows the picture's top. */
  mark: (marking: boolean) => void;
  /** A new picture is ready: a full sheet comes down to half and the page shows the picture's top. */
  show: () => void;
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

/**
 * Holds the page still for as long as it is on screen, with the picture and its marking tools in
 * view: a page left scrolled would lock with the tools behind the title bar.
 */
export function HoldPageStill() {
  usePageScrollLock(true);
  const mark = useContext(PageScroll)?.mark;
  useEffect(() => {
    if (!mark) return;
    mark(true);
    return () => mark(false);
  }, [mark]);
  return null;
}

/**
 * Brings the picture into view once, when it mounts: a preview made from the full sheet was ready
 * behind that very sheet. Give it a new key for each picture to show.
 */
export function ShowPicture() {
  const show = useContext(PageScroll)?.show;
  useEffect(() => show?.(), [show]);
  return null;
}
