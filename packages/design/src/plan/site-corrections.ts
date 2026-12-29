import type { PlanScene } from '@tatva/contracts';
import { analysePlan, isAxisRectangle } from './analyse';
import { applyPlanCommand, type PlanCommand } from './commands';
import { compareIds } from './robust';
import { drawnWallLengths } from './site-visit';

/**
 * PS-03 (FR-1 to FR-4): like-for-like site comparison. A visitor's tape runs from one inside wall
 * face to the other, so an inside-face reading is compared with the inside-face length of that
 * wall in the room it was taken from, not the node-to-node centre line. Older readings (no basis)
 * keep the centre-line comparison and say so. A real disagreement becomes a proposal the plan
 * owner may apply as a new version; nothing here moves geometry by itself, and a visitor never
 * does. Pure and deterministic.
 */
export type SiteReadingBasis = 'inside_face' | 'centre_line_legacy';

export interface SiteReadingInput {
  element_id: string;
  measured_mm: number;
  photos: number;
  /** Absent: an older app (centre to centre). */
  basis?: SiteReadingBasis | null;
  /** The room the inside face was read from (needed for `inside_face`). */
  room_id?: string | null;
}

export const SITE_BASIS_WORDS: Readonly<Record<SiteReadingBasis, string>> = {
  inside_face: 'inside face to inside face',
  centre_line_legacy: 'centre to centre (older app)',
};

/** FR-8: what the visitor is asked to measure. */
export const SITE_MEASURE_GUIDANCE =
  'Measure from the inside face of this wall to the inside face of the wall at the other end, about 1,000 mm above the floor, from the room named here.';
/** FR-3: a wall on no closed room cannot be read inside face. */
export const SITE_OPEN_WALL_WORDS = 'Measure centre to centre or skip.';

const PARALLEL = Math.sin((0.5 * Math.PI) / 180);

/**
 * The inside-face length of each wall in each closed room it bounds: the room's floor outline
 * edges that run along the wall at half its thickness, on the room's side, summed. A wall that
 * bounds two rooms has two lengths; a wall on no closed room has none (FR-3).
 */
export function insideFaceWallLengths(
  plan: PlanScene,
  levelId?: string | null,
): Map<string, Map<string, number>> {
  const out = new Map<string, Map<string, number>>();
  const levels = levelId ? [levelId] : plan.levels.map((l) => l.id);
  for (const lv of levels) {
    const an = analysePlan(plan, lv);
    const walls = [...an.walls.values()].filter((w) => w.length_mm > 0);
    for (const r of an.rooms) {
      const poly = r.inner_polygon;
      if (!poly || poly.length < 3) continue;
      for (let i = 0; i < poly.length; i++) {
        const p = poly[i]!;
        const q = poly[(i + 1) % poly.length]!;
        const L = Math.hypot(q.x - p.x, q.y - p.y);
        if (L < 1) continue;
        const u = { x: (q.x - p.x) / L, y: (q.y - p.y) / L };
        const mid = { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 };
        for (const w of walls) {
          if (Math.abs(u.x * w.dir.y - u.y * w.dir.x) > PARALLEL) continue;
          const dx = mid.x - w.a.x;
          const dy = mid.y - w.a.y;
          const along = dx * w.dir.x + dy * w.dir.y;
          const across = Math.abs(dx * w.dir.y - dy * w.dir.x);
          const half = w.wall.thickness_mm / 2;
          if (Math.abs(across - half) > 1) continue;
          if (along < -half || along > w.length_mm + half) continue;
          const byRoom = out.get(w.wall.id) ?? new Map<string, number>();
          byRoom.set(r.room.id, (byRoom.get(r.room.id) ?? 0) + L);
          out.set(w.wall.id, byRoom);
        }
      }
    }
  }
  for (const byRoom of out.values()) for (const [k, v] of byRoom) byRoom.set(k, Math.round(v));
  return out;
}

export interface SiteDifferenceV2 {
  wall_id: string;
  room_id: string | null;
  basis: SiteReadingBasis;
  basis_words: string;
  drawn_mm: number;
  measured_mm: number;
  /** measured minus drawn (negative when shorter on site). */
  difference_mm: number;
  within_tolerance: boolean;
  photos: number;
}

/**
 * FR-2: an inside-face reading against that wall's inside-face length in that room; an older
 * reading (no basis) against the centre line, labelled. An inside-face reading of a wall that does
 * not bound the named closed room is left out (nothing to compare it with; never a guess).
 * Largest difference first, then by wall id.
 */
export function compareSiteMeasurementsV2(
  plan: PlanScene,
  readings: readonly SiteReadingInput[],
  toleranceMm: number,
): SiteDifferenceV2[] {
  const centre = drawnWallLengths(plan);
  const inside = insideFaceWallLengths(plan);
  const out: SiteDifferenceV2[] = [];
  for (const m of readings) {
    const basis: SiteReadingBasis = m.basis ?? 'centre_line_legacy';
    const drawn =
      basis === 'inside_face'
        ? m.room_id
          ? inside.get(m.element_id)?.get(m.room_id)
          : undefined
        : centre.get(m.element_id);
    if (drawn === undefined) continue;
    const diff = Math.round(m.measured_mm - drawn);
    out.push({
      wall_id: m.element_id,
      room_id: basis === 'inside_face' ? (m.room_id ?? null) : null,
      basis,
      basis_words: SITE_BASIS_WORDS[basis],
      drawn_mm: drawn,
      measured_mm: Math.round(m.measured_mm),
      difference_mm: diff,
      within_tolerance: Math.abs(diff) <= toleranceMm,
      photos: m.photos,
    });
  }
  return out.sort(
    (a, b) =>
      Math.abs(b.difference_mm) - Math.abs(a.difference_mm) || compareIds(a.wall_id, b.wall_id),
  );
}

export type SiteCorrectionOutcome = 'apply_side_move' | 'needs_redraw' | 'ambiguous';

export interface SiteCorrectionProposal {
  /** Stable: `<wall id>@<room id>`. */
  id: string;
  wall_id: string;
  room_id: string;
  measured_inside_mm: number;
  drawn_inside_mm: number;
  /** The centre-line length the measurement implies for this wall. */
  implied_centre_mm: number;
  /** measured minus drawn. */
  delta_mm: number;
  outcome: SiteCorrectionOutcome;
  /** Only for `apply_side_move`: the one command the owner may apply. */
  command: PlanCommand | null;
  reason: string;
}

const SIDES = ['north', 'east', 'south', 'west'] as const;

/**
 * FR-4: one proposal per out-of-tolerance inside-face reading. `apply_side_move` when the room is a
 * rectangle along the plan axes and moving one of its two end sides makes the inside length match
 * (within 1 mm) without changing any other room's area; `needs_redraw` otherwise; `ambiguous` when
 * two readings of the same wall in the same room disagree by more than the tolerance, or when every
 * move that suits this reading would leave another wall it moves outside the tolerance of that wall's
 * own reading: opposite walls read differently mean a wrong reading or a room out of square, and
 * a straight move can be right for only one of them (re-measure).
 * The proposal is checked by applying the command to a copy; the plan given is never changed.
 */
export function proposeSiteCorrections(
  plan: PlanScene,
  readings: readonly SiteReadingInput[],
  toleranceMm: number,
): SiteCorrectionProposal[] {
  const groups = new Map<string, SiteReadingInput[]>();
  for (const m of readings) {
    if (m.basis !== 'inside_face' || !m.room_id) continue;
    const key = `${m.element_id}@${m.room_id}`;
    groups.set(key, [...(groups.get(key) ?? []), m]);
  }
  const inside = insideFaceWallLengths(plan);
  const centre = drawnWallLengths(plan);
  const base = new Map(analyseAll(plan).map((r) => [r.id, r.area]));
  const out: SiteCorrectionProposal[] = [];
  for (const [key, ms] of [...groups].sort(([a], [b]) => compareIds(a, b))) {
    const { element_id: wallId, room_id } = ms[0]!;
    const roomId = room_id!;
    const drawn = inside.get(wallId)?.get(roomId);
    const centreLen = centre.get(wallId);
    if (drawn === undefined || centreLen === undefined) continue;
    const values = ms.map((m) => Math.round(m.measured_mm));
    const measured = Math.round(values.reduce((s, v) => s + v, 0) / values.length);
    const delta = measured - drawn;
    if (Math.abs(delta) <= toleranceMm && Math.max(...values) - Math.min(...values) <= toleranceMm)
      continue;
    const proposal = (
      outcome: SiteCorrectionOutcome,
      reason: string,
      command: PlanCommand | null = null,
    ): SiteCorrectionProposal => ({
      id: key,
      wall_id: wallId,
      room_id: roomId,
      measured_inside_mm: measured,
      drawn_inside_mm: drawn,
      implied_centre_mm: centreLen + delta,
      delta_mm: delta,
      outcome,
      command,
      reason,
    });
    if (Math.max(...values) - Math.min(...values) > toleranceMm) {
      out.push(proposal('ambiguous', 'Two readings of this wall disagree. Measure it again.'));
      continue;
    }
    const { command: found, against } = sideMove(
      plan,
      wallId,
      roomId,
      measured,
      delta,
      base,
      [...groups].filter(([k]) => k !== key).flatMap(([, others]) => others),
      toleranceMm,
    );
    if (!found && against !== null) {
      out.push(
        proposal(
          'ambiguous',
          `Another wall this change would move was measured as ${against.toLocaleString('en-IN')} mm, so both cannot be right. Measure both walls again. If they still differ, the room is not square.`,
        ),
      );
      continue;
    }
    out.push(
      found
        ? proposal('apply_side_move', 'One side of the room moves; no other room changes.', found)
        : proposal(
            'needs_redraw',
            'This room is not a simple rectangle, or the change would move another room. Redraw it in the Plan Studio.',
          ),
    );
  }
  return out;
}

function analyseAll(plan: PlanScene): { id: string; area: number }[] {
  return plan.levels.flatMap((l) =>
    analysePlan(plan, l.id).rooms.map((r) => ({ id: r.room.id, area: Math.round(r.area_mm2) })),
  );
}

function sideMove(
  plan: PlanScene,
  wallId: string,
  roomId: string,
  measured: number,
  delta: number,
  base: Map<string, number>,
  /** Every other inside-face reading of the visit, and how far one may be from the plan. */
  others: readonly SiteReadingInput[],
  toleranceMm: number,
): { command: PlanCommand | null; against: number | null } {
  const none = { command: null, against: null };
  let against: number | null = null;
  const level = plan.levels.find((l) =>
    analysePlan(plan, l.id).rooms.some((r) => r.room.id === roomId),
  );
  if (!level) return none;
  const geom = analysePlan(plan, level.id).rooms.find((r) => r.room.id === roomId);
  if (!geom || !isAxisRectangle(geom)) return none;
  const before = insideFaceWallLengths(plan, level.id);
  for (const side of SIDES)
    for (const sign of [1, -1]) {
      const command: PlanCommand = {
        type: 'move_room_side',
        id: roomId,
        side,
        delta_mm: sign * delta,
      };
      let next: PlanScene;
      try {
        next = applyPlanCommand(plan, command);
      } catch {
        continue;
      }
      const after = insideFaceWallLengths(next, level.id);
      const got = after.get(wallId)?.get(roomId);
      if (got === undefined || Math.abs(got - measured) > 1) continue;
      const rooms = analyseAll(next).filter((r) => r.id !== roomId);
      if (rooms.some((r) => Math.abs(r.area - (base.get(r.id) ?? r.area)) > 1)) continue;
      const clash = others.find((m) => {
        const was = before.get(m.element_id)?.get(m.room_id!);
        const now = after.get(m.element_id)?.get(m.room_id!);
        return now !== undefined && now !== was && Math.abs(m.measured_mm - now) > toleranceMm;
      });
      if (clash) {
        against = Math.round(clash.measured_mm);
        continue;
      }
      return { command, against: null };
    }
  return { command: null, against };
}
