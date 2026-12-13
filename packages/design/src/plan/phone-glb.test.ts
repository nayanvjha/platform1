import type { PlanScene } from '@tatva/contracts';
import { describe, expect, it } from 'vitest';
import { BENCH_IE_HOME, BENCH_IE_ROOMS, buildBenchPlan } from './bench-ie';
import { applyPlanCommands } from './commands';
import { planToGlb } from './export-plan-gltf';
import { furnishRoom } from './furniture/furnish';
import { parseGlb } from './glb-merge';
import { worldMeshNodes, type WorldMeshNode } from './parts/winding';
import { glbTriangleCount, PHONE_GLB_BUDGET, phoneGlbScene, phoneGlbVariantIds } from './phone-glb';

/** Doc 20 G-03 proposal: the same object within 0.01 mm (the GLB is in metres). */
const TOL_M = 0.01 / 1000;

function bounds(n: WorldMeshNode) {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (const t of n.tris)
    for (const v of t.v)
      for (let i = 0; i < 3; i++) {
        min[i] = Math.min(min[i]!, v[i]!);
        max[i] = Math.max(max[i]!, v[i]!);
      }
  return [...min, ...max];
}

/** The object id a node carries (wall, room floor or piece). */
const objectId = (n: WorldMeshNode) =>
  `${n.name}|${JSON.stringify(n.extras.wall_id ?? n.extras.room_id ?? n.extras.furniture_id ?? null)}`;

/** A bench plan with every room furnished by the standard set (as the bench run does). */
function furnished(plan: PlanScene): PlanScene {
  let out = plan;
  for (const r of plan.rooms)
    out = applyPlanCommands(out, furnishRoom(out, r.id, 'standard').commands);
  return out;
}

const home = furnished(buildBenchPlan(BENCH_IE_HOME));
const lower = home.levels[0]!;
/** The home with an empty first floor above, so the full GLB has two floors and the phone one. */
const twoFloors: PlanScene = {
  ...home,
  levels: [
    lower,
    {
      ...lower,
      id: 'lvl-upper',
      name: 'First floor',
      order: lower.order + 1,
      elevation: { ...lower.elevation, value_mm: 3_000 },
    },
  ],
};

/** Each object id with its bounding boxes, sorted (a wall split by openings has several). */
function boxesById(nodes: WorldMeshNode[]) {
  const m = new Map<string, number[][]>();
  for (const n of nodes) m.set(objectId(n), [...(m.get(objectId(n)) ?? []), bounds(n)]);
  for (const v of m.values()) v.sort((a, b) => a.join().localeCompare(b.join()));
  return m;
}

describe('AHS-P08.2 phone profile of the plan GLB (bench-ie-v0)', () => {
  it('keeps every object id and bounding box of the full GLB (within 0.01 mm)', () => {
    const full = boxesById(worldMeshNodes(planToGlb(twoFloors).glb));
    const phone = boxesById(worldMeshNodes(planToGlb(phoneGlbScene(twoFloors)).glb));
    expect(home.furniture.length).toBeGreaterThan(0);
    expect([...phone.keys()].sort()).toEqual([...full.keys()].sort());
    for (const [id, boxes] of phone) {
      const want = full.get(id)!;
      expect(boxes.length, id).toBe(want.length);
      boxes.forEach((b, k) =>
        b.forEach((v, i) => expect(Math.abs(v - want[k]![i]!)).toBeLessThanOrEqual(TOL_M)),
      );
    }
  });

  it('the bench home and every bench room fit the phone byte and triangle budgets', () => {
    for (const spec of [BENCH_IE_HOME, ...BENCH_IE_ROOMS]) {
      const { glb } = planToGlb(phoneGlbScene(furnished(buildBenchPlan(spec))));
      expect(glb.byteLength, spec.id).toBeLessThanOrEqual(PHONE_GLB_BUDGET.bytes);
      expect(glbTriangleCount(glb), spec.id).toBeLessThanOrEqual(PHONE_GLB_BUDGET.triangles);
      expect(glbTriangleCount(glb), spec.id).toBeGreaterThan(0);
    }
  });

  it('sends one floor at a time', () => {
    const levelNodes = (scene: PlanScene) => {
      const p = parseGlb(planToGlb(scene).glb);
      if (typeof p === 'string') throw new Error(p);
      return (p.json.scenes as { nodes: number[] }[])[0]!.nodes.length;
    };
    expect(levelNodes(twoFloors)).toBe(2);
    const lowFloor = phoneGlbScene(twoFloors);
    expect(lowFloor.levels.map((l) => l.id)).toEqual([lower.id]);
    expect(levelNodes(lowFloor)).toBe(1);
    const upFloor = phoneGlbScene(twoFloors, { levelId: 'lvl-upper' });
    expect(upFloor.levels.map((l) => l.id)).toEqual(['lvl-upper']);
    expect(upFloor.furniture).toEqual([]);
    expect(() => phoneGlbScene(twoFloors, { levelId: 'nope' })).toThrow();
    expect(() => phoneGlbScene(home, { levelId: 'nope' })).toThrow();
  });

  it('embeds real models only in a single-room view, at most three', () => {
    const plan = home;
    const asCatalogue: PlanScene = {
      ...plan,
      furniture: plan.furniture.map((f, i) => ({
        ...f,
        item: { ...f.item, kind: 'catalogue' as const, variant_ref: `variant-${i}` },
      })),
    };
    const floor = phoneGlbScene(asCatalogue);
    expect(phoneGlbVariantIds(floor)).toEqual([]);
    const perRoom = floor.rooms.map((r) => phoneGlbVariantIds(floor, r.id));
    for (const ids of perRoom)
      expect(ids.length).toBeLessThanOrEqual(PHONE_GLB_BUDGET.models_per_room);
    // The standard set puts more than three pieces in at least one room: capped at three.
    expect(perRoom.some((ids) => ids.length === PHONE_GLB_BUDGET.models_per_room)).toBe(true);
    // A piece is counted once, in the room it stands in.
    const all = perRoom.flat();
    expect(new Set(all).size).toBe(all.length);
    expect(() => phoneGlbVariantIds(floor, 'not-a-room')).toThrow();
  });
});
