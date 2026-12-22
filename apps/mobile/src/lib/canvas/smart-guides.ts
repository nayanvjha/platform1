import { equalSpacing, type Box } from '@tatva/core';
import { scene } from '@tatva/core';

/** MB-04 FR-3: edges and centres snap within this many screen points. */
export const SNAP_TOLERANCE_PT = 6;

export interface SmartGuide {
  axis: 'x' | 'y';
  /** Canvas units along the axis: a vertical line for x, a horizontal one for y. */
  at: number;
  /** Where the line starts and ends along the other axis, in canvas units. */
  from: number;
  to: number;
}

export interface SmartSnap {
  dx: number;
  dy: number;
  guides: SmartGuide[];
  /** The equal gap the moved box now shares with its neighbours, when there is one. */
  spacing: number | null;
}

const stops = (a: number, size: number) => [a, a + size / 2, a + size];

/** The closest line within `tol` to any of the three stops of the moving box, as a shift. */
function nearest(points: number[], lines: number[], tol: number) {
  let best: { delta: number; at: number } | null = null;
  for (const p of points)
    for (const l of lines) {
      const d = l - p;
      if (Math.abs(d) <= tol && (!best || Math.abs(d) < Math.abs(best.delta)))
        best = { delta: d, at: l };
    }
  return best;
}

/**
 * MB-04: while items move, their bounding box snaps to the edges and centres of the other items
 * beside them (same parent) and of the page or frame they sit in, within `SNAP_TOLERANCE_PT` screen
 * points at the current zoom. Hidden and moving items are not targets. Answers the snapped shift,
 * the lines to draw and any equal spacing. Off (`enabled` false): the finger's travel only.
 */
export function smartSnap(
  sc: scene.Scene,
  moving: readonly string[],
  dx: number,
  dy: number,
  zoom: number,
  enabled = true,
): SmartSnap {
  const none = { dx, dy, guides: [], spacing: null };
  if (!enabled || !moving.length) return none;
  const boxes = moving
    .map((id) => scene.absoluteRect(sc, id))
    .filter((r): r is scene.Rect => r !== null);
  if (!boxes.length) return none;
  const start = scene.unionRect(boxes)!;
  const moved: Box = { x: start.x + dx, y: start.y + dy, w: start.w, h: start.h };
  const parent = sc.get(moving[0]!)?.parent_id ?? null;
  const skip = new Set(moving);
  const others: Box[] = scene
    .childrenOf(sc, parent)
    .filter((e) => !skip.has(e.id) && !e.hidden)
    .map((e) => scene.absoluteRect(sc, e.id))
    .filter((r): r is scene.Rect => r !== null);
  const frame = parent ? scene.absoluteRect(sc, parent) : null;
  const targets = frame ? [...others, frame] : others;
  if (!targets.length) return none;
  const tol = SNAP_TOLERANCE_PT / Math.max(zoom, 0.01);
  const sx = nearest(
    stops(moved.x, moved.w),
    targets.flatMap((t) => stops(t.x, t.w)),
    tol,
  );
  const sy = nearest(
    stops(moved.y, moved.h),
    targets.flatMap((t) => stops(t.y, t.h)),
    tol,
  );
  const landed: Box = { ...moved, x: moved.x + (sx?.delta ?? 0), y: moved.y + (sy?.delta ?? 0) };
  const span = (axis: 'x' | 'y', at: number): SmartGuide => {
    const touching = targets.filter((t) =>
      axis === 'x' ? stops(t.x, t.w).includes(at) : stops(t.y, t.h).includes(at),
    );
    const all = [landed, ...touching];
    return axis === 'x'
      ? {
          axis,
          at,
          from: Math.min(...all.map((b) => b.y)),
          to: Math.max(...all.map((b) => b.y + b.h)),
        }
      : {
          axis,
          at,
          from: Math.min(...all.map((b) => b.x)),
          to: Math.max(...all.map((b) => b.x + b.w)),
        };
  };
  return {
    dx: dx + (sx?.delta ?? 0),
    dy: dy + (sy?.delta ?? 0),
    guides: [...(sx ? [span('x', sx.at)] : []), ...(sy ? [span('y', sy.at)] : [])],
    spacing:
      others.length >= 2
        ? (equalSpacing(landed, others, 'x', tol) ?? equalSpacing(landed, others, 'y', tol))
        : null,
  };
}

/** A guide in screen points for the overlay, given the view's offset and zoom. */
export function guideOnScreen(g: SmartGuide, v: { x: number; y: number; scale: number }) {
  return g.axis === 'x'
    ? {
        left: v.x + g.at * v.scale,
        top: v.y + g.from * v.scale,
        width: 1,
        height: (g.to - g.from) * v.scale,
      }
    : {
        left: v.x + g.from * v.scale,
        top: v.y + g.at * v.scale,
        width: (g.to - g.from) * v.scale,
        height: 1,
      };
}
