import type { PlanScene } from '@tatva/contracts';

type Point = { x: number; y: number };

/** The parts of one floor a finding is about, for the plan to mark. */
export interface PlanMarks {
  levelId: string;
  /** Every part named on this floor; its rooms and walls are drawn in the marked colour. */
  ids: ReadonlySet<string>;
  /**
   * Where a small part, or one the phone does not draw, is: a door or window, a corner, a column,
   * a stair, a gap in the floor, or a room no walls close (it has no shape yet, only a place).
   */
  points: readonly Point[];
}

/**
 * PS-05 (section 6): the parts of the plan a blocker names, on the floor of the first one still
 * there. Null when none is: the plan was changed since, so there is nothing to point at. `closed`
 * says whether a room has a shape to colour.
 */
export function planMarks(
  plan: PlanScene,
  ids: readonly string[],
  closed: (roomId: string, levelId: string) => boolean,
): PlanMarks | null {
  const nodes = new Map(plan.nodes.map((n) => [n.id, n]));
  const walls = new Map(plan.walls.map((w) => [w.id, w]));
  const at = (p: { x_mm: number; y_mm: number }): Point => ({ x: p.x_mm, y: p.y_mm });
  const wallLevel = (id: string) => nodes.get(walls.get(id)?.a ?? '')?.level_id;

  const find = (id: string): { level: string; point?: Point } | null => {
    const room = plan.rooms.find((r) => r.id === id);
    if (room)
      return {
        level: room.level_id,
        ...(closed(id, room.level_id) ? {} : { point: at(room.anchor) }),
      };
    const wall = walls.has(id) ? wallLevel(id) : undefined;
    if (wall) return { level: wall };
    const opening = plan.openings.find((o) => o.id === id);
    const on = opening && walls.get(opening.wall_id);
    const a = on && nodes.get(on.a);
    const b = on && nodes.get(on.b);
    if (a && b) {
      // One that runs past its wall is itself a finding: it is marked at the wall's end.
      const long = Math.hypot(b.x_mm - a.x_mm, b.y_mm - a.y_mm);
      const t = long > 0 ? Math.min(1, opening.offset_mm / long) : 0;
      return {
        level: a.level_id,
        point: { x: a.x_mm + (b.x_mm - a.x_mm) * t, y: a.y_mm + (b.y_mm - a.y_mm) * t },
      };
    }
    const spot = nodes.get(id) ?? plan.columns.find((c) => c.id === id);
    if (spot) return { level: spot.level_id, point: at(spot) };
    const stair = plan.stairs.find((s) => s.id === id);
    if (stair) return { level: stair.from_level_id, point: at(stair) };
    const gap = plan.voids.find((v) => v.id === id);
    if (gap) {
      const n = gap.outline.length;
      const sum = gap.outline.map(at).reduce((a, p) => ({ x: a.x + p.x, y: a.y + p.y }));
      return { level: gap.level_id, point: { x: sum.x / n, y: sum.y / n } };
    }
    return null;
  };

  const found = ids.flatMap((id) => {
    const f = find(id);
    return f ? [{ id, ...f }] : [];
  });
  const levelId = found[0]?.level;
  if (!levelId) return null;
  const here = found.filter((f) => f.level === levelId);
  return {
    levelId,
    ids: new Set(here.map((f) => f.id)),
    points: here.flatMap((f) => (f.point ? [f.point] : [])),
  };
}
