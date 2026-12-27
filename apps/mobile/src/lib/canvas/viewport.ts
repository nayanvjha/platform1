import { scene } from '@tatva/core';

/**
 * G-17: the phone canvas viewport (09_CANVAS sections 11 and 13): screen to canvas maths, zoom limits
 * (5 to 800 per cent, as the web), fit, and which elements are on screen (they load the display
 * picture; the rest load the thumbnail).
 */
export interface View {
  x: number;
  y: number;
  scale: number;
}
export const ZOOM_MIN = 0.05;
export const ZOOM_MAX = 8;
export const clampZoom = (z: number) => Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, z));
export const toCanvas = (v: View, sx: number, sy: number) => ({
  x: (sx - v.x) / v.scale,
  y: (sy - v.y) / v.scale,
});

/** Zoom by `factor` about a screen point, keeping that point still. */
export function zoomAt(v: View, factor: number, sx: number, sy: number): View {
  const scale = clampZoom(v.scale * factor);
  const k = scale / v.scale;
  return { scale, x: sx - (sx - v.x) * k, y: sy - (sy - v.y) * k };
}

/** Fit a rectangle (canvas units) into the screen with a margin. */
export function fitRect(r: scene.Rect | null, w: number, h: number, margin = 24): View {
  if (!r || r.w <= 0 || r.h <= 0) return { x: margin, y: margin, scale: 1 };
  const scale = clampZoom(Math.min((w - margin * 2) / r.w, (h - margin * 2) / r.h));
  return { scale, x: (w - r.w * scale) / 2 - r.x * scale, y: (h - r.h * scale) / 2 - r.y * scale };
}

/**
 * MB-04 FR-2: the view moved just enough that `r` stands whole inside `w` by `h`, for the room left
 * above a panel. It is moved, not zoomed, unless it is larger than that room.
 */
export function keepInView(v: View, r: scene.Rect, w: number, h: number, margin = 24): View {
  if (r.w * v.scale > w - margin * 2 || r.h * v.scale > h - margin * 2)
    return fitRect(r, w, h, margin);
  const shift = (at: number, long: number, room: number) =>
    at < margin ? margin - at : at + long > room - margin ? room - margin - at - long : 0;
  const dx = shift(v.x + r.x * v.scale, r.w * v.scale, w);
  const dy = shift(v.y + r.y * v.scale, r.h * v.scale, h);
  return dx || dy ? { ...v, x: v.x + dx, y: v.y + dy } : v;
}

/** The view with `r` in the middle, at the same zoom. */
export const centreOn = (v: View, r: scene.Rect, w: number, h: number): View => ({
  ...v,
  x: w / 2 - (r.x + r.w / 2) * v.scale,
  y: h / 2 - (r.y + r.h / 2) * v.scale,
});

export function visibleRect(v: View, w: number, h: number): scene.Rect {
  return { x: -v.x / v.scale, y: -v.y / v.scale, w: w / v.scale, h: h / v.scale };
}

/** G-17 gap: an element someone hid (on the web), or one inside a hidden group or frame. */
export function isHidden(sc: Map<string, scene.SceneElement>, id: string): boolean {
  for (
    let e = sc.get(id), n = 0;
    e && n < 64;
    e = e.parent_id ? sc.get(e.parent_id) : undefined, n++
  )
    if (e.hidden) return true;
  return false;
}

/** The top-most element under a canvas point (children before parents, by z), or null. */
export function hitTest(
  sc: Map<string, scene.SceneElement>,
  p: { x: number; y: number },
): string | null {
  const order = scene.drawOrder(sc);
  for (let i = order.length - 1; i >= 0; i--) {
    const e = order[i]!;
    if (isHidden(sc, e.id)) continue;
    const r = scene.absoluteRect(sc, e.id);
    if (r && p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h)
      return scene.selectable(sc, e.id);
  }
  return null;
}

/** 15 degree rotation snap, as the web. */
export const snapAngle = (deg: number) => Math.round(deg / 15) * 15;

export type HandleKind = 'resize' | 'rotate';

/** Where the two handles of a selected item sit on the screen: its corner, and above its middle. */
export function handleSpots(v: View, r: scene.Rect, gap: number) {
  return {
    resize: { x: v.x + (r.x + r.w) * v.scale, y: v.y + (r.y + r.h) * v.scale },
    rotate: { x: v.x + (r.x + r.w / 2) * v.scale, y: v.y + r.y * v.scale - gap },
  };
}

/** The handle a finger landed on, if any. The handles share the page's one drag, so they never
 * compete with it for the finger. */
export function handleAt(
  v: View,
  r: scene.Rect,
  p: { x: number; y: number },
  gap: number,
  target: number,
): HandleKind | null {
  const spots = handleSpots(v, r, gap);
  const half = target / 2;
  const on = (s: { x: number; y: number }) =>
    Math.abs(p.x - s.x) <= half && Math.abs(p.y - s.y) <= half;
  // On a small item the corner keeps to its own third, so a drag from the middle still moves it.
  const c = spots.resize;
  const corner =
    on(c) &&
    c.x - p.x <= Math.min(half, (r.w * v.scale) / 3) &&
    c.y - p.y <= Math.min(half, (r.h * v.scale) / 3);
  return corner ? 'resize' : on(spots.rotate) ? 'rotate' : null;
}

/** What an item becomes when a handle is dragged from `from` to `to` (screen points). A picture
 * keeps its proportions; turning follows the finger round the middle and snaps to 15 degrees. */
export function draggedBy(
  kind: HandleKind,
  el: scene.SceneElement,
  r: scene.Rect,
  v: View,
  from: { x: number; y: number },
  to: { x: number; y: number },
): { w: number; h: number } | { rotation: number } {
  if (kind === 'rotate') {
    const c = { x: v.x + (r.x + r.w / 2) * v.scale, y: v.y + (r.y + r.h / 2) * v.scale };
    const at = (p: { x: number; y: number }) => (Math.atan2(p.x - c.x, c.y - p.y) * 180) / Math.PI;
    const turned = snapAngle(el.rotation + at(to) - at(from));
    return { rotation: ((((turned + 180) % 360) + 360) % 360) - 180 };
  }
  const w = Math.max(8, el.w + (to.x - from.x) / v.scale);
  const h = Math.max(8, el.h + (to.y - from.y) / v.scale);
  if (el.type !== 'image') return { w: Math.round(w), h: Math.round(h) };
  const k = Math.max(w / el.w, h / el.h);
  return { w: Math.round(el.w * k), h: Math.round(el.h * k) };
}
