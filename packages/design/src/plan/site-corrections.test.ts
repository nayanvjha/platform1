import { describe, expect, it } from 'vitest';
import { applyPlanCommand } from './commands';
import { createBlankPlan } from './model';
import {
  compareSiteMeasurementsV2,
  insideFaceWallLengths,
  proposeSiteCorrections,
  SITE_BASIS_WORDS,
} from './site-corrections';
import { compareSiteMeasurements } from './site-visit';

/**
 * PS-03 (FR-2 to FR-4, gap 11): a tape from one inside face to the other is compared with the
 * inside-face length, not the centre line, so a correct wall reads correct; a real difference
 * becomes a proposal the owner may apply, checked on a copy.
 */
const T = 230;
const room = (w = 4000, h = 3000) => {
  let p = applyPlanCommand(createBlankPlan('TEST'), {
    type: 'add_rect_room',
    x_mm: 0,
    y_mm: 0,
    w_mm: w,
    h_mm: h,
    name: 'Bedroom',
    room_type: 'bedroom',
  });
  for (const wall of p.walls)
    p = applyPlanCommand(p, { type: 'set_wall', id: wall.id, thickness_mm: T });
  return p;
};
const horizontal = (p: ReturnType<typeof room>) => {
  const nodes = new Map(p.nodes.map((n) => [n.id, n]));
  return p.walls.find((w) => nodes.get(w.a)!.y_mm === nodes.get(w.b)!.y_mm)!;
};

describe('insideFaceWallLengths (PS-03)', () => {
  it('a 4000 by 3000 centre-line room with 230 mm walls is 3770 inside along its long walls', () => {
    const p = room();
    const w = horizontal(p);
    const roomId = p.rooms[0]!.id;
    expect(insideFaceWallLengths(p).get(w.id)?.get(roomId)).toBe(4000 - T);
  });
});

describe('compareSiteMeasurementsV2 (PS-03)', () => {
  it('a correct wall reads correct inside face, where the old comparison called it wrong', () => {
    const p = room();
    const w = horizontal(p);
    const roomId = p.rooms[0]!.id;
    const reading = { element_id: w.id, measured_mm: 3770, photos: 1 };
    // Old: against the centre line, 230 mm short.
    expect(compareSiteMeasurements(p, [reading], 20)[0]!.within_tolerance).toBe(false);
    const v2 = compareSiteMeasurementsV2(
      p,
      [{ ...reading, basis: 'inside_face', room_id: roomId }],
      20,
    );
    expect(v2[0]).toMatchObject({
      drawn_mm: 3770,
      difference_mm: 0,
      within_tolerance: true,
      basis: 'inside_face',
    });
  });

  it('an older reading (no basis) keeps the centre line and is labelled', () => {
    const p = room();
    const w = horizontal(p);
    const v2 = compareSiteMeasurementsV2(
      p,
      [{ element_id: w.id, measured_mm: 4000, photos: 0 }],
      20,
    );
    expect(v2[0]).toMatchObject({
      drawn_mm: 4000,
      basis: 'centre_line_legacy',
      within_tolerance: true,
    });
    expect(v2[0]!.basis_words).toBe(SITE_BASIS_WORDS.centre_line_legacy);
  });

  it('an inside reading of a room the wall does not bound is left out (no guess)', () => {
    const p = room();
    const w = horizontal(p);
    expect(
      compareSiteMeasurementsV2(
        p,
        [{ element_id: w.id, measured_mm: 3770, photos: 0, basis: 'inside_face', room_id: 'nope' }],
        20,
      ),
    ).toEqual([]);
  });
});

describe('proposeSiteCorrections (PS-03)', () => {
  it('a rectangle 100 mm longer on site: one side move that makes the inside length match', () => {
    const p = room();
    const w = horizontal(p);
    const roomId = p.rooms[0]!.id;
    const [prop] = proposeSiteCorrections(
      p,
      [{ element_id: w.id, measured_mm: 3870, photos: 1, basis: 'inside_face', room_id: roomId }],
      20,
    );
    expect(prop).toMatchObject({
      outcome: 'apply_side_move',
      delta_mm: 100,
      implied_centre_mm: 4100,
    });
    const next = applyPlanCommand(p, prop!.command!);
    expect(insideFaceWallLengths(next).get(w.id)?.get(roomId)).toBe(3870);
    // The plan given is unchanged.
    expect(insideFaceWallLengths(p).get(w.id)?.get(roomId)).toBe(3770);
  });

  it('within tolerance: no proposal', () => {
    const p = room();
    const w = horizontal(p);
    expect(
      proposeSiteCorrections(
        p,
        [
          {
            element_id: w.id,
            measured_mm: 3780,
            photos: 0,
            basis: 'inside_face',
            room_id: p.rooms[0]!.id,
          },
        ],
        20,
      ),
    ).toEqual([]);
  });

  it('two readings that disagree are ambiguous (measure again)', () => {
    const p = room();
    const w = horizontal(p);
    const r = {
      element_id: w.id,
      photos: 0,
      basis: 'inside_face' as const,
      room_id: p.rooms[0]!.id,
    };
    const [prop] = proposeSiteCorrections(
      p,
      [
        { ...r, measured_mm: 3870 },
        { ...r, measured_mm: 3990 },
      ],
      20,
    );
    expect(prop!.outcome).toBe('ambiguous');
    expect(prop!.command).toBeNull();
  });

  it('opposite walls: one side move when they agree, measure again when they do not', () => {
    const p = room();
    const nodes = new Map(p.nodes.map((n) => [n.id, n]));
    const [near, far] = p.walls.filter((w) => nodes.get(w.a)!.y_mm === nodes.get(w.b)!.y_mm);
    const roomId = p.rooms[0]!.id;
    const read = (id: string, measured_mm: number) => ({
      element_id: id,
      measured_mm,
      photos: 1,
      basis: 'inside_face' as const,
      room_id: roomId,
    });
    const outcomes = (a: number, b: number) =>
      proposeSiteCorrections(p, [read(near!.id, a), read(far!.id, b)], 20).map((x) => x.outcome);
    // Both 120 mm longer: the same one move is right for both.
    expect(outcomes(3890, 3890)).toEqual(['apply_side_move', 'apply_side_move']);
    // One matches the plan, one is 120 mm longer: no straight move is right for both.
    expect(outcomes(3770, 3890)).toEqual(['ambiguous']);
    const [clash] = proposeSiteCorrections(p, [read(near!.id, 3770), read(far!.id, 3890)], 20);
    expect(clash!.command).toBeNull();
    expect(clash!.reason).toMatch(/measured as 3,770 mm, so both cannot be right/);
    // Both off, by different amounts: neither is offered.
    expect(outcomes(3800, 3890)).toEqual(['ambiguous', 'ambiguous']);
  });

  it('a move that would change the room next door needs a redraw', () => {
    // Three rooms in a row: both end sides of the middle room are shared with a neighbour.
    let p = createBlankPlan('TEST row');
    for (const x of [0, 4000, 8000])
      p = applyPlanCommand(p, {
        type: 'add_rect_room',
        x_mm: x,
        y_mm: 0,
        w_mm: 4000,
        h_mm: 3000,
        name: `R${x}`,
        room_type: 'bedroom',
      });
    for (const wall of p.walls)
      p = applyPlanCommand(p, { type: 'set_wall', id: wall.id, thickness_mm: T });
    const middle = p.rooms.find((r) => r.name === 'R4000')!;
    const inside = insideFaceWallLengths(p);
    const nodes = new Map(p.nodes.map((n) => [n.id, n]));
    const top = p.walls.find((w) => {
      const a = nodes.get(w.a)!;
      const b = nodes.get(w.b)!;
      return a.y_mm === 0 && b.y_mm === 0 && inside.get(w.id)?.has(middle.id);
    })!;
    const drawn = inside.get(top.id)!.get(middle.id)!;
    const [prop] = proposeSiteCorrections(
      p,
      [
        {
          element_id: top.id,
          measured_mm: drawn + 100,
          photos: 0,
          basis: 'inside_face',
          room_id: middle.id,
        },
      ],
      20,
    );
    expect(prop!.outcome).toBe('needs_redraw');
  });
});
