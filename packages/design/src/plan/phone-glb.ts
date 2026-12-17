import type { PlanFurniture, PlanScene } from '@tatva/contracts';
import { analysePlan } from './analyse';
import { roomAt } from './furniture/clearance';
import { parseGlb } from './glb-merge';
import { focusLevel, levelsByElevation } from './levels';
import { planLevel } from './model';

/**
 * AHS-P08.2: the phone profile of the plan GLB (doc 24 section 4.6). The phone never downloads the
 * 40 MiB desktop budget: one floor at a time, true-size boxes for the whole floor, and real models
 * only in a single-room view, at most `models_per_room` of them (part assemblies, AHS-P03.4, also
 * only for that room). `planToGlb` itself is unchanged; the profile only narrows what it is given.
 *
 * Every figure is an ESTIMATE proposed in doc 24 (from Google Scene Viewer guidance), to be checked
 * on the founder's phones in the AHS-P08.1 walk. No meshopt or Draco: the viewer D-AHS-08 names (the
 * web three.js view in a WebView) draws from the plan itself, so compression buys nothing yet.
 */
export const PHONE_GLB_BUDGET = {
  /** Bytes one phone GLB may carry, embedded models included. */
  bytes: 10 * 1024 * 1024,
  /** Triangles one phone GLB may carry. */
  triangles: 50_000,
  /** Real models in one single-room view (the web's `MODELS_PER_ROOM_LOW_END`). */
  models_per_room: 3,
  /** Longest texture edge on a low-end phone (not enforced here: Tatva writes no textures). */
  texture_px: 1_024,
} as const;

export interface PhoneGlbOptions {
  /** The floor to send (default: the lowest). */
  levelId?: string | null;
  /** A single-room view: only then may real models be embedded. */
  roomId?: string | null;
}

/**
 * The scene the phone profile exports: one floor only (stairs left out, as `focusLevel`). Throws
 * for a floor not in the plan, even a one-floor plan.
 */
export function phoneGlbScene(scene: PlanScene, opts: PhoneGlbOptions = {}): PlanScene {
  const levelId = opts.levelId ?? levelsByElevation(scene)[0]?.id ?? null;
  return focusLevel(scene, planLevel(scene, levelId).id);
}

/**
 * The pieces standing in one room of the floor sent (in plan order). Throws when the room is not on
 * that floor, so a wrong id never silently embeds nothing.
 */
export function phoneGlbRoomPieces(floor: PlanScene, roomId: string): PlanFurniture[] {
  const level = floor.levels[0]!;
  if (!floor.rooms.some((r) => r.id === roomId && r.level_id === level.id))
    throw new Error(`No room ${roomId} on this floor.`);
  const an = analysePlan(floor, level.id);
  return floor.furniture.filter(
    (f) => f.level_id === level.id && roomAt(an, { x: f.x_mm, y: f.y_mm })?.room.id === roomId,
  );
}

/**
 * The catalogue variants whose real models the phone profile may embed: none without a room, else
 * those of the pieces in that room, at most `models_per_room`.
 */
export function phoneGlbVariantIds(floor: PlanScene, roomId?: string | null): string[] {
  if (!roomId) return [];
  const ids: string[] = [];
  for (const f of phoneGlbRoomPieces(floor, roomId)) {
    if (f.item.kind !== 'catalogue' || !f.item.variant_ref) continue;
    if (!ids.includes(f.item.variant_ref)) ids.push(f.item.variant_ref);
    if (ids.length === PHONE_GLB_BUDGET.models_per_room) break;
  }
  return ids;
}

/** Triangles in a GLB (indexed and plain triangle lists), for the budget check. */
export function glbTriangleCount(glb: Uint8Array): number {
  const p = parseGlb(glb);
  if (typeof p === 'string') throw new Error(p);
  const accessors = (p.json.accessors as { count: number }[] | undefined) ?? [];
  const meshes =
    (p.json.meshes as
      | { primitives: { mode?: number; indices?: number; attributes: { POSITION: number } }[] }[]
      | undefined) ?? [];
  let n = 0;
  for (const m of meshes)
    for (const prim of m.primitives) {
      if ((prim.mode ?? 4) !== 4) continue;
      const count =
        prim.indices !== undefined
          ? accessors[prim.indices]!.count
          : accessors[prim.attributes.POSITION]!.count;
      n += Math.floor(count / 3);
    }
  return n;
}
