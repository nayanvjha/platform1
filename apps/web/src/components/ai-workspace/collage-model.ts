import { REFERENCE_PLACEMENT_MIN, type ReferencePlacement } from '@tatva/contracts';

/**
 * AHS-P06.5: the collage box on the photo, in 0 to 1 of the picture's width and height (the API
 * re-checks it and the worker pastes the item itself). Pure, so the pointer, the arrow keys and the
 * typed percentages all go through the same rules.
 */

/** Arrow keys move the box by 1 percent; with Shift, by 5. */
export const COLLAGE_STEP = 0.01;
export const COLLAGE_STEP_BIG = 0.05;

const round = (v: number) => Math.round(v * 10_000) / 10_000;

/** The box made valid: at least the minimum size, no larger than the picture, inside it. */
export function clampPlacement(p: ReferencePlacement): ReferencePlacement {
  const fin = (v: number, d: number) => (Number.isFinite(v) ? v : d);
  const w = Math.min(1, Math.max(REFERENCE_PLACEMENT_MIN, fin(p.w, 0.3)));
  const h = Math.min(1, Math.max(REFERENCE_PLACEMENT_MIN, fin(p.h, 0.3)));
  const x = Math.min(1 - w, Math.max(0, fin(p.x, 0)));
  const y = Math.min(1 - h, Math.max(0, fin(p.y, 0)));
  return { x: round(x), y: round(y), w: round(w), h: round(h) };
}

/** Moves the box, keeping its size and keeping it inside the picture. */
export function movePlacement(p: ReferencePlacement, dx: number, dy: number): ReferencePlacement {
  return clampPlacement({ ...p, x: p.x + dx, y: p.y + dy });
}

/** Resizes from the top-left corner, keeping the box inside the picture. */
export function resizePlacement(p: ReferencePlacement, dw: number, dh: number): ReferencePlacement {
  const w = Math.min(1 - p.x, Math.max(REFERENCE_PLACEMENT_MIN, p.w + dw));
  const h = Math.min(1 - p.y, Math.max(REFERENCE_PLACEMENT_MIN, p.h + dh));
  return clampPlacement({ ...p, w, h });
}

/**
 * The first box: centred, 30 percent of the picture's width, with the item's own proportions on
 * screen (`photoAspect` and `itemAspect` are width over height; unknown means square).
 */
export function defaultPlacement(photoAspect = 1, itemAspect = 1): ReferencePlacement {
  const w = 0.3;
  const h = Math.min(0.9, (w * photoAspect) / (itemAspect > 0 ? itemAspect : 1));
  return clampPlacement({ x: (1 - w) / 2, y: (1 - h) / 2, w, h });
}

/** Arrow key to a move, or null for any other key. */
export function arrowMove(key: string, shift: boolean): [number, number] | null {
  const s = shift ? COLLAGE_STEP_BIG : COLLAGE_STEP;
  switch (key) {
    case 'ArrowLeft':
      return [-s, 0];
    case 'ArrowRight':
      return [s, 0];
    case 'ArrowUp':
      return [0, -s];
    case 'ArrowDown':
      return [0, s];
    default:
      return null;
  }
}

/** The box as whole percentages for the typed fields. */
export function toPercents(p: ReferencePlacement): Record<keyof ReferencePlacement, number> {
  return {
    x: Math.round(p.x * 100),
    y: Math.round(p.y * 100),
    w: Math.round(p.w * 100),
    h: Math.round(p.h * 100),
  };
}

/** One typed percentage applied to the box (anything not a number leaves the box as it was). */
export function withPercent(
  p: ReferencePlacement,
  field: keyof ReferencePlacement,
  typed: string,
): ReferencePlacement {
  const v = Number(typed.trim().replace(/%$/, ''));
  if (typed.trim() === '' || !Number.isFinite(v)) return p;
  const next = { ...p, [field]: v / 100 };
  // A size change keeps the position where it can; a position change keeps the size.
  if (field === 'w' || field === 'h') {
    next.w = Math.min(next.w, 1);
    next.h = Math.min(next.h, 1);
    next.x = Math.min(next.x, 1 - Math.max(REFERENCE_PLACEMENT_MIN, next.w));
    next.y = Math.min(next.y, 1 - Math.max(REFERENCE_PLACEMENT_MIN, next.h));
  }
  return clampPlacement(next);
}
