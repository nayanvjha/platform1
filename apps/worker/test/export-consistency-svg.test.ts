import {
  BENCHMARK_HOME,
  applyPlanCommand,
  canonicalGeometry,
  createBlankPlan,
  planSvg,
} from '@tatva/design';
import type { PlanScene } from '@tatva/contracts';
import { describe, expect, it } from 'vitest';
import { readSvg, type SvgPolygon } from './readers/read-svg';

/**
 * PS-04 part 5 (FR-9, AC-1): the 2D drawing (the SVG the web and phone show and the PDF sheet
 * carries), read back by an independent reader and compared with the canonical geometry: every
 * wall id present, none extra, every canonical wall corner on that wall's drawn polygons, 0
 * differences above 1 mm (the drawing rounds to 0.1 mm). TEST FIXTURES only.
 */
type Pt = [number, number];
function toOutline([x, y]: Pt, poly: Pt[]): number {
  let d = Infinity;
  poly.forEach(([ax, ay], k) => {
    const [bx, by] = poly[(k + 1) % poly.length]!;
    const [dx, dy] = [bx - ax, by - ay];
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
    d = Math.min(d, Math.hypot(x - (ax + t * dx), y - (ay + t * dy)));
  });
  return d;
}

function checkSvg(scene: PlanScene, tamper?: (p: SvgPolygon[]) => SvgPolygon[]) {
  const read = readSvg(planSvg(scene)).polygons.filter((p) => p.className.includes('wall-face'));
  const polys = tamper ? tamper(read) : read;
  const byWall = new Map<string, Pt[][]>();
  for (const p of polys)
    if (p.wall_id) byWall.set(p.wall_id, [...(byWall.get(p.wall_id) ?? []), p.points]);
  const pieces = canonicalGeometry(scene).filter(
    (c) => c.kind === 'wall_piece' && c.level_id === scene.levels[0]!.id,
  );
  const missing = new Set<string>();
  let off = 0;
  let worst = 0;
  for (const c of pieces) {
    const id = c.id.split('#')[0]!;
    const outlines = byWall.get(id);
    if (!outlines) {
      missing.add(id);
      continue;
    }
    for (const p of c.polygon_mm) {
      const d = Math.min(...outlines.map((o) => toOutline(p, o)));
      worst = Math.max(worst, d);
      if (d > 1) off += 1;
    }
  }
  const expected = new Set(pieces.map((c) => c.id.split('#')[0]!));
  return {
    missing_ids: [...missing],
    extra_ids: [...byWall.keys()].filter((k) => !expected.has(k)),
    corners_off: off,
    max_vertex_diff_mm: worst,
  };
}

const T = 230;
const room = (p: PlanScene, w: number, h: number, x = 0, y = 0) =>
  applyPlanCommand(p, {
    type: 'add_rect_room',
    x_mm: x,
    y_mm: y,
    w_mm: w,
    h_mm: h,
    name: 'R',
    room_type: 'bedroom',
  });
const thick = (p: PlanScene) =>
  p.walls.reduce((q, w) => applyPlanCommand(q, { type: 'set_wall', id: w.id, thickness_mm: T }), p);
let grid = createBlankPlan('X joins');
for (const [x, y] of [
  [0, 0],
  [4000, 0],
  [0, 3000],
  [4000, 3000],
] as const)
  grid = room(grid, 4000, 3000, x, y);

const plans: [string, PlanScene][] = [
  ['one room (L joins)', thick(room(createBlankPlan('L'), 4000, 3000))],
  ['two rooms (T joins)', thick(room(room(createBlankPlan('T'), 4000, 3000), 3000, 3000, 4000))],
  ['2 by 2 grid (X joins)', thick(grid)],
  ['benchmark home', BENCHMARK_HOME],
];

describe('SVG drawing against the canonical geometry (PS-04 part 5)', () => {
  it.each(plans)(
    '%s: every wall id present, none extra, 0 corners more than 1 mm off',
    (_, scene) => {
      const r = checkSvg(scene);
      expect(r.missing_ids).toEqual([]);
      expect(r.extra_ids).toEqual([]);
      expect(r.corners_off).toBe(0);
      expect(r.max_vertex_diff_mm).toBeLessThanOrEqual(1);
    },
  );

  it('the drawing is in plan millimetres (viewBox covers the walls)', () => {
    const { viewBox } = readSvg(planSvg(plans[0]![1]));
    expect(viewBox).toHaveLength(4);
    expect(viewBox[2]!).toBeGreaterThan(4000);
  });

  it('catches a 2 mm shift and a lost wall id (mutations, AC-4)', () => {
    const shift = (ps: SvgPolygon[]) =>
      ps.map((p, k) =>
        k === 0 ? { ...p, points: p.points.map(([x, y]) => [x + 2, y] as Pt) } : p,
      );
    expect(checkSvg(plans[0]![1], shift).corners_off).toBeGreaterThan(0);
    const untag = (ps: SvgPolygon[]) =>
      ps.map((p) => (p.wall_id === ps[0]!.wall_id ? { ...p, wall_id: null } : p));
    expect(checkSvg(plans[0]![1], untag).missing_ids).toHaveLength(1);
  });
});
