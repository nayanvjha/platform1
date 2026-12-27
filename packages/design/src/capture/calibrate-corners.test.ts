import type { PlanScene } from '@tatva/contracts';
import { describe, expect, it } from 'vitest';
import { analysePlan } from '../plan/analyse';
import { applyPlanCommand } from '../plan/commands';
import { createBlankPlan } from '../plan/model';
import { calibrationFromCorners, roomCorners } from './calibrate-corners';
import { calibrationFromWall } from './calibrate-wall';
import { scaleKnown } from './confirm';

/** PS-02 FR-3: the scale from two corners of a room. TEST FIXTURES. */
type P = [number, number];
const underlay = {
  file_name: 'plan.png',
  width_px: 1_000,
  height_px: 800,
  mm_per_px: 10,
  calibrated: false,
  opacity: 0.5,
};
function draw(ring: P[], thickness_mm = 200): PlanScene {
  let p = applyPlanCommand(createBlankPlan('Traced'), { type: 'set_underlay', underlay });
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length]!;
    p = applyPlanCommand(p, {
      type: 'add_wall',
      a: { x: a[0], y: a[1] },
      b: { x: b[0], y: b[1] },
      source: 'ai_estimate',
      thickness_mm,
    });
  });
  return p;
}
const box: P[] = [
  [0, 0],
  [4_000, 0],
  [4_000, 3_000],
  [0, 3_000],
];
function find(plan: PlanScene) {
  const levelId = plan.levels[0]!.id;
  const roomId = analysePlan(plan, levelId).rooms.find((r) => r.face !== null)!.room.id;
  const corners = roomCorners(plan, levelId, roomId);
  const at = (x: number, y: number) =>
    corners.findIndex((c) => Math.abs(c.at.x - x) < 2 && Math.abs(c.at.y - y) < 2);
  return { levelId, roomId, corners, at };
}
/** The distance between two floor corners once the plan has the scale. */
function inside(plan: PlanScene, a: P, b: P, k: number): number {
  const set = applyPlanCommand(plan, { type: 'calibrate_underlay', factor: k });
  const { corners, at } = find(set);
  const [p, q] = [a, b].map(([x, y]) => corners[at(x * k, y * k)]!);
  return Math.hypot(
    q!.at.x + q!.inset.x - p!.at.x - p!.inset.x,
    q!.at.y + q!.inset.y - p!.at.y - p!.inset.y,
  );
}

describe('roomCorners', () => {
  it('names the four corners, each inset by half of both walls into the room', () => {
    const { corners, at } = find(draw(box));
    expect(corners).toHaveLength(4);
    const c = corners[at(0, 0)]!;
    expect([c.down, c.across]).toEqual(['top', 'left']);
    expect([c.inset.x, c.inset.y].map(Math.round)).toEqual([100, 100]);
    const far = corners[at(4_000, 3_000)]!;
    expect([far.down, far.across]).toEqual(['bottom', 'right']);
    expect([far.inset.x, far.inset.y].map(Math.round)).toEqual([-100, -100]);
  });

  it('leaves out a point on a straight side, and is empty for a room that is not closed', () => {
    const { corners } = find(draw([[0, 0], [2_000, 0], ...box.slice(1)]));
    expect(corners).toHaveLength(4);
    const plan = draw(box);
    expect(roomCorners(plan, plan.levels[0]!.id, 'gone')).toEqual([]);
  });
});

describe('calibrationFromCorners (FR-1, FR-3)', () => {
  const plan = draw(box);
  const { levelId, roomId, at } = find(plan);
  const run = (a: P, b: P, basis: 'inside_face' | 'centre_line', realLengthMm: number) =>
    calibrationFromCorners({
      plan,
      levelId,
      roomId,
      corners: [at(...a), at(...b)],
      basis,
      realLengthMm,
    });

  it('gives the same scale as the wall between the two corners', () => {
    const wallId = plan.walls[0]!.id;
    for (const basis of ['inside_face', 'centre_line'] as const) {
      const wall = calibrationFromWall({ plan, levelId, wallId, basis, realLengthMm: 3_000 });
      const two = run([0, 0], [4_000, 0], basis, 3_000);
      expect(two).toMatchObject({ ok: true, pixels: 400 });
      expect(two.ok && wall.ok && Math.abs(two.factor - wall.factor)).toBeLessThan(1e-9);
    }
  });

  it('a length across the room, corner to corner, is that length once the scale is set', () => {
    const centre = run([0, 0], [4_000, 3_000], 'centre_line', 2_500);
    expect(centre).toMatchObject({ ok: true, pixels: 500, factor: 0.5 });
    const res = run([0, 0], [4_000, 3_000], 'inside_face', 4_321);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(inside(plan, [0, 0], [4_000, 3_000], res.factor)).toBeCloseTo(4_321, -0.5);
    const set = applyPlanCommand(plan, { type: 'calibrate_underlay', factor: res.factor });
    expect(scaleKnown(set)).toBe(true);
  });

  it('works past an inner corner of an L-shaped room', () => {
    const l = draw([
      [0, 0],
      [6_000, 0],
      [6_000, 2_000],
      [3_000, 2_000],
      [3_000, 5_000],
      [0, 5_000],
    ]);
    const f = find(l);
    expect(f.corners).toHaveLength(6);
    const res = calibrationFromCorners({
      plan: l,
      levelId: f.levelId,
      roomId: f.roomId,
      corners: [f.at(0, 0), f.at(3_000, 2_000)],
      basis: 'inside_face',
      realLengthMm: 3_000,
    });
    expect(res.ok && inside(l, [0, 0], [3_000, 2_000], res.factor)).toBeCloseTo(3_000, -0.5);
  });

  it('refuses in a named way, and never throws', () => {
    expect(run([0, 0], [4_000, 0], 'inside_face', 50)).toMatchObject({
      ok: false,
      error: 'reference_length_out_of_range',
    });
    expect(run([0, 0], [4_000, 0], 'centre_line', Number.NaN)).toMatchObject({ ok: false });
    expect(run([0, 0], [0, 0], 'centre_line', 3_000)).toMatchObject({ error: 'corners_not_found' });
    expect(run([0, 0], [9, 9], 'centre_line', 3_000)).toMatchObject({ error: 'corners_not_found' });
    const bare = applyPlanCommand(plan, { type: 'set_underlay', underlay: null });
    expect(
      calibrationFromCorners({
        plan: bare,
        levelId,
        roomId,
        corners: [0, 1],
        basis: 'centre_line',
        realLengthMm: 3_000,
      }),
    ).toMatchObject({ error: 'no_picture' });
  });
});
