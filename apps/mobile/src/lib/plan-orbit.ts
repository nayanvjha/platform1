import { clampPitch, wrapYaw, type PlanOrbitView, type Point } from '@tatva/design';

/**
 * Design parity P4.2 (065): the phone's orbit 3D view, as pure helpers. Drawn with the installed
 * `react-native-svg` and `react-native-gesture-handler` only: no 3D library and no new native
 * module, so it ships as an app update on the current store build.
 *
 * - Orbit: a one-finger drag turns the view (across the screen) and tilts it (up and down the
 *   screen, kept inside the engine's pitch limits). A pinch zooms and a two-finger drag moves the
 *   view, as on the 2D plan. Angles are whole degrees, so a drag that moves less than a degree
 *   draws nothing new.
 * - Tap: the screen point is taken back through the zoom and move and the SVG fit to a point of
 *   the projected view, and the engine finds the floor under it (`orbitRoomAt`).
 * - Detail and device tier: `plan-3d-tier.ts` (AHS-P08.2 step 3 split this file in two, doc 08
 *   section 3; the code moved unchanged).
 *
 * Every threshold below is an estimate, to be adjusted only from the founder's phone walk.
 */

/** Degrees of turn per screen point of drag, across and up the screen (estimates). */
export const YAW_PER_PT = 0.4;
export const PITCH_PER_PT = 0.3;

/** Zoom limits for the pinch (1 is the whole floor). */
export const ZOOM = { min: 1, max: 4 } as const;

/** The view after a drag of (dx, dy) screen points from `start`. */
export function orbitAfterDrag(start: PlanOrbitView, dx: number, dy: number): PlanOrbitView {
  return {
    yaw_deg: Math.round(wrapYaw(start.yaw_deg - dx * YAW_PER_PT)),
    pitch_deg: Math.round(clampPitch(start.pitch_deg + dy * PITCH_PER_PT)),
  };
}

/** The zoom after a pinch of `scale` from `start`, inside the limits. */
export const zoomAfterPinch = (start: number, scale: number): number =>
  Math.min(ZOOM.max, Math.max(ZOOM.min, start * scale));

/** The screen side of the view: zoom about the frame's centre, then a move in screen points. */
export interface Screen3D {
  zoom: number;
  tx: number;
  ty: number;
}

export const SCREEN_HOME: Screen3D = { zoom: 1, tx: 0, ty: 0 };

/**
 * The move after a two-finger drag of (dx, dy) from `start`, kept so the middle of the view stays
 * on the frame (at most half the zoomed frame each way).
 */
export function panAfterDrag(
  start: Screen3D,
  dx: number,
  dy: number,
  width: number,
  height: number,
): Screen3D {
  const mx = (width * start.zoom) / 2;
  const my = (height * start.zoom) / 2;
  return {
    zoom: start.zoom,
    tx: Math.min(mx, Math.max(-mx, start.tx + dx)),
    ty: Math.min(my, Math.max(-my, start.ty + dy)),
  };
}

/** The projected view's frame (`planOrbitFit`) laid in a frame of `width` by `height` points. */
export interface Frame3D {
  fit: { minX: number; minY: number; w: number; h: number };
  width: number;
  height: number;
}

/** The SVG "meet" fit: points per view unit and the left and top margins. */
function meet({ fit, width, height }: Frame3D) {
  const k = Math.min(width / fit.w, height / fit.h);
  return { k, ox: (width - fit.w * k) / 2, oy: (height - fit.h * k) / 2 };
}

/** A point of the projected view to a screen point inside the frame. */
export function viewToScreen(frame: Frame3D, screen: Screen3D, v: Point): Point {
  const { k, ox, oy } = meet(frame);
  const qx = ox + (v.x - frame.fit.minX) * k;
  const qy = oy + (v.y - frame.fit.minY) * k;
  const cx = frame.width / 2;
  const cy = frame.height / 2;
  return {
    x: cx + screen.tx + screen.zoom * (qx - cx),
    y: cy + screen.ty + screen.zoom * (qy - cy),
  };
}

/** A screen point inside the frame back to a point of the projected view. */
export function screenToView(frame: Frame3D, screen: Screen3D, p: Point): Point {
  const { k, ox, oy } = meet(frame);
  const cx = frame.width / 2;
  const cy = frame.height / 2;
  const qx = cx + (p.x - cx - screen.tx) / screen.zoom;
  const qy = cy + (p.y - cy - screen.ty) / screen.zoom;
  return { x: frame.fit.minX + (qx - ox) / k, y: frame.fit.minY + (qy - oy) / k };
}
