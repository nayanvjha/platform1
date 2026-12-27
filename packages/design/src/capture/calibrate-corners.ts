import type { PlanScene } from '@tatva/contracts';
import { analysePlan } from '../plan/analyse';
import type { WallLengthBasis } from './calibrate-wall';
import { calibrationFromReference, type ScaleError } from './scale';

/** One corner of a room, for a person to name as an end of what they measured. */
export interface RoomCorner {
  /** Where the middles of the two walls meet, in scene millimetres. */
  at: { x: number; y: number };
  /**
   * From there to the corner of the floor, in real millimetres: it follows from the thickness of the
   * two walls, which setting the scale does not change.
   */
  inset: { x: number; y: number };
  /** Where it is in the room as drawn, for its spoken name. */
  down: 'top' | 'bottom';
  across: 'left' | 'right';
}

/** A bend smaller than this (as a sine) is one wall going on, not a corner. */
const STRAIGHT = 0.05;

/**
 * The corners of a room in the order its walls run, or none while its walls do not close. A point
 * where another wall only meets a straight side is left out.
 */
export function roomCorners(plan: PlanScene, levelId: string, roomId: string): RoomCorner[] {
  const an = analysePlan(plan, levelId);
  const face = an.faces[an.rooms.find((r) => r.room.id === roomId)?.face ?? -1];
  if (!face) return [];
  const ring = face.polygon;
  const n = ring.length;
  const side = ring.map((p, i) => {
    const q = ring[(i + 1) % n]!;
    const long = Math.hypot(q.x - p.x, q.y - p.y) || 1;
    const half = (an.walls.get(face.ring_walls[i]!)?.wall.thickness_mm ?? 0) / 2;
    return { x: (q.x - p.x) / long, y: (q.y - p.y) / long, half };
  });
  const doubled = ring.reduce((sum, p, i) => {
    const q = ring[(i + 1) % n]!;
    return sum + p.x * q.y - q.x * p.y;
  }, 0);
  // Which side of a wall the floor is on, going round.
  const s = doubled > 0 ? 1 : -1;
  const [xs, ys] = [ring.map((p) => p.x), ring.map((p) => p.y)];
  const middle = {
    x: (Math.min(...xs) + Math.max(...xs)) / 2,
    y: (Math.min(...ys) + Math.max(...ys)) / 2,
  };
  return ring.flatMap((at, i): RoomCorner[] => {
    const [a, b] = [side[(i + n - 1) % n]!, side[i]!];
    const turn = a.x * b.y - a.y * b.x;
    if (Math.abs(turn) < STRAIGHT) return [];
    // The point `half` a wall inside both walls.
    const [ha, hb] = [a.half * s, b.half * s];
    return [
      {
        at,
        inset: { x: (b.x * ha - a.x * hb) / turn, y: (b.y * ha - a.y * hb) / turn },
        down: at.y < middle.y ? 'top' : 'bottom',
        across: at.x < middle.x ? 'left' : 'right',
      },
    ];
  });
}

export type CornerCalibration =
  | { ok: true; factor: number; pixels: number; mmPerPx: number }
  | { ok: false; error: ScaleError | 'corners_not_found' | 'no_picture'; pixels: number | null };

/**
 * PS-02 (FR-1, FR-3): the scale of a level from two corners of a room, for a length no single wall
 * gives (across a room, or corner to corner). The points are the drawing's own corners, so neither
 * has to be placed by hand. A length measured inside the room is turned into the drawn one with the
 * walls' real thickness. Never throws.
 */
export function calibrationFromCorners(input: {
  plan: PlanScene;
  levelId: string;
  roomId: string;
  /** Two places in `roomCorners`. */
  corners: readonly [number, number];
  basis: WallLengthBasis;
  realLengthMm: number;
}): CornerCalibration {
  const { plan, levelId } = input;
  const mmPerPx = plan.levels.find((l) => l.id === levelId)?.underlay?.mm_per_px;
  if (!mmPerPx) return { ok: false, error: 'no_picture', pixels: null };
  const all = roomCorners(plan, levelId, input.roomId);
  const [a, b] = input.corners.map((i) => all[i]);
  if (!a || !b || a === b) return { ok: false, error: 'corners_not_found', pixels: null };
  const d = { x: b.at.x - a.at.x, y: b.at.y - a.at.y };
  const pixels = Math.hypot(d.x, d.y) / mmPerPx;
  const checked = (realLengthMm: number) =>
    calibrationFromReference({ mmPerPx, a: a.at, b: b.at, realLengthMm });
  // The limits are for the length the person typed, before it is turned into the drawn one.
  const real = input.realLengthMm;
  const typed = checked(real);
  if (!typed.ok) return { ok: false, error: typed.error, pixels };
  if (input.basis === 'centre_line') return { ...typed, pixels };
  // Scaled by k, the two floor corners are k * d + e apart, and that is what was measured.
  const e = { x: b.inset.x - a.inset.x, y: b.inset.y - a.inset.y };
  const dd = d.x * d.x + d.y * d.y;
  const de = d.x * e.x + d.y * e.y;
  const root = de * de - dd * (e.x * e.x + e.y * e.y - real * real);
  const k = root < 0 ? 0 : (Math.sqrt(root) - de) / dd;
  const res = checked(k * Math.sqrt(dd));
  return res.ok ? { ...res, pixels } : { ok: false, error: res.error, pixels };
}
