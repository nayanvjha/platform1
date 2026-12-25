import { useCallback, useLayoutEffect, useRef } from 'react';

/**
 * A handler that keeps its identity while always running the newest `fn`, so a memoised button is
 * not drawn again just because its page was.
 */
export function useSteady<A extends unknown[] = []>(
  fn: ((...args: A) => void) | undefined,
): (...args: A) => void {
  const now = useRef(fn);
  useLayoutEffect(() => {
    now.current = fn;
  });
  return useCallback((...args: A) => now.current?.(...args), []);
}
