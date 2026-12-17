import { aspectValue, NO_CROP, type CropAspect, type CropInsets } from '../canvas';
import {
  cropFields,
  cropOf,
  flipOf,
  insetsFor,
  MIN_WINDOW,
  mirrorInsets,
  moveInsets,
  pictureArea,
  pictureBox,
  type FocusBox,
} from './crop';
import type { Rect, SceneElement } from './index';

/** SMC-04: one crop in progress, the same rules for the web overlay and the phone's crop screen. */
type El = SceneElement;

export const hasPicture = (e: El | undefined): e is El =>
  !!e && (e.type === 'image' || e.type === 'product') && typeof e.props.file_id === 'string';
export const canFade = (e: El | undefined): e is El =>
  !!e && ['image', 'product', 'shape', 'text', 'swatch'].includes(e.type);

/** The props after one flip; a picture that faces its own way again carries no key. */
export function flipProps(e: El, axis: 'x' | 'y'): Record<string, unknown> {
  const key = axis === 'x' ? 'flip_x' : 'flip_y';
  const { [key]: was, ...rest } = e.props;
  return was === true ? rest : { ...rest, [key]: true };
}

export function fadeProps(e: El, opacity: number): Record<string, unknown> {
  const { opacity: _o, ...rest } = e.props;
  const o = Math.min(1, Math.max(0, Math.round(opacity * 100) / 100));
  return o === 1 ? rest : { ...rest, opacity: o };
}

/** One crop in progress: the window as seen, and the whole picture's box from the item's corner. */
export interface CropStart {
  shown: CropInsets;
  full: Rect;
  /** Width over height of the whole picture as it is drawn here. */
  aspect: number;
  /** A product's window keeps the shape of the card's picture area. */
  fixed: number | null;
}

export function startCrop(e: El, natural: { w: number; h: number }): CropStart {
  const flip = flipOf(e.props);
  const stored = cropOf(e.props);
  const area = pictureArea(e);
  if (e.type === 'product') {
    const aspect = natural.w / natural.h;
    const fixed = area.w / area.h;
    const shown = stored ? mirrorInsets(stored, flip) : insetsFor(aspect, fixed);
    // Drawn in its own proportions over the card, the window covering the picture area's width.
    const w = area.w / (1 - shown.l - shown.r);
    const h = w / aspect;
    return { shown, full: { x: -shown.l * w, y: -shown.t * h, w, h }, aspect, fixed };
  }
  const shown = stored ? mirrorInsets(stored, flip) : NO_CROP;
  const full = pictureBox(area, shown);
  return { shown, full, aspect: full.w / full.h, fixed: null };
}

/** The window's own proportions as shares of the picture, for a shape; null leaves it free. */
export function lockFor(s: CropStart, shape: CropAspect): number | null {
  const target = s.fixed ?? (shape === 'free' ? null : aspectValue(shape));
  return target ? target / s.aspect : null;
}

/** The largest window of a shape, around the middle of the one there is. */
export function shapeWindow(s: CropStart, now: CropInsets, shape: CropAspect): CropInsets {
  const target = s.fixed ?? (shape === 'free' ? null : aspectValue(shape));
  return target ? insetsFor(s.aspect, target, boxOf(now)) : now;
}

const boxOf = (c: CropInsets) => ({ x: c.l, y: c.t, w: 1 - c.l - c.r, h: 1 - c.t - c.b });

/** F-62: the window code suggests for this shape, as the person sees the picture. */
export function suggestedWindow(
  s: CropStart,
  shape: CropAspect,
  focus: FocusBox | null,
  flip: { x: boolean; y: boolean },
): CropInsets | null {
  if (!focus) return null;
  const seen = mirrorInsets(
    { t: focus.y, l: focus.x, r: 1 - focus.x - focus.w, b: 1 - focus.y - focus.h },
    flip,
  );
  const target = s.fixed ?? (shape === 'free' ? null : aspectValue(shape));
  return target ? insetsFor(s.aspect, target, boxOf(seen)) : moveInsets(seen, 0, 0);
}

export const sameWindow = (a: CropInsets, b: CropInsets, within = 0.005) =>
  (['t', 'r', 'b', 'l'] as const).every((k) => Math.abs(a[k] - b[k]) < within);

/** The window made larger or smaller about its own middle, never past the picture. */
export function scaleInsets(c: CropInsets, factor: number): CropInsets {
  const { w, h } = boxOf(c);
  const f = Math.min(1 / w, 1 / h, Math.max(MIN_WINDOW / w, MIN_WINDOW / h, factor));
  const dw = (w - w * f) / 2;
  const dh = (h - h * f) / 2;
  // Against an edge there is no room on one side, so the other side takes it.
  const l = Math.min(Math.max(0, c.l + dw), 1 - w * f);
  const t = Math.min(Math.max(0, c.t + dh), 1 - h * f);
  return moveInsets({ l, t, r: 1 - l - w * f, b: 1 - t - h * f }, 0, 0);
}

/**
 * What one edit sends: the window and the flips as they are seen, or null when nothing changed.
 * A window left alone keeps the item's box exactly as it was.
 */
export function editFields(
  e: El,
  shown: CropInsets,
  flip: { x: boolean; y: boolean },
): ReturnType<typeof cropFields> | null {
  const was = flipOf(e.props);
  let turned = e;
  if (flip.x !== was.x) turned = { ...turned, props: flipProps(turned, 'x') };
  if (flip.y !== was.y) turned = { ...turned, props: flipProps(turned, 'y') };
  const stored = cropOf(e.props);
  const before = stored ? mirrorInsets(stored, flip) : NO_CROP;
  // A product without a crop opens on what its card can show, so applying it stores that window.
  const same = sameWindow(before, shown, 1e-6);
  if (same) return turned === e ? null : { props: turned.props };
  return cropFields(turned, shown);
}
