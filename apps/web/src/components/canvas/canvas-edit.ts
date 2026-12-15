import {
  CANVAS_CROP_SHAPES,
  type CanvasCropShape,
  type CanvasElementCreate,
} from '@tatva/contracts';
import { aspectValue, NO_CROP, scene, type CropInsets } from '@tatva/core';

/** SMC-04: what the web's selection bar and crop overlay work out, without a page. */
type El = scene.SceneElement;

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
  full: scene.Rect;
  /** Width over height of the whole picture as it is drawn here. */
  aspect: number;
  /** A product's window keeps the shape of the card's picture area. */
  fixed: number | null;
}

export function startCrop(e: El, natural: { w: number; h: number }): CropStart {
  const flip = scene.flipOf(e.props);
  const stored = scene.cropOf(e.props);
  const area = scene.pictureArea(e);
  if (e.type === 'product') {
    const aspect = natural.w / natural.h;
    const fixed = area.w / area.h;
    const shown = stored ? scene.mirrorInsets(stored, flip) : scene.insetsFor(aspect, fixed);
    // Drawn in its own proportions over the card, the window covering the picture area's width.
    const w = area.w / (1 - shown.l - shown.r);
    const h = w / aspect;
    return { shown, full: { x: -shown.l * w, y: -shown.t * h, w, h }, aspect, fixed };
  }
  const shown = stored ? scene.mirrorInsets(stored, flip) : NO_CROP;
  const full = scene.pictureBox(area, shown);
  return { shown, full, aspect: full.w / full.h, fixed: null };
}

/** The window's own proportions as shares of the picture, for a shape; null leaves it free. */
export function lockFor(s: CropStart, shape: CanvasCropShape): number | null {
  const target = s.fixed ?? (shape === 'free' ? null : aspectValue(shape));
  return target ? target / s.aspect : null;
}

/** The largest window of a shape, around the middle of the one there is. */
export function shapeWindow(s: CropStart, now: CropInsets, shape: CanvasCropShape): CropInsets {
  const target = s.fixed ?? (shape === 'free' ? null : aspectValue(shape));
  return target ? scene.insetsFor(s.aspect, target, boxOf(now)) : now;
}

const boxOf = (c: CropInsets) => ({ x: c.l, y: c.t, w: 1 - c.l - c.r, h: 1 - c.t - c.b });

/** F-62: the window code suggests for this shape, as the person sees the picture. */
export function suggestedWindow(
  s: CropStart,
  shape: CanvasCropShape,
  focus: scene.FocusBox | null,
  flip: { x: boolean; y: boolean },
): CropInsets | null {
  if (!focus) return null;
  const seen = scene.mirrorInsets(
    { t: focus.y, l: focus.x, r: 1 - focus.x - focus.w, b: 1 - focus.y - focus.h },
    flip,
  );
  const target = s.fixed ?? (shape === 'free' ? null : aspectValue(shape));
  return target ? scene.insetsFor(s.aspect, target, boxOf(seen)) : scene.moveInsets(seen, 0, 0);
}

export const sameWindow = (a: CropInsets, b: CropInsets) =>
  (['t', 'r', 'b', 'l'] as const).every((k) => Math.abs(a[k] - b[k]) < 0.005);

export const SHAPES = CANVAS_CROP_SHAPES;

const KIND: Record<string, string> = {
  image: 'A picture',
  product: 'A product',
  plan_snapshot: 'A plan',
  video: 'A video',
  frame: 'A frame',
};
/** What a person calls a pasted item: its own words first. */
export function pasteName(e: Pick<CanvasElementCreate, 'type' | 'props'> | undefined): string {
  const p = e?.props ?? {};
  const words = [p.name, p.title, p.alt].find(
    (v): v is string => typeof v === 'string' && v.trim().length > 0,
  );
  return words ? words.trim().slice(0, 60) : (KIND[e?.type ?? ''] ?? 'An item');
}
