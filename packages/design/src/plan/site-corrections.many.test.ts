import { expect, it } from 'vitest';
import { applyPlanCommand } from './commands';
import { createBlankPlan } from './model';
import {
  compareSiteMeasurementsV2,
  insideFaceWallLengths,
  proposeSiteCorrections,
  type SiteReadingInput,
} from './site-corrections';

/**
 * PS-03 acceptance criteria 1, 2 and 6 over many rooms. The rooms come from a fixed seed, so a run
 * always reads the same ones. TEST FIXTURES only; the 10 mm tolerance is a Tatva assumption.
 */
const TOLERANCE = 10;
const seeded = (seed: number) => () => {
  seed = (Math.imul(seed, 1_664_525) + 1_013_904_223) >>> 0;
  return seed / 2 ** 32;
};
const pick = (rnd: () => number, from: number, to: number) =>
  from + Math.floor(rnd() * (to - from + 1));

function homeOf(rnd: () => number, two: boolean) {
  const w = pick(rnd, 2_000, 6_000);
  const h = pick(rnd, 2_000, 6_000);
  const room = (x_mm: number, w_mm: number, name: string) =>
    ({ type: 'add_rect_room', x_mm, y_mm: 0, w_mm, h_mm: h, name, room_type: 'bedroom' }) as const;
  let p = applyPlanCommand(createBlankPlan('TEST'), room(0, w, 'One'));
  if (two) p = applyPlanCommand(p, room(w, pick(rnd, 2_000, 5_000), 'Two'));
  const thickness_mm = [115, 150, 230][pick(rnd, 0, 2)]!;
  for (const wall of p.walls)
    p = applyPlanCommand(p, { type: 'set_wall', id: wall.id, thickness_mm });
  return p;
}
const insideOf = (p: ReturnType<typeof homeOf>) =>
  [...insideFaceWallLengths(p)].flatMap(([wall, rooms]) =>
    [...rooms].map(([room, mm]) => ({ wall, room, mm })),
  );
const reading = (at: { wall: string; room: string }, measured_mm: number): SiteReadingInput => ({
  element_id: at.wall,
  room_id: at.room,
  measured_mm: Math.round(measured_mm),
  photos: 1,
  basis: 'inside_face',
});

it('AC-1: a true inside-face reading is in tolerance in 500 of 500 homes', () => {
  const rnd = seeded(1);
  let read = 0;
  const flagged: number[] = [];
  for (let i = 0; i < 500; i += 1) {
    const p = homeOf(rnd, i % 2 === 1);
    const readings = insideOf(p).map((x) => reading(x, x.mm));
    const found = compareSiteMeasurementsV2(p, readings, TOLERANCE);
    expect(found).toHaveLength(readings.length);
    read += found.length;
    if (found.some((d) => !d.within_tolerance)) flagged.push(i);
  }
  expect(read).toBeGreaterThan(2_000);
  expect(flagged).toEqual([]);
});

it('AC-2: each reading out of tolerance gets exactly one outcome, over 200 cases', () => {
  const rnd = seeded(2);
  const seen = new Set<string>();
  for (let i = 0; i < 200; i += 1) {
    const p = homeOf(rnd, i % 2 === 1);
    const all = insideOf(p);
    const at = all[pick(rnd, 0, all.length - 1)]!;
    const off = pick(rnd, TOLERANCE + 2, 200) * (rnd() < 0.5 ? -1 : 1);
    const readings = [reading(at, at.mm + off)];
    // One in five is measured twice, and the two disagree.
    if (i % 5 === 0) readings.push(reading(at, at.mm + off + 60));
    const proposals = proposeSiteCorrections(p, readings, TOLERANCE);
    expect(proposals).toHaveLength(1);
    const [one] = proposals;
    expect(['apply_side_move', 'needs_redraw', 'ambiguous']).toContain(one!.outcome);
    // Only a side move carries a command, so nothing else can be applied.
    expect(Boolean(one!.command)).toBe(one!.outcome === 'apply_side_move');
    seen.add(one!.outcome);
  }
  expect([...seen].sort()).toEqual(['ambiguous', 'apply_side_move', 'needs_redraw']);
});

it('AC-6: after a side move the inside length is within 1 mm of the reading, over 50 rooms', () => {
  const rnd = seeded(3);
  for (let i = 0; i < 50; i += 1) {
    const p = homeOf(rnd, false);
    const all = insideOf(p);
    const at = all[pick(rnd, 0, all.length - 1)]!;
    const off = pick(rnd, TOLERANCE + 2, 200) * (rnd() < 0.5 ? -1 : 1);
    const target = Math.round(at.mm + off);
    const [one] = proposeSiteCorrections(p, [reading(at, target)], TOLERANCE);
    expect(one!.outcome).toBe('apply_side_move');
    const next = applyPlanCommand(p, one!.command!);
    const now = insideFaceWallLengths(next).get(at.wall)!.get(at.room)!;
    expect(Math.abs(now - target)).toBeLessThanOrEqual(1);
  }
});
