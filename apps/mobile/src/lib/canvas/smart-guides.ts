import { scene, type Box } from '@tatva/core';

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
  /** The gaps that are equal, to draw. */
  gaps: SmartGap[];
}

/** One of two or more equal gaps: a bar between two items, in canvas units. */
export interface SmartGap {
  axis: 'x' | 'y';
  /** Along the axis. */
  from: number;
  to: number;
  /** Across it: the middle of what the two items share. */
  across: number;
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
  const none = { dx, dy, guides: [], spacing: null, gaps: [] };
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
  // An axis that met no edge may still land between, before or after two others at equal gaps.
  const ex = sx || others.length < 2 ? null : evenShift(moved, others, 'x', tol);
  const ey = sy || others.length < 2 ? null : evenShift(moved, others, 'y', tol);
  const shiftX = sx?.delta ?? ex ?? 0;
  const shiftY = sy?.delta ?? ey ?? 0;
  const landed: Box = { ...moved, x: moved.x + shiftX, y: moved.y + shiftY };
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
  const gaps =
    others.length >= 2 ? [...even(landed, others, 'x'), ...even(landed, others, 'y')] : [];
  return {
    dx: dx + shiftX,
    dy: dy + shiftY,
    guides: [...(sx ? [span('x', sx.at)] : []), ...(sy ? [span('y', sy.at)] : [])],
    spacing: gaps[0] ? Math.round(gaps[0].to - gaps[0].from) : null,
    gaps,
  };
}

const lo = (b: Box, axis: 'x' | 'y') => (axis === 'x' ? b.x : b.y);
const len = (b: Box, axis: 'x' | 'y') => (axis === 'x' ? b.w : b.h);
const hi = (b: Box, axis: 'x' | 'y') => lo(b, axis) + len(b, axis);
const other = (axis: 'x' | 'y') => (axis === 'x' ? 'y' : 'x');

/** The items in the same row (or column) as `box`: the two before it and the two after it. */
function row(box: Box, others: Box[], axis: 'x' | 'y') {
  const c = other(axis);
  const beside = others.filter((o) => lo(o, c) < hi(box, c) && hi(o, c) > lo(box, c));
  const before = beside.filter((o) => hi(o, axis) <= lo(box, axis) + 0.5);
  const after = beside.filter((o) => lo(o, axis) >= hi(box, axis) - 0.5);
  before.sort((a, b) => hi(b, axis) - hi(a, axis));
  after.sort((a, b) => lo(a, axis) - lo(b, axis));
  const next = (from: Box | undefined, list: Box[], up: boolean) =>
    from && list.find((o) => (up ? lo(o, axis) >= hi(from, axis) : hi(o, axis) <= lo(from, axis)));
  return {
    a: before[0],
    a2: next(before[0], before, false),
    b: after[0],
    b2: next(after[0], after, true),
  };
}

/** The smallest shift within `tol` that makes the gaps equal: between two, after two or before two. */
function evenShift(box: Box, others: Box[], axis: 'x' | 'y', tol: number): number | null {
  const { a, a2, b, b2 } = row(box, others, axis);
  const at = lo(box, axis);
  const goals: number[] = [];
  if (a && b) goals.push((hi(a, axis) + lo(b, axis) - len(box, axis)) / 2);
  if (a && a2) goals.push(hi(a, axis) + (lo(a, axis) - hi(a2, axis)));
  if (b && b2) goals.push(lo(b, axis) - (lo(b2, axis) - hi(b, axis)) - len(box, axis));
  const shifts = goals.map((g) => g - at).filter((d) => Math.abs(d) <= tol);
  return shifts.length ? shifts.reduce((m, d) => (Math.abs(d) < Math.abs(m) ? d : m)) : null;
}

/** The equal gaps round `box` where it stands now; none when they differ by a unit or more. */
function even(box: Box, others: Box[], axis: 'x' | 'y'): SmartGap[] {
  const { a, a2, b, b2 } = row(box, others, axis);
  const c = other(axis);
  const gap = (p: Box, q: Box): SmartGap => ({
    axis,
    from: hi(p, axis),
    to: lo(q, axis),
    across: (Math.max(lo(p, c), lo(q, c)) + Math.min(hi(p, c), hi(q, c))) / 2,
  });
  const same = (p: SmartGap, q: SmartGap) =>
    p.to - p.from > 1 && Math.abs(p.to - p.from - (q.to - q.from)) < 1;
  const pairs: [SmartGap, SmartGap][] = [];
  if (a && b) pairs.push([gap(a, box), gap(box, b)]);
  if (a && a2) pairs.push([gap(a2, a), gap(a, box)]);
  if (b && b2) pairs.push([gap(box, b), gap(b, b2)]);
  const out = new Map<number, SmartGap>();
  for (const [p, q] of pairs) if (same(p, q)) for (const g of [p, q]) out.set(g.from, g);
  return [...out.values()];
}

/** An equal gap in screen points: a bar with its two ends. */
export function gapOnScreen(g: SmartGap, v: { x: number; y: number; scale: number }) {
  const from = g.from * v.scale;
  const long = Math.max(1, (g.to - g.from) * v.scale);
  return g.axis === 'x'
    ? { left: v.x + from, top: v.y + g.across * v.scale - 4, width: long, height: 8 }
    : { left: v.x + g.across * v.scale - 4, top: v.y + from, width: 8, height: long };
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
