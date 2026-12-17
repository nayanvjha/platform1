/**
 * SMC-17: named motions for the Studio, moodboard and community screens, mapped to the existing
 * motion tokens (no new values). One helper for the web: the plan studio's reduced-motion check
 * (`apps/web/src/components/plan-studio/a11y/motion.ts`) re-exports from here.
 *
 * Under reduced motion every named motion collapses to zero duration and no transform, so callers
 * never branch on the setting themselves. It follows the operating system, unless a member chose
 * otherwise in their accessibility settings (SMC-29: `data-motion` on <html>).
 */
export const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';

/** True when the person asked for reduced motion. If the setting cannot be read: false. */
export function prefersReducedMotion(): boolean {
  const chosen =
    typeof document === 'undefined' ? undefined : document.documentElement.dataset.motion;
  if (chosen === 'reduce') return true;
  if (chosen === 'full') return false;
  try {
    return typeof window !== 'undefined' && window.matchMedia(REDUCED_MOTION_QUERY).matches;
  } catch {
    return false;
  }
}

export type SmcMotionName = 'enter' | 'exit' | 'press' | 'sheet' | 'reveal';

export interface SmcMotion {
  /** CSS duration, a token variable or `0ms`. */
  duration: string;
  /** CSS easing, a token variable or `linear`. */
  easing: string;
  /** Whether the motion may move or scale the element (false means fade only or nothing). */
  transform: boolean;
}

const MOTIONS: Record<SmcMotionName, SmcMotion> = {
  enter: {
    duration: 'var(--tv-motion-duration-lift)',
    easing: 'var(--tv-motion-easing-enter)',
    transform: true,
  },
  exit: {
    duration: 'var(--tv-motion-duration-colour)',
    easing: 'var(--tv-motion-easing-exit)',
    transform: true,
  },
  press: {
    duration: 'var(--tv-motion-duration-press)',
    easing: 'var(--tv-motion-easing-micro)',
    transform: true,
  },
  sheet: {
    duration: 'var(--tv-motion-duration-sheet)',
    easing: 'var(--tv-motion-easing-enter)',
    transform: true,
  },
  reveal: {
    duration: 'var(--tv-motion-duration-page)',
    easing: 'var(--tv-motion-easing-enter)',
    transform: false,
  },
};

const STILL: SmcMotion = { duration: '0ms', easing: 'linear', transform: false };

/** The named motion, or no motion at all when `reduced` is true. */
export function smcMotion(
  name: SmcMotionName,
  reduced: boolean = prefersReducedMotion(),
): SmcMotion {
  return reduced ? STILL : MOTIONS[name];
}

/** A CSS `transition` value for the named motion on the given properties. */
export function smcTransition(
  name: SmcMotionName,
  properties: readonly string[] = ['opacity', 'transform'],
  reduced: boolean = prefersReducedMotion(),
): string {
  const m = smcMotion(name, reduced);
  if (m.duration === '0ms') return 'none';
  const props = m.transform ? properties : properties.filter((p) => p !== 'transform');
  return props.map((p) => `${p} ${m.duration} ${m.easing}`).join(', ');
}
