import {
  BENCHMARK_HOME,
  applyPlanCommand,
  canonicalGeometry,
  createBlankPlan,
  planIfc,
} from '@tatva/design';
import type { PlanScene } from '@tatva/contracts';
import { describe, expect, it } from 'vitest';
import { readIfc, type IfcElement } from './readers/read-ifc';

/**
 * PS-04 part 4 (FR-4, FR-5, FR-6, AC-1): the IFC Tatva writes, read back by an independent reader
 * (`web-ifc`, never the writer) and compared with the canonical geometry. Every wall, door, window,
 * opening, slab and stair carries its plan element id as its IFC Tag; every canonical wall corner
 * lies on the outline of that wall's IFC body, 0 differences above 1 mm. Slabs are reported, not
 * required: the IFC slab follows the room's centre-line outline (a drawing convention), the
 * canonical floor the outline inside the wall faces. TEST FIXTURES only.
 */

type Pt = [number, number];
const O = { generated_at: '2026-12-19T00:00:00.000Z' } as const;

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

async function checkIfc(scene: PlanScene, tamper?: (els: IfcElement[]) => IfcElement[]) {
  const read = await readIfc(planIfc(scene, O));
  const els = tamper ? tamper(read) : read;
  const wallsByTag = new Map<string, Pt[][]>();
  for (const e of els)
    if (e.type === 'wall' && e.tag)
      wallsByTag.set(e.tag, [...(wallsByTag.get(e.tag) ?? []), ...e.outlines]);
  const missing = new Set<string>();
  let off = 0;
  let worst = 0;
  const pieces = canonicalGeometry(scene).filter((c) => c.kind === 'wall_piece');
  for (const c of pieces) {
    const wallId = c.id.split('#')[0]!;
    const outlines = wallsByTag.get(wallId);
    if (!outlines) {
      missing.add(wallId);
      continue;
    }
    for (const p of c.polygon_mm) {
      const d = Math.min(...outlines.map((o) => toOutline(p, o)));
      worst = Math.max(worst, d);
      if (d > 1) off += 1;
    }
  }
  const expectedWalls = new Set(pieces.map((c) => c.id.split('#')[0]!));
  const extra = [...wallsByTag.keys()].filter((t) => !expectedWalls.has(t));
  return {
    missing_ids: [...missing],
    extra_ids: extra,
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

describe('IFC export against the canonical geometry (PS-04 part 4)', () => {
  it.each(plans)(
    '%s: every wall Tag present, no extra, every wall corner on its body, 0 differences above 1 mm',
    async (_, scene) => {
      const r = await checkIfc(scene);
      expect(r.missing_ids).toEqual([]);
      expect(r.extra_ids).toEqual([]);
      expect(r.corners_off).toBe(0);
      expect(r.max_vertex_diff_mm).toBeLessThanOrEqual(1);
    },
  );

  it('the file says its unit; the reader uses it (millimetres here)', async () => {
    const text = planIfc(plans[0]![1], O);
    expect(text).toContain('IFCSIUNIT(*,.LENGTHUNIT.,.MILLI.,.METRE.)');
    const metres = text.replace(
      'IFCSIUNIT(*,.LENGTHUNIT.,.MILLI.,.METRE.)',
      'IFCSIUNIT(*,.LENGTHUNIT.,$,.METRE.)',
    );
    const mm = (await readIfc(text)).find((e) => e.type === 'wall')!;
    const m = (await readIfc(metres)).find((e) => e.type === 'wall')!;
    expect(m.outlines[0]![0]![0]).toBeCloseTo(mm.outlines[0]![0]![0] * 1000, 3);
  });

  it('doors, windows, openings and slabs carry their plan element ids as Tag (FR-4)', async () => {
    const els = await readIfc(planIfc(BENCHMARK_HOME, O));
    const opIds = new Set(BENCHMARK_HOME.openings.map((o) => o.id));
    const roomIds = new Set(BENCHMARK_HOME.rooms.map((r) => r.id));
    const tags = (t: IfcElement['type']) => els.filter((e) => e.type === t).map((e) => e.tag);
    expect(tags('opening').length).toBe(BENCHMARK_HOME.openings.length);
    for (const t of [...tags('opening'), ...tags('door'), ...tags('window')])
      expect(opIds.has(t!), String(t)).toBe(true);
    expect(tags('slab').length).toBeGreaterThan(0);
    for (const t of tags('slab')) expect(roomIds.has(t!), String(t)).toBe(true);
  });

  it('catches a 2 mm shift in one wall body (mutation, AC-4)', async () => {
    const shift = (els: IfcElement[]) => {
      const i = els.findIndex((e) => e.type === 'wall');
      return els.map((e, k) =>
        k === i
          ? { ...e, outlines: e.outlines.map((o) => o.map(([x, y]) => [x + 2, y] as Pt)) }
          : e,
      );
    };
    const r = await checkIfc(plans[0]![1], shift);
    expect(r.corners_off).toBeGreaterThan(0);
  });

  it('catches a wall whose Tag is lost (missing id)', async () => {
    const untag = (els: IfcElement[]) => {
      const i = els.findIndex((e) => e.type === 'wall');
      return els.map((e, k) => (k === i ? { ...e, tag: null } : e));
    };
    const r = await checkIfc(plans[0]![1], untag);
    expect(r.missing_ids.length).toBe(1);
  });
});
