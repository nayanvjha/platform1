import { useEffect, useState } from 'react';
import { Animated, Easing } from 'react-native';
import { motion, space } from '@/theme';

/** How far the panel travels: enough to read as rising, little enough to be readable at once. */
const TRAVEL = space[32];
/**
 * How long the rise takes. At 120 ms its last frames moved the words by less than a pixel, yet kept
 * the sheet from resting within 300 ms of the touch when the window came late (UX-02 AC-4).
 */
const RISE_MS = 80;

/**
 * A sheet that must be up at the press (the Create menu, UX-02 AC-4). The phone's own window slide
 * holds the panel below the screen for its first frames; here the window appears at once and only
 * the panel moves, a short way, on the native side. The window stays until the panel has left.
 *
 * `armed` brings the window up with nothing to see in it, while the finger is still down: Android
 * takes about 0.2 s to make one (25 Dec 2026, RMX3782), and that is then done by the time it lifts.
 */
export function useQuickSlide(quick: boolean, visible: boolean, reduced: boolean, armed: boolean) {
  const [y] = useState(() => new Animated.Value(TRAVEL));
  const [opacity] = useState(() => new Animated.Value(0));
  const [held, setHeld] = useState(false);
  if (quick && (visible || armed) && !held) setHeld(true);

  useEffect(() => {
    if (!quick || !held || (armed && !visible)) return undefined;
    const to = (v: Animated.Value, toValue: number) =>
      Animated.timing(v, {
        toValue,
        duration: reduced ? 0 : visible ? RISE_MS : motion.press,
        easing: visible ? Easing.out(Easing.cubic) : Easing.in(Easing.cubic),
        useNativeDriver: true,
      });
    const run = Animated.parallel([to(y, visible ? 0 : TRAVEL), to(opacity, visible ? 1 : 0)]);
    run.start(({ finished }) => {
      if (finished && !visible) setHeld(false);
    });
    return () => run.stop();
  }, [quick, held, visible, armed, reduced, y, opacity]);

  return quick
    ? {
        shown: visible || armed || held,
        panel: { opacity, transform: [{ translateY: y }] },
        scrim: { opacity },
      }
    : { shown: visible, panel: null, scrim: null };
}
