import {
  BENCHMARK_HOME,
  applyPlanCommand,
  canonicalGeometry,
  createBlankPlan,
  planToGlb,
} from '@tatva/design';
import type { PlanScene } from '@tatva/contracts';
import { describe, expect, it } from 'vitest';
import { readGlb, type GlbElement } from './readers/read-glb';

/**
 * PS-04 part 2b (FR-5, FR-6, AC-1): the GLB Tatva writes, read back by an independent reader
 * (@gltf-transform, never the writer) and compared with the canonical geometry: every canonical
 * wall corner lies on an edge of that wall's 3D solids (openings add edges, never remove a
 * corner), 0 differences above 1 mm. Floors are reported, not yet required: the writer draws a
 * floor on the room's centre-line outline while the drawings and the canonical geometry use the
 * floor inside the wall faces (PS-04 part 3 corrects the writer). TEST FIXTURES only.
 */

type Seg = [[number, number], [number, number]];
function toSegment([x, y]: [number, number], [[ax, ay], [bx, by]]: Seg): number {
  const dx = bx - ax;
  const dy = by - ay;
  const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(x - (ax + t * dx), y - (ay + t * dy));
}

async function checkGlb(scene: PlanScene, tamper?: (els: GlbElement[]) => GlbElement[]) {
  const read = await readGlb(planToGlb(scene).glb);
  const els = tamper ? tamper(read) : read;
  const edgesOfWall = new Map<string, Seg[]>();
  for (const e of els) {
    const id = e.extras.wall_id;
    if (typeof id === 'string') edgesOfWall.set(id, [...(edgesOfWall.get(id) ?? []), ...e.edges]);
  }
  let missing = 0;
  let worst = 0;
  const missingIds = new Set<string>();
  for (const c of canonicalGeometry(scene).filter((x) => x.kind === 'wall_piece')) {
    const wallId = c.id.split('#')[0]!;
    const edges = edgesOfWall.get(wallId);
    if (!edges) {
      missingIds.add(wallId);
      continue;
    }
    for (const p of c.polygon_mm) {
      const d = Math.min(...edges.map((s) => toSegment(p, s)));
      worst = Math.max(worst, d);
      if (d > 1) missing += 1;
    }
  }
  return { missing_ids: [...missingIds], corners_off: missing, max_vertex_diff_mm: worst };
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

describe('GLB export against the canonical geometry (PS-04 part 2b)', () => {
  it.each(plans)(
    '%s: every wall id present, every wall corner on its solids, 0 differences above 1 mm',
    async (_, scene) => {
      const r = await checkGlb(scene);
      expect(r.missing_ids).toEqual([]);
      expect(r.corners_off).toBe(0);
      expect(r.max_vertex_diff_mm).toBeLessThanOrEqual(1);
    },
  );

  it('catches a 2 mm shift in one wall solid (mutation, AC-4)', async () => {
    const shift = (els: GlbElement[]) => {
      const i = els.findIndex((e) => typeof e.extras.wall_id === 'string');
      return els.map((e, k) =>
        k === i ? { ...e, edges: e.edges.map((s) => s.map(([x, y]) => [x + 2, y]) as Seg) } : e,
      );
    };
    const r = await checkGlb(plans[0]![1], shift);
    expect(r.corners_off).toBeGreaterThan(0);
  });

  it('known gap, pinned until PS-04 part 3: 3D floors sit on the centre line, half a wall off the drawings', async () => {
    // When the writer is corrected this fails: then delete this test and require floors above.
    const scene = plans[0]![1];
    const els = await readGlb(planToGlb(scene).glb);
    const floorEdges = els.filter((e) => e.extras.kind === 'floor').flatMap((e) => e.edges);
    const floor = canonicalGeometry(scene).find((e) => e.kind === 'floor')!;
    const worst = Math.max(
      ...floor.polygon_mm.map((p) => Math.min(...floorEdges.map((s) => toSegment(p, s)))),
    );
    expect(worst).toBeCloseTo(T / 2, 0); // measured: 115 mm, half the 230 mm wall
  });
});
