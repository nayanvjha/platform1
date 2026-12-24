import { describe, expect, it } from 'vitest';
import { applyPlanCommand } from './commands';
import { convertLength, lengthWords, wallLengths } from './dimension-semantics';
import { createBlankPlan } from './model';

/** PS-02 (FR-5 to FR-8, AC-4): one named meaning per length, against hand arithmetic. TEST FIXTURES. */

const T = 230;
type Plan = ReturnType<typeof createBlankPlan>;
const room = (p: Plan, w: number, h: number, x = 0, y = 0) =>
  applyPlanCommand(p, {
    type: 'add_rect_room',
    x_mm: x,
    y_mm: y,
    w_mm: w,
    h_mm: h,
    name: 'R',
    room_type: 'bedroom',
  });
const thick = (p: Plan) =>
  p.walls.reduce((q, w) => applyPlanCommand(q, { type: 'set_wall', id: w.id, thickness_mm: T }), p);
const wallAt = (p: Plan, [ax, ay]: number[], [bx, by]: number[]) => {
  const n = (x: number, y: number) => p.nodes.find((k) => k.x_mm === x && k.y_mm === y)!.id;
  const a = n(ax!, ay!);
  const b = n(bx!, by!);
  return p.walls.find((w) => (w.a === a && w.b === b) || (w.a === b && w.b === a))!.id;
};

describe('wall lengths on each basis (FR-6, FR-8)', () => {
  it('L joins: a lone 4000 by 3000 room', () => {
    const p = thick(room(createBlankPlan('L'), 4000, 3000));
    expect(wallLengths(p, wallAt(p, [0, 0], [4000, 0]))).toEqual({
      centre_line: 4000,
      inside_face: 4000 - T,
      outside_face: 4000 + T,
    });
    expect(wallLengths(p, wallAt(p, [0, 0], [0, 3000]))).toEqual({
      centre_line: 3000,
      inside_face: 3000 - T,
      outside_face: 3000 + T,
    });
  });

  it('T joins: two rooms side by side; the shared wall and the walls running on past it', () => {
    const p = thick(room(room(createBlankPlan('T'), 4000, 3000), 3000, 3000, 4000));
    // The shared wall stands on the long walls: both its faces stop at their inner faces.
    expect(wallLengths(p, wallAt(p, [4000, 0], [4000, 3000]))).toEqual({
      centre_line: 3000,
      inside_face: 3000 - T,
      outside_face: 3000 - T,
    });
    // The first room's long wall: inside from the corner face to the shared wall's face.
    expect(wallLengths(p, wallAt(p, [0, 0], [4000, 0]))).toEqual({
      centre_line: 4000,
      inside_face: 4000 - T,
      outside_face: 4000 + T / 2,
    });
  });

  it('X joins: a 2 by 2 grid of rooms; a centre wall loses half a thickness at the cross on both faces', () => {
    let p = createBlankPlan('X');
    for (const [x, y] of [
      [0, 0],
      [4000, 0],
      [0, 3000],
      [4000, 3000],
    ] as const)
      p = room(p, 4000, 3000, x, y);
    p = thick(p);
    // From the outer wall (T end) to the cross (X end): both faces lose half a thickness at each.
    const l = wallLengths(p, wallAt(p, [4000, 0], [4000, 3000]))!;
    expect(l.centre_line).toBe(3000);
    expect(l.inside_face).toBe(3000 - T);
    expect(l.outside_face).toBe(3000 - T);
  });
});

describe('convertLength and lengthWords (FR-5, FR-7, AC-4)', () => {
  const p = thick(room(room(createBlankPlan('C'), 4000, 3000), 3000, 3000, 4000));
  it('converts by the join amounts and round-trips within 1 mm on every wall', () => {
    for (const w of p.walls)
      for (const from of ['centre_line', 'inside_face', 'outside_face'] as const)
        for (const to of ['centre_line', 'inside_face', 'outside_face'] as const) {
          const there = convertLength(p, w.id, from, 2_400, to)!;
          const back = convertLength(p, w.id, to, there.value_mm, from)!;
          expect(Math.abs(back.value_mm - 2_400)).toBeLessThanOrEqual(1);
        }
    const shared = wallAt(p, [0, 0], [4000, 0]);
    expect(convertLength(p, shared, 'centre_line', 4000, 'inside_face')).toEqual({
      value_mm: 4000 - T,
      assumptions: [],
    });
  });

  it('round-trips within 1 mm on 50 random walls with L, T and X joins (AC-4)', () => {
    // A fixed seed, so a failure repeats: four rooms around one crossing, sizes and thicknesses vary.
    let seed = 20261224;
    const pick = (lo: number, hi: number) => {
      seed = (seed * 48271) % 2147483647;
      return lo + (seed % (hi - lo + 1));
    };
    const joins = new Set<number>();
    let walls = 0;
    let worst = 0;
    for (let plan = 0; plan < 5; plan++) {
      const side = () => pick(2100, 6300);
      const [w1, w2, h1, h2] = [side(), side(), side(), side()] as const;
      let q = room(createBlankPlan('X'), w1, h1);
      q = room(q, w2, h1, w1);
      q = room(q, w1, h2, 0, h1);
      q = room(q, w2, h2, w1, h1);
      for (const w of q.walls)
        q = applyPlanCommand(q, { type: 'set_wall', id: w.id, thickness_mm: pick(75, 300) });
      for (const n of q.nodes)
        joins.add(q.walls.filter((w) => w.a === n.id || w.b === n.id).length);
      for (const w of q.walls) {
        walls += 1;
        const mm = pick(900, 6000);
        for (const from of ['centre_line', 'inside_face', 'outside_face'] as const)
          for (const to of ['centre_line', 'inside_face', 'outside_face'] as const) {
            const there = convertLength(q, w.id, from, mm, to)!;
            const back = convertLength(q, w.id, to, there.value_mm, from)!;
            worst = Math.max(worst, Math.abs(back.value_mm - mm));
          }
      }
    }
    expect(walls).toBeGreaterThanOrEqual(50);
    // Two walls meet in an L, three in a T, four in an X.
    expect([...joins].sort()).toEqual([2, 3, 4]);
    expect(worst).toBeLessThanOrEqual(1);
  });

  it('finished face answers the inside face and says the finish thickness is unknown', () => {
    const w = wallAt(p, [0, 0], [4000, 0]);
    expect(convertLength(p, w, 'centre_line', 4000, 'finished_face')).toEqual({
      value_mm: 4000 - T,
      assumptions: ['finish_thickness_unknown'],
    });
  });

  it('names the basis, and says "not scaled" for an image never calibrated', () => {
    expect(lengthWords(p, null, 2400)).toBe('2,400 mm');
    expect(lengthWords(p, null, 2400, 'inside_face')).toBe('2,400 mm inside');
    const uploaded = applyPlanCommand(createBlankPlan('U'), {
      type: 'set_underlay',
      underlay: {
        file_name: 'p.png',
        width_px: 1000,
        height_px: 800,
        mm_per_px: 10,
        calibrated: false,
        opacity: 0.5,
      },
    });
    expect(lengthWords(uploaded, null, 2400, 'inside_face')).toBe('not scaled');
  });
});
