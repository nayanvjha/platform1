import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef } from 'react';
import { AppState } from 'react-native';

/** PT-05 AC-7: what someone else adds shows within 30 seconds, so the read runs a little oftener. */
export const QUIET_REFRESH_MS = 20_000;

/**
 * Reads again while the screen is in front and the app is open, and at once when the app comes
 * back. It stops when the person leaves the screen or the app, so nothing runs in the background.
 */
export function useQuietRefresh(on: boolean, read: () => void, every = QUIET_REFRESH_MS) {
  const latest = useRef(read);
  useEffect(() => {
    latest.current = read;
  }, [read]);
  useFocusEffect(
    useCallback(() => {
      if (!on) return;
      let timer: ReturnType<typeof setInterval> | null = null;
      const stop = () => {
        if (timer) clearInterval(timer);
        timer = null;
      };
      const start = () => {
        stop();
        timer = setInterval(() => latest.current(), every);
      };
      if (AppState.currentState !== 'background') start();
      const sub = AppState.addEventListener('change', (s) => {
        if (s === 'active') {
          latest.current();
          start();
        } else if (s === 'background') stop();
      });
      return () => {
        stop();
        sub.remove();
      };
    }, [on, every]),
  );
}
