import { clampInsets, cropToAspect, MAX_INSET, NO_CROP, type CropInsets } from '../canvas';
import type { Rect, SceneElement } from './index';

/**
 * SMC-04 (F-45, F-62): crop, flip and opacity on the Creative Canvas. They are props on existing
 * elements, so they undo, merge and stay in versions like any other prop, and the file itself is
 * never changed. One formula places a cropped picture on the web, the phone, the shared viewer and
 * the export. Pure: no drawing, no files.
 *
 * `crop` is stored in the picture's own space. "Shown" insets are what a person sees: the same
 * insets mirrored when the picture is flipped.
 */

/** A product card's picture takes this share of its height; the words take the rest. */
export const CARD_PICTURE_SHARE = 0.66;

const n01 = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const round = (v: number, places = 4) => {
  const k = 10 ** places;
  return Math.round(v * k) / k + 0;
};

/** The stored crop, made safe to draw, or null when the whole picture shows. */
export function cropOf(props: Record<string, unknown>): CropInsets | null {
  const c = props.crop as Partial<CropInsets> | null | undefined;
  if (!c || typeof c !== 'object') return null;
  if (!n01(c.t) || !n01(c.r) || !n01(c.b) || !n01(c.l)) return null;
  const safe = clampInsets({ t: c.t, r: c.r, b: c.b, l: c.l });
  return safe.t || safe.r || safe.b || safe.l ? safe : null;
}

export const flipOf = (props: Record<string, unknown>) => ({
  x: props.flip_x === true,
  y: props.flip_y === true,
});

/** 0 to 1; anything that is not a number draws solid. */
export function opacityOf(props: Record<string, unknown>): number {
  return n01(props.opacity) ? Math.min(1, Math.max(0, props.opacity)) : 1;
}

/**
 * Where the whole picture lies, relative to the box its crop window fills. Draw the picture there
 * and clip to the box.
 */
export function pictureBox(target: { w: number; h: number }, crop: CropInsets | null): Rect {
  const c = crop ?? NO_CROP;
  const w = target.w / (1 - c.l - c.r);
  const h = target.h / (1 - c.t - c.b);
  return { x: -c.l * w + 0, y: -c.t * h + 0, w, h };
}

/** The key of one picture as the export cuts it: the file, and the crop when there is one. */
export const pictureKey = (fileId: string, crop: CropInsets | null): string =>
  crop ? `${fileId}|${crop.t},${crop.r},${crop.b},${crop.l}` : fileId;

/** The crop window in whole pixels of a picture of `size`, at least one pixel each way. */
export function cropPixels(
  size: { w: number; h: number },
  crop: CropInsets,
): { left: number; top: number; width: number; height: number } {
  const c = clampInsets(crop);
  const left = Math.min(size.w - 1, Math.round(size.w * c.l));
  const top = Math.min(size.h - 1, Math.round(size.h * c.t));
  return {
    left,
    top,
    width: Math.max(1, Math.min(size.w - left, Math.round(size.w * (1 - c.l - c.r)))),
    height: Math.max(1, Math.min(size.h - top, Math.round(size.h * (1 - c.t - c.b)))),
  };
}

/** Stored insets to shown insets and back (a mirror is its own inverse). */
export function mirrorInsets(c: CropInsets, flip: { x: boolean; y: boolean }): CropInsets {
  return {
    t: flip.y ? c.b : c.t,
    b: flip.y ? c.t : c.b,
    l: flip.x ? c.r : c.l,
    r: flip.x ? c.l : c.r,
  };
}

/** Slides the window, never past the picture's edge; its size stays. */
export function moveInsets(c: CropInsets, dx: number, dy: number): CropInsets {
  const x = Math.min(c.r, Math.max(-c.l, dx));
  const y = Math.min(c.b, Math.max(-c.t, dy));
  return tidy({ t: c.t + y, b: c.b - y, l: c.l + x, r: c.r - x });
}

/** The smallest window side, as a share of the picture. */
export const MIN_WINDOW = round(1 - MAX_INSET);

export type CropEdge = 't' | 'r' | 'b' | 'l';

/**
 * Moves one or two edges by a share of the picture. `lock` keeps the window's shape: its width over
 * its height, both as shares of the picture. The opposite corner stays where it is.
 */
export function resizeInsets(
  c: CropInsets,
  edges: readonly CropEdge[],
  dx: number,
  dy: number,
  lock: number | null = null,
): CropInsets {
  const west = edges.includes('l');
  const north = edges.includes('t');
  const across = west || edges.includes('r');
  const down = north || edges.includes('b');
  const maxW = west ? 1 - c.r : 1 - c.l;
  const maxH = north ? 1 - c.b : 1 - c.t;
  const keep = (v: number, hi: number) => Math.min(hi, Math.max(MIN_WINDOW, v));
  let w = 1 - c.l - c.r;
  let h = 1 - c.t - c.b;
  if (across) w = keep(w + (west ? -dx : dx), maxW);
  if (down) h = keep(h + (north ? -dy : dy), maxH);
  if (lock) {
    if (across) h = w / lock;
    else w = h * lock;
    const k = Math.min(1, maxW / w, maxH / h);
    const grow = Math.max(1, MIN_WINDOW / (w * k), MIN_WINDOW / (h * k));
    if (grow > 1 && (w * k * grow > maxW || h * k * grow > maxH)) return c;
    w *= k * grow;
    h *= k * grow;
  }
  return tidy({
    l: west ? 1 - c.r - w : c.l,
    r: west ? c.r : 1 - c.l - w,
    t: north ? 1 - c.b - h : c.t,
    b: north ? c.b : 1 - c.t - h,
  });
}

/** A part of a picture worth keeping, as shares of it (`file_features.focus_box`). */
export interface FocusBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * The largest window of `target` shape (width over height), placed as near as it can be to the
 * middle of `focus`; centred without one. The same picture and shape always give the same window.
 */
export function insetsFor(
  imageAspect: number,
  target: number,
  focus: FocusBox | null = null,
): CropInsets {
  const c = cropToAspect(imageAspect, target);
  if (!focus) return tidy(c);
  const w = 1 - c.l - c.r;
  const h = 1 - c.t - c.b;
  return moveInsets(
    c,
    focus.x + focus.w / 2 - (c.l + w / 2),
    focus.y + focus.h / 2 - (c.t + h / 2),
  );
}

function tidy(c: CropInsets): CropInsets {
  return clampInsets({ t: round(c.t), r: round(c.r), b: round(c.b), l: round(c.l) });
}

/** The size of the area an element shows its picture in. */
export const pictureArea = (e: Pick<SceneElement, 'type' | 'w' | 'h'>) => ({
  w: e.w,
  h: e.type === 'product' ? e.h * CARD_PICTURE_SHARE : e.h,
});

/**
 * The one update that applies a crop. A picture's pixels stay where they are and its box becomes
 * the window, turned with the element about its top left corner; a product card keeps its box.
 * `shown` is the window as the person sees it, flips included.
 */
export function cropFields(
  e: SceneElement,
  shown: CropInsets,
): { props: Record<string, unknown>; x?: number; y?: number; w?: number; h?: number } {
  const flip = flipOf(e.props);
  const next = tidy(shown);
  const none = !next.t && !next.r && !next.b && !next.l;
  const props = { ...e.props, crop: none ? null : mirrorInsets(next, flip) };
  if (e.type === 'product') return { props };
  const before = cropOf(e.props);
  const full = pictureBox(e, before ? mirrorInsets(before, flip) : null);
  const dx = full.x + full.w * next.l;
  const dy = full.y + full.h * next.t;
  const a = (e.rotation * Math.PI) / 180;
  return {
    props,
    x: round(e.x + dx * Math.cos(a) - dy * Math.sin(a), 2),
    y: round(e.y + dx * Math.sin(a) + dy * Math.cos(a), 2),
    w: round(Math.max(1, full.w * (1 - next.l - next.r)), 2),
    h: round(Math.max(1, full.h * (1 - next.t - next.b)), 2),
  };
}
