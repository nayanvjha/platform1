import { useCallback, useEffect, useRef, useState } from 'react';

/** Long enough for the panel to be over the button before the sign goes. */
const HOLD_MS = 1000;

/**
 * Save answers the finger (CM-3, 300 ms): the button shows its busy sign first, then the work that
 * draws the save panel starts on the next frame. Without this the page looked untouched for 0.27 s
 * and "Saving" could be read only at 0.43 s (measured on the test phone, 26 Dec 2026).
 */
export function usePressBusy(run: (() => void) | undefined, on = true): [boolean, () => void] {
  const [busy, setBusy] = useState(false);
  const latest = useRef(run);
  const frame = useRef<number | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    latest.current = run;
  });
  useEffect(
    () => () => {
      if (frame.current !== null) cancelAnimationFrame(frame.current);
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );
  const press = useCallback(() => {
    if (!on) {
      latest.current?.();
      return;
    }
    if (frame.current !== null) return;
    setBusy(true);
    frame.current = requestAnimationFrame(() => {
      frame.current = null;
      latest.current?.();
    });
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setBusy(false), HOLD_MS);
  }, [on]);
  return [busy, press];
}
