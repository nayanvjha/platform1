import type { PlanScene } from '@tatva/contracts';
import { convertLength, wallLengths } from '../plan/dimension-semantics';
import { calibrationFromReference, type ScaleError } from './scale';

/** What the person measured: a tape laid inside the room, or the wall as it is drawn. */
export type WallLengthBasis = 'inside_face' | 'centre_line';

export type WallCalibration =
  | { ok: true; factor: number; pixels: number; mmPerPx: number }
  | { ok: false; error: ScaleError | 'wall_not_found' | 'no_picture'; pixels: number | null };

/**
 * PS-02 (FR-1, FR-7, FR-8): the scale of a level from one wall already traced on it, for a screen
 * too small to pick two exact points. The two points are the wall's own ends. A length measured
 * inside the room is first turned into the drawn (centre to centre) length with the wall's joins,
 * whose thickness does not change with the scale. Never throws.
 */
export function calibrationFromWall(input: {
  plan: PlanScene;
  levelId: string;
  wallId: string;
  basis: WallLengthBasis;
  realLengthMm: number;
}): WallCalibration {
  const { plan, levelId, wallId } = input;
  const mmPerPx = plan.levels.find((l) => l.id === levelId)?.underlay?.mm_per_px;
  if (!mmPerPx) return { ok: false, error: 'no_picture', pixels: null };
  const wall = plan.walls.find((w) => w.id === wallId);
  const a = plan.nodes.find((n) => n.id === wall?.a);
  const b = plan.nodes.find((n) => n.id === wall?.b);
  if (!wall || !a || !b || a.level_id !== levelId || !wallLengths(plan, wallId, levelId))
    return { ok: false, error: 'wall_not_found', pixels: null };
  const pixels = Math.hypot(b.x_mm - a.x_mm, b.y_mm - a.y_mm) / mmPerPx;
  const real = input.realLengthMm;
  const checked = (realLengthMm: number) =>
    calibrationFromReference({
      mmPerPx,
      a: { x: a.x_mm, y: a.y_mm },
      b: { x: b.x_mm, y: b.y_mm },
      realLengthMm,
    });
  // The limits are for the length the person typed, before it is turned into the drawn one.
  const typed = checked(real);
  if (!typed.ok) return { ok: false, error: typed.error, pixels };
  const drawn =
    input.basis === 'centre_line'
      ? real
      : convertLength(plan, wallId, input.basis, real, 'centre_line', levelId)!.value_mm;
  const res = checked(drawn);
  return res.ok ? { ...res, pixels } : { ok: false, error: res.error, pixels };
}
