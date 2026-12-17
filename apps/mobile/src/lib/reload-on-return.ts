import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef } from 'react';

/**
 * Reads a page again when the member comes back to it from another screen, so what they did there
 * (a new plan, a photo, an approval) shows. The first time the page opens nothing is read twice,
 * and what is on screen stays until the new answer arrives.
 */
export function useReloadOnReturn(reload: () => void) {
  const latest = useRef(reload);
  useEffect(() => {
    latest.current = reload;
  });
  const seen = useRef(false);
  useFocusEffect(
    useCallback(() => {
      if (seen.current) latest.current();
      seen.current = true;
    }, []),
  );
}
