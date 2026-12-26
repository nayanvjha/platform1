import { useReducedMotion } from './use-reduced-motion';

type PageAnimation = 'default' | 'slide_from_bottom' | 'fade';

/**
 * How a page comes in: as given, or at once when the member or the phone asked for less motion
 * (UX-03 AC-4). The phone's own page slide does not follow Android's "Remove animations" by itself.
 */
export function usePageMotion(): (animation?: PageAnimation) => PageAnimation | 'none' {
  const reduced = useReducedMotion();
  return (animation = 'default') => (reduced ? 'none' : animation);
}
