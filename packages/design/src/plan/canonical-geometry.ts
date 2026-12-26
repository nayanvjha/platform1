import type { PlanScene } from '@tatva/contracts';
import { analysePlan, pointAt } from './analyse';
import { columnPolygon } from './columns';
import { wallFaces } from './faces';
import { furnitureBoxes } from './furniture/boxes';
import { levelWallHeight } from './model';
import { compareIds } from './robust';
import { PLAN_RULES_VERSION } from './validate';
import { stairSolids } from './stairs';

/**
 * PS-04 (FR-1): the one geometry every view and export must agree with. Each element of the plan
 * (wall piece with its joins resolved, door or window
 * cut across its wall, room floor inside the wall faces, furniture box, stair tread
 * or landing, column) as a footprint polygon and a height range, every number rounded half away
 * from zero to whole millimetres, sorted by id. Built only from the shared geometry functions
 * (`wallFaces`, `furnitureBoxes`, `stairSolids`, `columnPolygon`), never from a writer, so the
 * export checker (part 2) can read each file back and compare it with this.
 *
 * Three hashes exist and mean different things: `sceneGeometryHash` (here: the geometry itself),
 * `geometryFingerprint` (review linking) and the phone 3D bridge's `sceneHash` (what the WebView
 * was handed).
 */

export type CanonicalKind = 'wall_piece' | 'opening' | 'floor' | 'furniture' | 'stair' | 'column';

export interface CanonicalElement {
  /** Stable across formats: wall pieces are `<wall id>#<piece>`, stair solids `<stair id>#<n>`. */
  id: string;
  kind: CanonicalKind;
  level_id: string;
  /** Footprint, plan coordinates in whole millimetres. */
  polygon_mm: [number, number][];
  /** Bottom and top, millimetres above the level's floor. */
  z0_mm: number;
  z1_mm: number;
}

/** Half away from zero, so a value and its negative round the same distance (FR-1). */
export const roundHalfAwayMm = (v: number): number => Math.sign(v) * Math.round(Math.abs(v));

/**
 * FR-3: an outline as every writer draws it: corners on whole millimetres, a corner that lands on
 * the one before it dropped. Rounded once, here, so two formats (or a 32-bit float) cannot round the
 * same corner two ways, and neighbours that share a corner still share it.
 */
export function wholeOutline(pts: readonly { x: number; y: number }[]): { x: number; y: number }[] {
  const all = pts.map((p) => ({ x: roundHalfAwayMm(p.x), y: roundHalfAwayMm(p.y) }));
  return all.filter((p, i) => {
    const before = all[(i + all.length - 1) % all.length]!;
    return p.x !== before.x || p.y !== before.y;
  });
}

const poly = (pts: readonly { x: number; y: number }[]): [number, number][] =>
  pts.map((p) => [roundHalfAwayMm(p.x), roundHalfAwayMm(p.y)]);

export function canonicalGeometry(plan: PlanScene): CanonicalElement[] {
  const out: CanonicalElement[] = [];
  for (const level of plan.levels) {
    const analysis = analysePlan(plan, level.id);
    const height = roundHalfAwayMm(levelWallHeight(plan, level.id).value_mm);
    for (const f of wallFaces(plan, analysis, level.id).faces)
      out.push({
        id: `${f.wall_id}#${f.piece}`,
        kind: 'wall_piece',
        level_id: level.id,
        polygon_mm: poly(f.polygon),
        z0_mm: 0,
        z1_mm: height,
      });
    // The gap a door or window leaves in its wall. Without it, moving a door left the hash as it was.
    for (const { opening: o, wall: g } of analysis.openings) {
      if (!g) continue;
      const half = g.wall.thickness_mm / 2;
      const at = (t: number, side: number) => {
        const p = pointAt(g, t);
        return { x: p.x - g.dir.y * half * side, y: p.y + g.dir.x * half * side };
      };
      const [a, b] = [o.offset_mm - o.width_mm / 2, o.offset_mm + o.width_mm / 2];
      out.push({
        id: o.id,
        kind: 'opening',
        level_id: level.id,
        polygon_mm: poly([at(a, -1), at(b, -1), at(b, 1), at(a, 1)]),
        z0_mm: roundHalfAwayMm(o.sill_mm),
        z1_mm: roundHalfAwayMm(o.sill_mm + o.height_mm),
      });
    }
    for (const r of analysis.rooms) {
      // The floor inside the wall faces; a room whose inner outline could not be worked out keeps
      // its centre-line outline (as every writer draws it), so no floor is silently dropped.
      const outline = r.inner_polygon.length >= 3 ? r.inner_polygon : r.polygon;
      if (outline && outline.length >= 3)
        out.push({
          id: r.room.id,
          kind: 'floor',
          level_id: level.id,
          polygon_mm: poly(outline),
          z0_mm: 0,
          z1_mm: 0,
        });
    }
    for (const b of furnitureBoxes(plan, level.id))
      out.push({
        id: b.id,
        kind: 'furniture',
        level_id: level.id,
        polygon_mm: poly(b.polygon),
        z0_mm: roundHalfAwayMm(b.z0),
        z1_mm: roundHalfAwayMm(b.z1),
      });
    for (const c of plan.columns.filter((x) => x.level_id === level.id))
      out.push({
        id: c.id,
        kind: 'column',
        level_id: level.id,
        polygon_mm: poly(columnPolygon(c)),
        z0_mm: 0,
        z1_mm: height,
      });
    for (const s of plan.stairs.filter((x) => x.from_level_id === level.id))
      stairSolids(s, plan.levels).forEach((solid, n) =>
        out.push({
          id: `${s.id}#${n}`,
          kind: 'stair',
          level_id: level.id,
          polygon_mm: poly(solid.polygon),
          z0_mm: roundHalfAwayMm(solid.z0),
          z1_mm: roundHalfAwayMm(solid.z1),
        }),
      );
  }
  return out.sort((a, b) => compareIds(a.id, b.id));
}

async function sha256Hex(text: string): Promise<string> {
  const d = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export const geometryHashLine = (hash: string): string =>
  `Tatva geometry_hash ${hash} rules ${PLAN_RULES_VERSION}`;

/**
 * SHA-256 of the canonical JSON of `canonicalGeometry(plan)` (FR-1). Every element above is built
 * with its keys already in alphabetical order, so plain `JSON.stringify` writes the same text as
 * `canonicalJson` in a fifth of the time (AC-6). The oracle test holds the two equal.
 */
export function sceneGeometryHash(plan: PlanScene): Promise<string> {
  return sha256Hex(JSON.stringify(canonicalGeometry(plan)));
}
