import { useCallback, useEffect, useRef, useState } from 'react';
import { useOnReconnect } from './connection';

/** The waits before a failed photo is asked for again, about three minutes in all. */
export const PHOTO_RETRY_MS = [5_000, 15_000, 45_000, 120_000] as const;

/**
 * A photo's "it failed" state that does not stick: on a weak network a photo asked for at the wrong
 * moment used to stay blank until the app was opened again. While it failed it is asked for again
 * after each wait, and when the connection returns. A photo that is really gone keeps its fallback.
 * Use it in place of `useState(false)`; `none` is the value that means "not failed".
 */
export function useFailedPhoto<T extends boolean | string | null>(
  none: T,
): [T, (failed: T) => void] {
  const [failed, setFailed] = useState<T>(none);
  const tries = useRef(0);
  const active = failed !== none;
  useEffect(() => {
    const wait = active ? PHOTO_RETRY_MS[tries.current] : undefined;
    if (wait === undefined) return;
    const timer = setTimeout(() => {
      tries.current += 1;
      setFailed(none);
    }, wait);
    return () => clearTimeout(timer);
  }, [active, none]);
  useOnReconnect(
    active,
    useCallback(() => {
      tries.current = 0;
      setFailed(none);
    }, [none]),
  );
  return [failed, setFailed];
}
