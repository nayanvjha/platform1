import { describe, expect, it } from 'vitest';
import { canonicalGeometry, roundHalfAwayMm, sceneGeometryHash } from './canonical-geometry';
import { applyPlanCommand } from './commands';
import { goldenPlanFixtures } from './baseline/plan-fixtures';
import { BENCHMARK_HOME } from './benchmark-home';
import { twoFloorsWithStair } from './fixtures/two-floor';
import { canonicalJson } from './generate-v2/rng';
import { createBlankPlan } from './model';

/**
 * PS-04 (FR-7, AC-5): a second oracle in plain arithmetic. For axis-aligned rooms the corners of
 * every wall face and of the floor are the centre-line nodes plus or minus half the wall
 * thickness, so a bug in `wallFaces` that every writer would share shows here. TEST FIXTURES.
 */

const T = 230; // A typical 9-inch brick wall, so half thickness is 115 mm.
type Pt = [number, number];
const key = (p: Pt) => `${p[0]},${p[1]}`;
const set = (pts: Pt[]) => [...new Set(pts.map(key))].sort();

function room(w: number, h: number, x = 0, y = 0, plan = createBlankPlan('Oracle')) {
  let p = applyPlanCommand(plan, {
    type: 'add_rect_room',
    x_mm: x,
    y_mm: y,
    w_mm: w,
    h_mm: h,
    name: 'Room',
    room_type: 'bedroom',
  });
  for (const wall of p.walls)
    p = applyPlanCommand(p, { type: 'set_wall', id: wall.id, thickness_mm: T });
  return p;
}

/**
 * By hand, from the stored centre-line nodes (the room command rounds them): the outer and inner
 * face rectangles at plus or minus half the thickness, and the corner nodes themselves (a mitred
 * piece's outline runs through the centre-line corner).
 */
function byHand(plan: ReturnType<typeof room>) {
  const xs = plan.nodes.map((n) => n.x_mm);
  const ys = plan.nodes.map((n) => n.y_mm);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const t = T / 2;
  const rect = (d: number): Pt[] => [
    [x0 - d, y0 - d],
    [x1 + d, y0 - d],
    [x1 + d, y1 + d],
    [x0 - d, y1 + d],
  ];
  return { outer: rect(t), inner: rect(-t), nodes: rect(0) };
}

describe('canonical geometry against plain arithmetic (PS-04 FR-7)', () => {
  const cases: [number, number, number, number][] = [
    [4000, 3000, 0, 0],
    [3600, 3600, 0, 0],
    [5000, 2500, 1200, -800],
    [2700, 4200, -1500, 300],
    [3000.4, 3000.6, 0.5, -0.5],
    [6000, 4000, 0, 0],
    [2400, 2400, 500, 500],
    [7200, 3300, -3000, -2000],
    [3900, 2850, 10, 10],
  ];
  it.each(cases)(
    'a %s by %s room at (%s, %s): wall corners and floor equal the hand values',
    (w, h, x, y) => {
      const plan = room(w, h, x, y);
      const g = canonicalGeometry(plan);
      const { outer, inner, nodes } = byHand(plan);
      const r = (pts: Pt[]) => pts.map(([a, b]) => [roundHalfAwayMm(a), roundHalfAwayMm(b)] as Pt);
      const walls = g.filter((e) => e.kind === 'wall_piece');
      expect(walls).toHaveLength(4);
      expect(set(walls.flatMap((e) => e.polygon_mm))).toEqual(
        set([...r(outer), ...r(inner), ...r(nodes)]),
      );
      const floor = g.filter((e) => e.kind === 'floor');
      expect(floor).toHaveLength(1);
      expect(set(floor[0]!.polygon_mm)).toEqual(set(r(inner)));
      for (const e of g)
        for (const [a, b] of e.polygon_mm)
          expect(Number.isInteger(a) && Number.isInteger(b)).toBe(true);
    },
  );

  it('two rooms sharing a wall: the floors stop at the shared wall faces', () => {
    let p = room(4000, 3000);
    p = room(3000, 3000, 4000, 0, p);
    const floors = canonicalGeometry(p).filter((e) => e.kind === 'floor');
    expect(floors).toHaveLength(2);
    const xs = floors
      .map((f) => f.polygon_mm.map(([x]) => x))
      .map((v) => [Math.min(...v), Math.max(...v)])
      .sort((a, b) => a[0]! - b[0]!);
    expect(xs).toEqual([
      [115, 3885],
      [4115, 6885],
    ]);
  });

  it('rounds half away from zero, and the hash is stable and sensitive', async () => {
    expect([
      roundHalfAwayMm(2.5),
      roundHalfAwayMm(-2.5),
      roundHalfAwayMm(2.4),
      roundHalfAwayMm(-2.6),
    ]).toEqual([3, -3, 2, -3]);
    const a = room(4000, 3000);
    expect(await sceneGeometryHash(a)).toBe(await sceneGeometryHash(room(4000, 3000)));
    expect(await sceneGeometryHash(a)).not.toBe(await sceneGeometryHash(room(4001, 3000)));
    expect(await sceneGeometryHash(a)).toMatch(/^[0-9a-f]{64}$/);
  });

  it('the hashed text is the canonical text, for every kind of element', async () => {
    const kinds = new Set<string>();
    const tall = applyPlanCommand(twoFloorsWithStair(), {
      type: 'add_column',
      x_mm: 500,
      y_mm: 500,
      width_mm: 300,
      depth_mm: 450,
    });
    for (const scene of [...goldenPlanFixtures().map((f) => f.scene), BENCHMARK_HOME, tall]) {
      const g = canonicalGeometry(scene);
      for (const e of g) kinds.add(e.kind);
      expect(JSON.stringify(g)).toBe(canonicalJson(g));
    }
    expect([...kinds].sort()).toEqual([
      'column',
      'floor',
      'furniture',
      'opening',
      'stair',
      'wall_piece',
    ]);
    // The fingerprint stored files and approvals already carry: it may never move by accident.
    expect(await sceneGeometryHash(BENCHMARK_HOME)).toBe(
      '352adc472181e15f046c62978231b0bb61f1dc223c4062070cb001c8cb2f5120',
    );
  });

  it('every PS-01 benchmark plan gives whole-millimetre elements with unique ids and known kinds', () => {
    const kinds = new Set(['wall_piece', 'opening', 'floor', 'furniture', 'stair', 'column']);
    let total = 0;
    for (const { name, scene } of goldenPlanFixtures()) {
      const g = canonicalGeometry(scene);
      total += g.length;
      expect(new Set(g.map((e) => e.id)).size, name).toBe(g.length);
      for (const e of g) {
        expect(kinds.has(e.kind), `${name} ${e.id}`).toBe(true);
        expect(e.z1_mm >= e.z0_mm, `${name} ${e.id}`).toBe(true);
        for (const v of [...e.polygon_mm.flat(), e.z0_mm, e.z1_mm])
          expect(Number.isInteger(v), `${name} ${e.id}`).toBe(true);
      }
    }
    expect(total).toBeGreaterThan(100);
  });
});
