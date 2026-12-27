/**
 * Zooming a picture inside a frame that stays still (AI-08): the picture is drawn moved by `x`, `y`
 * and then scaled about the frame's middle. Points and the frame share one unit, so the phone passes
 * pixels and the web fractions of the frame. No I/O.
 */

export interface PictureZoom {
  scale: number;
  x: number;
  y: number;
}
export interface ZoomPoint {
  x: number;
  y: number;
}
export interface ZoomFrame {
  w: number;
  h: number;
}

export const PICTURE_ZOOM_MAX = 4;
export const PICTURE_FIT: PictureZoom = { scale: 1, x: 0, y: 0 };

const between = (n: number, low: number, high: number) => Math.max(low, Math.min(high, n));

/** The nearest zoom that never shows past the picture's edge. */
export function boundZoom(z: PictureZoom, frame: ZoomFrame): PictureZoom {
  const scale = between(z.scale, 1, PICTURE_ZOOM_MAX);
  const mx = ((scale - 1) * frame.w) / 2;
  const my = ((scale - 1) * frame.h) / 2;
  // `+ 0` turns a negative zero into zero, so "at fit" is one value.
  return { scale, x: between(z.x, -mx, mx) + 0, y: between(z.y, -my, my) + 0 };
}

/**
 * Two fingers: what was between them stays between them. `from` is the zoom when they landed, with
 * their middle at `start`; `ratio` is how much further apart they are now, with their middle at `now`.
 */
export function pinchZoom(
  from: PictureZoom,
  frame: ZoomFrame,
  start: ZoomPoint,
  now: ZoomPoint,
  ratio: number,
): PictureZoom {
  const scale = between(from.scale * ratio, 1, PICTURE_ZOOM_MAX);
  const k = scale / from.scale;
  return boundZoom(
    {
      scale,
      x: now.x - frame.w / 2 - k * (start.x - frame.w / 2 - from.x),
      y: now.y - frame.h / 2 - k * (start.y - frame.h / 2 - from.y),
    },
    frame,
  );
}

/** Zooms to a scale with one point of the frame held still (a double tap, a wheel, a button). */
export const zoomAt = (
  from: PictureZoom,
  frame: ZoomFrame,
  at: ZoomPoint,
  scale: number,
): PictureZoom => pinchZoom(from, frame, at, at, scale / from.scale);
