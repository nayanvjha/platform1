import type { PlanScene } from '@tatva/contracts';
import { analysePlan } from '@tatva/design';
import type { Side } from '../room-view/types';

/**
 * Where a person says the door and the windows are. It goes to Tatva's server as
 * their own words, so it is kept as something they said: never as assumed, and never as measured.
 */
export interface Placed {
  kind: 'door' | 'window';
  side: Side;
  /** From the left corner of a top or bottom wall, or the top corner of a left or right wall. */
  at_mm: number;
  width_mm: number;
  height_mm: number;
  sill_mm: number;
}
export interface Room {
  width_mm: number;
  length_mm: number;
}

/** What is drawn until a person has other sizes. The server uses the same ones. */
export const USUAL = {
  door: { width_mm: 900, height_mm: 2_100, sill_mm: 0 },
  window: { width_mm: 1_500, height_mm: 1_200, sill_mm: 900 },
} as const;
const CORNER_MM = 150;
const INCH = 25.4;

export const isFlat = (side: Side) => side === 'top' || side === 'bottom';
export const wallOf = (r: Room, side: Side) => (isFlat(side) ? r.width_mm : r.length_mm);
/** The corner a distance is taken from. */
export const cornerOf = (side: Side) => (isFlat(side) ? 'left' : 'top');

/** The same opening, moved only as far as it must be to stand on its wall. */
export const kept = (r: Room, o: Placed): Placed => ({
  ...o,
  at_mm: Math.max(0, Math.min(wallOf(r, o.side) - o.width_mm, o.at_mm)),
});
/** On this wall, where such an opening usually is. */
export function usually(r: Room, side: Side, o: Omit<Placed, 'side' | 'at_mm'>): Placed {
  const free = wallOf(r, side) - o.width_mm;
  return kept(r, {
    ...o,
    side,
    at_mm: o.kind === 'door' ? free - CORNER_MM : Math.round(free / 2),
  });
}
/** With its middle at this distance along the wall, to the nearest inch. */
export const centredAt = (r: Room, o: Placed, side: Side, middle: number): Placed =>
  kept(r, { ...o, side, at_mm: Math.round(Math.round((middle - o.width_mm / 2) / INCH) * INCH) });

/** The wall nearest to a point in the room, and how far along it the point is. */
export function nearestWall(r: Room, p: { x: number; y: number }): { side: Side; along: number } {
  const far: [Side, number][] = [
    ['top', Math.abs(p.y)],
    ['bottom', Math.abs(r.length_mm - p.y)],
    ['left', Math.abs(p.x)],
    ['right', Math.abs(r.width_mm - p.x)],
  ];
  const side = far.reduce((a, b) => (b[1] < a[1] ? b : a))[0];
  return { side, along: isFlat(side) ? p.x : p.y };
}

/** Feet and inches for the form, to a tenth of an inch. */
export function feet(mm: number): { ft: string; in: string } {
  const tenths = Math.round((mm / INCH) * 10);
  return { ft: String(Math.floor(tenths / 120)), in: String((tenths % 120) / 10) };
}
export const feetWords = (mm: number) => {
  const f = feet(mm);
  return `${f.ft} feet ${f.in} inches`;
};

/** A typed distance from the corner, or what is wrong with it. */
export function distance(
  r: Room,
  o: Placed,
  v: { ft: string; in: string },
): { mm: number } | { error: string } {
  const [ft, inch] = [v.ft.trim() || '0', v.in.trim() || '0'];
  if (!(v.ft.trim() || v.in.trim())) return { error: 'Add a distance, for example 2 feet' };
  if (!/^\d{1,2}$/.test(ft) || !/^\d{1,2}(\.\d)?$/.test(inch) || Number(inch) >= 12)
    return { error: 'Use numbers, with inches below 12' };
  const mm = Math.round(Number(ft) * 12 * INCH + Number(inch) * INCH);
  const most = wallOf(r, o.side) - o.width_mm;
  // Feet and inches are read to a tenth of an inch, so the very end of the wall may be a hair over.
  if (mm > most + 2)
    return { error: `This ${o.kind} can start at most ${feetWords(most)} from this corner` };
  return { mm: Math.min(mm, most) };
}

/** What is being typed for one of the openings. */
export interface Draft {
  index: number;
  ft: string;
  in: string;
}
export function draftError(r: Room, all: readonly Placed[], d: Draft | null): string | null {
  const o = d && all[d.index];
  const found = o ? distance(r, o, d) : null;
  return found && 'error' in found ? found.error : null;
}

/** Two openings in one place, or null. */
export function clash(all: readonly Placed[]): string | null {
  for (const [i, a] of all.entries())
    for (const b of all.slice(i + 1))
      if (a.side === b.side && a.at_mm < b.at_mm + b.width_mm && b.at_mm < a.at_mm + a.width_mm)
        return a.kind === b.kind
          ? `Two ${a.kind}s are in the same place on the ${a.side} wall. Move one of them.`
          : `The door and a window are in the same place on the ${a.side} wall. Move one of them.`;
  return null;
}

/** As a person would write it. A size is named only when it is not the usual one. */
export function openingWords(all: readonly Placed[]): string {
  return all
    .map((o) => {
      const u = USUAL[o.kind];
      const parts = [
        o.width_mm === u.width_mm ? '' : `${o.width_mm} mm wide`,
        o.height_mm === u.height_mm ? '' : `${o.height_mm} mm high`,
        o.sill_mm === u.sill_mm ? '' : `${o.sill_mm} mm above the floor`,
        `${o.at_mm} mm from the ${cornerOf(o.side)} corner`,
      ].filter(Boolean);
      return `The ${o.kind} on the ${o.side} wall is ${parts.join(', ')}.`;
    })
    .join(' ');
}

export interface FoundRoom extends Room {
  id: string;
  name: string;
  height_mm: number;
  openings: Placed[];
  /** Doors and windows of a size this page cannot draw. */
  left_out: number;
  /** Every wall was read in the room with a tape or a laser. */
  measured: boolean;
}

/** The rooms of a plan that this page can start from: four straight walls, drawn square. */
export function roomsIn(scene: PlanScene): FoundRoom[] {
  return scene.levels.flatMap((level) => {
    const an = analysePlan(scene, level.id);
    return an.rooms.flatMap((g): FoundRoom[] => {
      const ps = g.inner_polygon;
      if (ps.length < 4 || g.holes.length) return [];
      const [xs, ys] = [ps.map((p) => p.x), ps.map((p) => p.y)];
      const [x0, y0, x1, y1] = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
      // On the edge of its own outline everywhere, so the outline is a plain rectangle.
      const near = (a: number, b: number) => Math.abs(a - b) < 2;
      const square = ps.every((p, i) => {
        const q = ps[(i + 1) % ps.length]!;
        return (
          (near(p.x, q.x) && (near(p.x, x0) || near(p.x, x1))) ||
          (near(p.y, q.y) && (near(p.y, y0) || near(p.y, y1)))
        );
      });
      if (!square) return [];
      const room = { width_mm: Math.round(x1 - x0), length_mm: Math.round(y1 - y0) };
      const mine = an.openings.filter((o) => o.wall && o.sides.includes(g.room.id));
      const openings = mine.flatMap(({ opening: o, centre }): Placed[] => {
        if (!centre) return [];
        const { side, along } = nearestWall(room, { x: centre.x - x0, y: centre.y - y0 });
        const p: Placed = {
          kind: o.kind === 'window' ? 'window' : 'door',
          side,
          at_mm: Math.round(along - o.width_mm / 2),
          width_mm: o.width_mm,
          height_mm: o.height_mm,
          sill_mm: o.kind === 'window' ? o.sill_mm : 0,
        };
        const fits =
          p.width_mm >= 400 &&
          p.width_mm <= Math.min(3_600, wallOf(room, side)) &&
          p.height_mm >= 400 &&
          p.height_mm <= 3_000 &&
          p.sill_mm <= 2_000;
        return fits ? [kept(room, p)] : [];
      });
      const walls = [...an.walls.values()].filter((w) =>
        an.edges.some((e) => e.wall_id === w.wall.id && e.faces.includes(g.face ?? -2)),
      );
      return [
        {
          ...room,
          id: g.room.id,
          name: g.room.name,
          height_mm: (level.wall_height ?? scene.wall_height).value_mm,
          openings,
          left_out: mine.length - openings.length,
          measured:
            walls.length > 0 &&
            walls.every((w) => ['sensor', 'site_verified'].includes(w.wall.length.source)),
        },
      ];
    });
  });
}
