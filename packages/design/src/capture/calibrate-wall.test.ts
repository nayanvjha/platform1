import type { PlanScene } from '@tatva/contracts';
import { describe, expect, it } from 'vitest';
import { applyPlanCommand } from '../plan/commands';
import { convertLength, wallLengths } from '../plan/dimension-semantics';
import { createBlankPlan } from '../plan/model';
import { calibrationFromWall } from './calibrate-wall';
import { scaleKnown } from './confirm';

/** PS-02: the scale from one traced wall, and AC-1 and AC-4. TEST FIXTURES. */
const underlay = {
  file_name: 'plan.png',
  width_px: 1_000,
  height_px: 800,
  mm_per_px: 10,
  calibrated: false,
  opacity: 0.5,
};
type P = [number, number];
function draw(lines: [P, P, number?][], withPicture = true): PlanScene {
  let p = createBlankPlan('Traced');
  if (withPicture) p = applyPlanCommand(p, { type: 'set_underlay', underlay });
  for (const [a, b, thickness_mm] of lines)
    p = applyPlanCommand(p, {
      type: 'add_wall',
      a: { x: a[0], y: a[1] },
      b: { x: b[0], y: b[1] },
      source: withPicture ? 'ai_estimate' : 'user',
      ...(thickness_mm ? { thickness_mm } : {}),
    });
  return p;
}
const box = (w: number, d: number, t = 200): [P, P, number][] => [
  [[0, 0], [w, 0], t],
  [[w, 0], [w, d], t],
  [[w, d], [0, d], t],
  [[0, d], [0, 0], t],
];
const at = (p: PlanScene, [ax, ay]: P, [bx, by]: P) =>
  p.walls.find((w) => {
    const [a, b] = [w.a, w.b].map((id) => p.nodes.find((n) => n.id === id)!);
    const is = (n: typeof a, x: number, y: number) =>
      Math.abs(n!.x_mm - x) < 2 && Math.abs(n!.y_mm - y) < 2;
    return (is(a, ax, ay) && is(b, bx, by)) || (is(b, ax, ay) && is(a, bx, by));
  })!.id;

describe('calibrationFromWall (FR-1, FR-7, FR-8)', () => {
  const plan = draw(box(4_000, 3_000));
  const wallId = at(plan, [0, 0], [4_000, 0]);
  const levelId = plan.levels[0]!.id;
  const run = (basis: 'inside_face' | 'centre_line', realLengthMm: number) =>
    calibrationFromWall({ plan, levelId, wallId, basis, realLengthMm });

  it('an inside length adds the two half walls: 3,000 inside is 3,200 centre to centre', () => {
    const inside = run('inside_face', 3_000);
    expect(inside).toMatchObject({ ok: true, pixels: 400, factor: 0.8 });
    const centre = run('centre_line', 3_000);
    expect(centre).toMatchObject({ ok: true, pixels: 400, factor: 0.75 });
    const set = applyPlanCommand(plan, { type: 'calibrate_underlay', factor: 0.8 });
    expect(wallLengths(set, wallId)!.inside_face).toBeCloseTo(3_000, 0);
    expect(scaleKnown(set)).toBe(true);
  });

  it('names each error and never throws', () => {
    expect(run('inside_face', 50)).toMatchObject({ error: 'reference_length_out_of_range' });
    expect(run('inside_face', 250_000)).toMatchObject({ error: 'reference_length_out_of_range' });
    expect(run('centre_line', Number.NaN)).toMatchObject({ ok: false });
    expect(
      calibrationFromWall({ plan, levelId, wallId: 'gone', basis: 'centre_line', realLengthMm: 1 }),
    ).toMatchObject({ error: 'wall_not_found' });
    const bare = draw(box(4_000, 3_000), false);
    expect(
      calibrationFromWall({
        plan: bare,
        levelId: bare.levels[0]!.id,
        wallId: bare.walls[0]!.id,
        basis: 'centre_line',
        realLengthMm: 3_000,
      }),
    ).toMatchObject({ error: 'no_picture' });
  });
});

describe('scale and lengths over many plans', () => {
  it('AC-1: 20 of 20 plans over an uncalibrated picture are not scaled', () => {
    const plans = Array.from({ length: 20 }, (_, i) => draw(box(2_000 + i * 137, 2_500 + i * 91)));
    expect(plans.filter(scaleKnown)).toHaveLength(0);
    for (const p of plans)
      expect(scaleKnown(applyPlanCommand(p, { type: 'calibrate_underlay', factor: 1.1 }))).toBe(
        true,
      );
  });

  it('AC-4: 50 walls with L, T and X joins go there and back within 1 mm', () => {
    let seed = 7;
    const rnd = (n: number) => (seed = (seed * 48_271) % 2_147_483_647) % n;
    let walls = 0;
    let worst = 0;
    for (let i = 0; walls < 50; i++) {
      const [w, d] = [4_000 + rnd(4_000), 4_000 + rnd(4_000)];
      const [x, y] = [1_500 + rnd(1_000), 1_500 + rnd(1_000)];
      const t = [100, 115, 150, 200, 230][rnd(5)]!;
      // Two partitions that cross: L at the corners, T at the outer walls, X in the middle.
      const p = draw([...box(w, d, 230), [[x, 0], [x, d], t], [[0, y], [w, y], t]], false);
      for (const wall of p.walls) {
        const l = wallLengths(p, wall.id)!;
        expect(l.inside_face).toBeLessThanOrEqual(l.centre_line);
        for (const to of ['inside_face', 'outside_face'] as const) {
          const there = convertLength(p, wall.id, 'centre_line', l.centre_line, to)!.value_mm;
          expect(there).toBeCloseTo(l[to], 6);
          const back = convertLength(p, wall.id, to, there, 'centre_line')!.value_mm;
          worst = Math.max(worst, Math.abs(back - l.centre_line));
        }
        walls++;
      }
    }
    expect(walls).toBeGreaterThanOrEqual(50);
    expect(worst).toBeLessThanOrEqual(1);
  });

  it('by hand: a partition between two outer walls, and a wall on a re-entrant corner', () => {
    // Outer walls 230 thick at x = 0 and x = 5,000: a partition across is 5,000 - 230 inside.
    const p = draw([...box(5_000, 4_000, 230), [[0, 2_000], [5_000, 2_000], 100]], false);
    const across = p.walls.find((w) => w.thickness_mm === 100)!;
    expect(wallLengths(p, across.id)).toMatchObject({ centre_line: 5_000, inside_face: 4_770 });
    // An L-shaped room, walls 200 thick. The wall from (6000, 0) to (6000, 2000) meets a convex
    // corner at the top and another at the bottom; the wall from (3000, 2000) down to (3000, 5000)
    // starts on the re-entrant corner, where the room side runs 100 past the centre line.
    const ring: P[] = [
      [0, 0],
      [6_000, 0],
      [6_000, 2_000],
      [3_000, 2_000],
      [3_000, 5_000],
      [0, 5_000],
    ];
    const l = draw(
      ring.map((a, i) => [a, ring[(i + 1) % ring.length]!, 200] as [P, P, number]),
      false,
    );
    expect(wallLengths(l, at(l, [6_000, 0], [6_000, 2_000]))!.inside_face).toBeCloseTo(1_800, 0);
    // Room side: 100 more at the re-entrant end, 100 less at the convex end.
    const re = wallLengths(l, at(l, [3_000, 2_000], [3_000, 5_000]))!;
    expect(re.centre_line).toBe(3_000);
    expect([re.inside_face, re.outside_face].map(Math.round)).toEqual([3_000, 3_000]);
  });
});
