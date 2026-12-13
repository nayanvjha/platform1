/**
 * "Reduce motion" (DS-030, WCAG 2.2 SC 2.3.3 good practice; the CSS rules are in
 * `studio.module.css`). If the setting cannot be read, motion stays as it is today.
 */
// SMC-17: one reduced-motion helper for the web, shared with the Studio and community layer.
export { prefersReducedMotion, REDUCED_MOTION_QUERY } from '@tatva/ui-web/smc';

/** Walkthrough steps when motion is reduced: each key press jumps instead of gliding. */
export const WALK_STEP_M = 0.5;
export const WALK_TURN_RAD = Math.PI / 12;
