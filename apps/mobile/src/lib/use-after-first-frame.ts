import { useEffect, useState } from 'react';

/**
 * False for a page's first frame, then true. A long form draws what is on the screen first and the
 * fields below it a frame later, so the page itself appears sooner (HZ-09 AC-1, 500 ms; PS-06 AC-7, 300 ms).
 */
export function useAfterFirstFrame(): boolean {
  const [after, setAfter] = useState(false);
  useEffect(() => {
    const frame = requestAnimationFrame(() => setAfter(true));
    return () => cancelAnimationFrame(frame);
  }, []);
  return after;
}
