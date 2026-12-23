import type { PlanScene } from '@tatva/contracts';
import { formatMm } from '../units';
import { analysePlan } from './analyse';
import { wallFaces } from './faces';
import { isUnscaled, NOT_SCALED_WORDS } from './model';

/**
 * PS-02 (FR-5 to FR-8): one named meaning for every length a member reads. Walls are stored on
 * their centre line; a tape in a room reads the inside face; the outside face is the building's
 * edge. The face lengths come from `wallFaces` (the joins resolved at both ends, L, T and X), never
 * from a flat offset. `finished_face` is declared but answers the inside face with the assumption
 * `finish_thickness_unknown`: no finish thickness is recorded, and none is invented.
 */
export type DimensionBasis = 'centre_line' | 'inside_face' | 'outside_face' | 'finished_face';

/** The word a label carries for its basis (FR-7); centre line is how walls are drawn and stored. */
export const BASIS_WORDS: Record<DimensionBasis, string> = {
  centre_line: 'centre to centre',
  inside_face: 'inside',
  outside_face: 'outside',
  finished_face: 'inside',
};

/**
 * AC-8 of PS-02: what an exported sheet adds after a size not taken on the centre line (" outside",
 * " inside"). Empty while `mvx_plan_scale_gate` is off, so older sheets print as they did.
 */
export const basisSuffix = (named: boolean, basis: Exclude<DimensionBasis, 'centre_line'>) =>
  named ? ` ${BASIS_WORDS[basis]}` : '';

export interface WallLengths {
  centre_line: number;
  inside_face: number;
  outside_face: number;
}

/**
 * A wall's length on each basis. Each face is read from the pieces' outlines (joins resolved):
 * their corners on that side of the centre line, projected onto the wall's direction. At an end
 * where the wall runs straight on and another wall stands square on one face (a T or X), that
 * face ends at the standing wall's face, half that wall's own thickness from the node; the
 * further-inward of that and the outline's own end is used, so a join the outline already cut is
 * not counted twice. The inside face is the shorter face, the outside face the longer.
 */
export function wallLengths(
  plan: PlanScene,
  wallId: string,
  levelId?: string | null,
): WallLengths | null {
  const faces = wallFaces(plan, analysePlan(plan, levelId), levelId).faces.filter(
    (f) => f.wall_id === wallId,
  );
  const wall = plan.walls.find((w) => w.id === wallId);
  const node = (id: string) => plan.nodes.find((n) => n.id === id);
  const a = wall && node(wall.a);
  const b = wall && node(wall.b);
  if (faces.length === 0 || !wall || !a || !b) return null;
  const len = Math.hypot(b.x_mm - a.x_mm, b.y_mm - a.y_mm) || 1;
  const u = { x: (b.x_mm - a.x_mm) / len, y: (b.y_mm - a.y_mm) / len };
  const along: Record<'left' | 'right', number[]> = { left: [], right: [] };
  let centre = 0;
  for (const f of faces) {
    centre += f.t1 - f.t0;
    for (const p of f.polygon) {
      const dx = p.x - a.x_mm;
      const dy = p.y - a.y_mm;
      const perp = u.x * dy - u.y * dx; // > 0: left of a to b
      if (Math.abs(perp) < 0.5) continue;
      along[perp > 0 ? 'left' : 'right'].push(dx * u.x + dy * u.y);
    }
  }
  const range = (v: number[]) => (v.length >= 2 ? [Math.min(...v), Math.max(...v)] : [0, len]);
  const lo = { left: range(along.left)[0]!, right: range(along.right)[0]! };
  const hi = { left: range(along.left)[1]!, right: range(along.right)[1]! };
  for (const [endId, out] of [
    [wall.a, -1],
    [wall.b, 1],
  ] as const) {
    const end = node(endId)!;
    const dirs = plan.walls
      .filter((w) => w.id !== wallId && (w.a === endId || w.b === endId))
      .map((w) => {
        const far = node(w.a === endId ? w.b : w.a)!;
        const l = Math.hypot(far.x_mm - end.x_mm, far.y_mm - end.y_mm) || 1;
        return { w, d: { x: (far.x_mm - end.x_mm) / l, y: (far.y_mm - end.y_mm) / l } };
      });
    if (!dirs.some(({ d }) => (d.x * u.x + d.y * u.y) * out > 0.999)) continue; // not straight on
    for (const { w, d } of dirs) {
      if (Math.abs(d.x * u.x + d.y * u.y) > 0.001) continue; // only walls square to this one
      const side = u.x * d.y - u.y * d.x > 0 ? 'left' : 'right';
      const half = w.thickness_mm / 2;
      if (out < 0) lo[side] = Math.max(lo[side], half);
      else hi[side] = Math.min(hi[side], len - half);
    }
  }
  const left = hi.left - lo.left;
  const right = hi.right - lo.right;
  return {
    centre_line: centre,
    inside_face: Math.min(left, right),
    outside_face: Math.max(left, right),
  };
}

const actual = (b: DimensionBasis): Exclude<DimensionBasis, 'finished_face'> =>
  b === 'finished_face' ? 'inside_face' : b;

/**
 * A length typed on one basis, on another (FR-8): the difference is the wall's own join amounts at
 * both ends. Null when the wall has no geometry on that level.
 */
export function convertLength(
  plan: PlanScene,
  wallId: string,
  from: DimensionBasis,
  valueMm: number,
  to: DimensionBasis,
  levelId?: string | null,
): { value_mm: number; assumptions: string[] } | null {
  const l = wallLengths(plan, wallId, levelId);
  if (!l) return null;
  const assumptions =
    from === 'finished_face' || to === 'finished_face' ? ['finish_thickness_unknown'] : [];
  return { value_mm: valueMm + (l[actual(to)] - l[actual(from)]), assumptions };
}

/**
 * FR-5: the only way a length is put into words. An unscaled level (an image never calibrated
 * from a typed length) gives "not scaled", never a number; a basis other than the centre line is
 * named after the number ("2,400 mm inside").
 */
export function lengthWords(
  plan: Pick<PlanScene, 'levels'>,
  levelId: string | null | undefined,
  mm: number,
  basis: DimensionBasis = 'centre_line',
  imperial = false,
): string {
  if (isUnscaled(plan, levelId)) return NOT_SCALED_WORDS;
  const n = formatMm(mm, imperial);
  return basis === 'centre_line' ? n : `${n} ${BASIS_WORDS[basis]}`;
}
