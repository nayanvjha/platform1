import { clampPitch, wrapYaw, type PlanOrbitView, type Point } from '@tatva/design';
import * as Device from 'expo-device';
import { Platform } from 'react-native';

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
 * - Detail: a phone that looks low-end opens the reduced view (solid walls only, no shading,
 *   outlines). The check reads the installed `expo-device` (total memory and the year class) and
 *   the plan's size; a phone it cannot read opens the full view, and slow frames during a drag
 *   switch it to the reduced view for the rest of the visit.
 *
 * Every threshold below is an estimate, to be adjusted only from the founder's phone walk.
 */

/** Degrees of turn per screen point of drag, across and up the screen (estimates). */
export const YAW_PER_PT = 0.4;
export const PITCH_PER_PT = 0.3;

/** Zoom limits for the pinch (1 is the whole floor). */
export const ZOOM = { min: 1, max: 4 } as const;

/** Under this much memory a phone is treated as low-end (estimate: 3 GiB). */
export const LOW_MEMORY_BYTES = 3 * 1024 ** 3;
/** A phone whose year class is older than this is treated as low-end (estimate). */
export const OLD_YEAR_CLASS = 2018;
/** Over this many faces the reduced view is used on every phone (estimate). */
export const REDUCED_FACE_COUNT = 1_500;
/** A drag whose middle frame gap is longer than this is too slow (estimate: about 20 frames a second). */
export const SLOW_FRAME_MS = 50;
/** Frame gaps measured before deciding. */
export const FRAME_SAMPLES = 12;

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

export interface DeviceProfile {
  os: string;
  /** Bytes, or null when the phone does not say. */
  totalMemory: number | null;
  yearClass: number | null;
}

/** What the installed `expo-device` reports about this phone. */
export function readDeviceProfile(): DeviceProfile {
  const mem = (Device as { totalMemory?: number | null }).totalMemory;
  const year = (Device as { deviceYearClass?: number | null }).deviceYearClass;
  return {
    os: Platform.OS,
    totalMemory: typeof mem === 'number' && mem > 0 ? mem : null,
    yearClass: typeof year === 'number' && year > 0 ? year : null,
  };
}

export type Detail = 'full' | 'reduced';

/** The detail a fresh 3D view opens with: reduced on a low-end phone or for a very large plan. */
export function chooseDetail(profile: DeviceProfile, faceCount: number): Detail {
  if (faceCount > REDUCED_FACE_COUNT) return 'reduced';
  if (profile.totalMemory !== null && profile.totalMemory < LOW_MEMORY_BYTES) return 'reduced';
  if (profile.yearClass !== null && profile.yearClass < OLD_YEAR_CLASS) return 'reduced';
  return 'full';
}

/** Gaps between drag frames, measured as a drag goes (touch time, never render time). */
export interface FrameClock {
  last: number;
  gaps: number[];
}

/** A fresh clock at the start of a drag. */
export const startFrames = (): FrameClock => ({ last: Date.now(), gaps: [] });

/** Records one drag frame and says whether the frames so far are too slow. */
export function recordFrame(clock: FrameClock): boolean {
  const t = Date.now();
  clock.gaps.push(t - clock.last);
  clock.last = t;
  return framesTooSlow(clock.gaps);
}

/** Whether the measured gaps between drag frames say the full view is too slow here. */
export function framesTooSlow(gaps: readonly number[]): boolean {
  if (gaps.length < FRAME_SAMPLES) return false;
  const sorted = [...gaps].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)]! > SLOW_FRAME_MS;
}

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
