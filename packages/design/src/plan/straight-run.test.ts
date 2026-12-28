import type { PlanScene } from '@tatva/contracts';
import { describe, expect, it } from 'vitest';
import { applyPlanCommand, createBlankPlan, wallGeoms } from './index';

/** Two rooms by two rooms, each 4 by 3 m: the middle line is two walls that share a corner. */
const fourRooms = () =>
  [
    [0, 0],
    [4_000, 0],
    [0, 3_000],
    [4_000, 3_000],
  ].reduce(
    (p, [x_mm, y_mm], i) =>
      applyPlanCommand(p, {
        type: 'add_rect_room',
        x_mm: x_mm!,
        y_mm: y_mm!,
        w_mm: 4_000,
        h_mm: 3_000,
        name: `Room ${i + 1}`,
        room_type: 'bedroom',
      }),
    createBlankPlan('Four rooms'),
  );
const has = (p: PlanScene, x: number, y: number) =>
  p.nodes.some((n) => n.x_mm === x && n.y_mm === y);
const middleLeft = (p: PlanScene) =>
  [...wallGeoms(p).values()].find(
    (w) => w.a.y === 3_000 && w.b.y === 3_000 && Math.min(w.a.x, w.b.x) === 0,
  )!.wall.id;
const slanted = (p: PlanScene) =>
  [...wallGeoms(p).values()].filter((w) => Math.min(Math.abs(w.dir.x), Math.abs(w.dir.y)) > 1e-6);

describe('moving a wall that carries on in a straight line', () => {
  it('moves the whole line, so no wall is left at an angle', () => {
    const p = fourRooms();
    const moved = applyPlanCommand(p, {
      type: 'move_wall',
      id: middleLeft(p),
      dx_mm: 0,
      dy_mm: -300,
    });
    expect(slanted(moved)).toEqual([]);
    for (const x of [0, 4_000, 8_000]) {
      expect(has(moved, x, 2_700)).toBe(true);
      expect(has(moved, x, 3_000)).toBe(false);
      // The outer walls stay where they were.
      expect(has(moved, x, 0)).toBe(true);
      expect(has(moved, x, 6_000)).toBe(true);
    }
    expect(moved.rooms).toHaveLength(4);
  });

  it('brings the end of a wall that only stands against the line, and leaves its far end', () => {
    // A wall across the top left room's neighbour, ending partway along the middle line.
    const base = fourRooms();
    const p: PlanScene = {
      ...base,
      nodes: [
        ...base.nodes,
        { ...base.nodes[0]!, id: 'far', x_mm: 2_000, y_mm: 1_000 },
        { ...base.nodes[0]!, id: 'end', x_mm: 2_000, y_mm: 3_000 },
        { ...base.nodes[0]!, id: 'apart', x_mm: 2_000, y_mm: 4_000 },
        { ...base.nodes[0]!, id: 'apart2', x_mm: 2_000, y_mm: 5_000 },
      ],
      walls: [
        ...base.walls,
        { ...base.walls[0]!, id: 'stub', a: 'far', b: 'end' },
        { ...base.walls[0]!, id: 'clear', a: 'apart', b: 'apart2' },
      ],
    };
    const moved = applyPlanCommand(p, {
      type: 'move_wall',
      id: middleLeft(p),
      dx_mm: 0,
      dy_mm: 300,
    });
    const at = (id: string) => moved.nodes.find((n) => n.id === id)!;
    expect(at('end')).toMatchObject({ x_mm: 2_000, y_mm: 3_300 });
    expect(at('far')).toMatchObject({ x_mm: 2_000, y_mm: 1_000 });
    expect(at('apart')).toMatchObject({ x_mm: 2_000, y_mm: 4_000 });
    expect(slanted(moved)).toEqual([]);
  });

  it('slides only the held piece along its own line', () => {
    const p = fourRooms();
    const moved = applyPlanCommand(p, {
      type: 'move_wall',
      id: middleLeft(p),
      dx_mm: 200,
      dy_mm: 0,
    });
    expect(has(moved, 8_000, 3_000)).toBe(true);
    expect(has(moved, 4_200, 3_000)).toBe(true);
  });
});
