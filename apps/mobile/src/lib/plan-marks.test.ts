import { planMarks } from './plan-marks';
import { homePlan } from './plan-test-fixtures';

/** PS-05 (section 6): what a blocker's element ids point at on the phone's plan. */
describe('planMarks', () => {
  const plan = homePlan();
  const shut = () => true;
  const level = plan.levels[0]!.id;

  it('colours rooms and walls, and rings a door where it stands on its wall', () => {
    const room = plan.rooms[0]!;
    const door = plan.openings[0]!;
    const wall = plan.walls.find((w) => w.id === door.wall_id)!;
    const marks = planMarks(plan, [room.id, wall.id, door.id], shut)!;
    expect(marks.levelId).toBe(level);
    expect([...marks.ids]).toEqual([room.id, wall.id, door.id]);
    expect(marks.points).toHaveLength(1);
    const a = plan.nodes.find((n) => n.id === wall.a)!;
    expect(Math.hypot(marks.points[0]!.x - a.x_mm, marks.points[0]!.y - a.y_mm)).toBeCloseTo(
      door.offset_mm,
    );
  });

  it('rings a room no walls close at the place of its name, and a corner at its point', () => {
    const room = plan.rooms[0]!;
    const node = plan.nodes[0]!;
    expect(planMarks(plan, [room.id, node.id], () => false)?.points).toEqual([
      { x: room.anchor.x_mm, y: room.anchor.y_mm },
      { x: node.x_mm, y: node.y_mm },
    ]);
  });

  it('a door past the end of its wall is marked at that end', () => {
    const door = plan.openings[0]!;
    const long = {
      ...plan,
      openings: [{ ...door, offset_mm: 100_000 }],
    };
    const wall = plan.walls.find((w) => w.id === door.wall_id)!;
    const b = plan.nodes.find((n) => n.id === wall.b)!;
    expect(planMarks(long, [door.id], shut)?.points[0]).toEqual({ x: b.x_mm, y: b.y_mm });
  });

  it('keeps to the floor of the first part still in the plan, and is null when none is', () => {
    const upper = {
      ...plan,
      levels: [...plan.levels, { ...plan.levels[0]!, id: 'up', order: 1 }],
      nodes: [...plan.nodes, { id: 'n-up', level_id: 'up', x_mm: 1, y_mm: 2 }],
    };
    const marks = planMarks(upper, ['gone', 'n-up', plan.rooms[0]!.id], shut)!;
    expect(marks).toEqual({ levelId: 'up', ids: new Set(['n-up']), points: [{ x: 1, y: 2 }] });
    expect(planMarks(plan, ['gone'], shut)).toBeNull();
  });
});
