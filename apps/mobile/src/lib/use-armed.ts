import { useEffect, useState } from 'react';

/** A window that shows nothing must never outlive the touch that asked for it. */
const ARMED_FOR = 1000;

/**
 * True while a finger is on the control that opens a `quick` sheet, for a second at most, so the
 * sheet's window is ready by the time the finger lifts (UX-02 AC-4, MB-01 AC-1).
 */
export function useArmed(): [boolean, (down: boolean) => void] {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return undefined;
    const t = setTimeout(() => setArmed(false), ARMED_FOR);
    return () => clearTimeout(t);
  }, [armed]);
  return [armed, setArmed];
}
