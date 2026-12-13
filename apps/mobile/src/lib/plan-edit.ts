import { CatalogueFinishList, type Lock, type PlanScene } from '@tatva/contracts';
import {
  CODE_FINISHES,
  feetInches,
  finishesFromCatalogue,
  isLayerLocked,
  redoDesign,
  runDesign,
  setAllRoomsFinishCommands,
  setRoomFinishCommands,
  simpleFinishes,
  startDesignHistory,
  undoDesign,
  type DesignHistory,
  type FinishInfo,
  type PlanAnalysis,
  type PlanCommand,
  type SimpleUnits,
} from '@tatva/design';
import { api } from './api';

/**
 * Design parity P4.1 (066 to 068): plan editing on the phone, as pure helpers.
 *
 * Tracker decision 3 (founder, 12 Dec 2026) brings plan editing onto the phone; it supersedes the
 * read-only phone viewer of BF-151 / DS-041 (D-BF-1512, D-BF-1517). The BF-151 record (item 5,
 * D-BF-1511) says only "viewing and asking only", with changes "on a laptop or tablet for now"; it
 * records no further reason. The likely concern, a one-finger edit landing in the wrong place on
 * a small screen without the person noticing, is what this answers, with the web editor's own
 * engine and a phone-sized way in:
 *
 * - Every edit is a `PlanCommand` of exactly the shape the web editor builds (`Canvas2D.tsx` and
 *   `Inspector.tsx` in the web app), built by the functions below, so a step button and a drag
 *   send the same command.
 * - Commands run through the shared design history (`runDesign` in `@tatva/design`): the engine's
 *   `applyPlanCommand` (`assertOnSheet`, `assertUnlocked`), the plan's kept locks (`checkLocks`)
 *   and undo and redo, the same pipeline the web editor runs (`runPlanStep`).
 * - Nothing is saved per nudge. The person saves once, as a new version, through the existing
 *   `PUT /plans/:id` with `base_version` (`planRoomsApi.save`, which owns the phone's plan writes);
 *   the server checks the version, the kept locks and the scene again.
 * - Something locked shows no handle at all (`editability`).
 *
 * This file sends no write. Its only request is the catalogue finishes read.
 */

const r = Math.round;

/** The step sizes a person picks for nudges and drags, in millimetres, by the plan's units. */
export const EDIT_STEPS: Readonly<Record<SimpleUnits, readonly number[]>> = {
  metric: [10, 50, 100, 300],
  // 1 inch, 6 inches and 1 foot, to the millimetre (commands carry whole millimetres).
  imperial: [25, 152, 305],
};

/** The step a fresh editor starts on: 100 mm, or 6 inches. */
export const defaultStep = (units: SimpleUnits): number => (units === 'metric' ? 100 : 152);

/** A length in the person's units: "300 mm", or feet and inches. */
export function stepText(mm: number, units: SimpleUnits): string {
  if (units === 'metric') return `${r(mm)} mm`;
  const abs = Math.abs(mm);
  // Under a foot, inches alone read better than "0 ft 6 in".
  if (abs < 300) return `${r(abs / 25.4)} in`;
  return feetInches(abs);
}

/** A drag or a typed amount snapped to the chosen step (the web snaps a wall to its grid step). */
export const snapToStep = (mm: number, step: number): number => r(mm / step) * step;

// ---------------------------------------------------------------------------------------------
// Commands, in the web editor's exact shapes.

/** Web `Canvas2D` room drag: `move_room` with whole-millimetre deltas. */
export function moveRoomCommand(id: string, dx_mm: number, dy_mm: number): PlanCommand {
  return { type: 'move_room', id, dx_mm: r(dx_mm), dy_mm: r(dy_mm) };
}

/**
 * Web `Canvas2D` wall drag: a wall moves square to itself, on the step. `along` is the distance
 * along the wall's normal (`{-dir.y, dir.x}`) in millimetres; null when the step rounds it to 0.
 */
export function moveWallCommand(
  analysis: PlanAnalysis,
  id: string,
  along: number,
  step: number,
): PlanCommand | null {
  const w = analysis.walls.get(id);
  if (!w) return null;
  const n = { x: -w.dir.y, y: w.dir.x };
  const off = snapToStep(along, step);
  if (off === 0) return null;
  return { type: 'move_wall', id, dx_mm: r(n.x * off), dy_mm: r(n.y * off) };
}

/** The distance a screen drag (already in millimetres) travels along a wall's normal. */
export function alongWallNormal(analysis: PlanAnalysis, id: string, dx: number, dy: number) {
  const w = analysis.walls.get(id);
  if (!w) return 0;
  return dx * -w.dir.y + dy * w.dir.x;
}

/** Web `Inspector` RoomSides: one side of a closed room out (positive) or in (negative). */
export function roomEdgeCommand(id: string, wall_id: string, delta_mm: number): PlanCommand {
  return { type: 'move_room_edge', id, wall_id, delta_mm: r(delta_mm) };
}

/** Web `Inspector` RoomSides "Grow or shrink all sides". */
export function offsetRoomCommand(id: string, delta_mm: number): PlanCommand {
  return { type: 'offset_room', id, delta_mm: r(delta_mm) };
}

/** The four nudge directions, north up the sheet (plan y grows down the sheet). */
export type Nudge = 'up' | 'down' | 'left' | 'right';
export function nudgeDelta(dir: Nudge, step: number): { dx: number; dy: number } {
  if (dir === 'up') return { dx: 0, dy: -step };
  if (dir === 'down') return { dx: 0, dy: step };
  if (dir === 'left') return { dx: -step, dy: 0 };
  return { dx: step, dy: 0 };
}

/** Web DS-033 finishes: one room, or every room on the floor (one undo step each). */
export function roomFinishCommands(
  plan: PlanScene,
  surface: 'floor' | 'wall',
  finishId: string,
  target: { roomId: string } | { levelId: string },
): PlanCommand[] {
  return 'roomId' in target
    ? setRoomFinishCommands(target.roomId, surface, finishId)
    : setAllRoomsFinishCommands(plan, surface, finishId, target.levelId);
}

/** The finishes the engine accepts for a surface (the web's Simple list). */
export const finishOptions = (surface: 'floor' | 'wall', list: readonly FinishInfo[]) =>
  simpleFinishes(surface, list);

// ---------------------------------------------------------------------------------------------
// What may be edited: locked things show no handle.

export interface RoomEditability {
  /** Move and stretch (walls and room outlines). */
  geometry: boolean;
  /** Floor and wall finishes. */
  finishes: boolean;
}

/**
 * Layer locks (`plan.layers`, D-DS-084, enforced by the engine's `assertUnlocked`) and the plan's
 * kept locks (`/plans/:id/locks`, W1.07, enforced by `checkLocks` and again by the server). A
 * room's geometry moves walls, so it needs both the rooms and the walls layer unlocked and no
 * kept lock on the room; an outer-walls lock keeps every exterior wall still. Finishes change the
 * room only, so a kept room lock does not stop them (finishes are not what a lock keeps).
 */
export function editability(plan: PlanScene, locks: readonly Lock[]) {
  const wallsLocked = isLayerLocked(plan, 'walls');
  const roomsLocked = isLayerLocked(plan, 'rooms');
  const keptRooms = new Set(
    locks.filter((l) => l.kind === 'room' || l.kind === 'room_size').map((l) => l.room_id),
  );
  const outerKept = locks.some((l) => l.kind === 'outer_walls');
  return {
    room: (id: string): RoomEditability => ({
      geometry: !wallsLocked && !roomsLocked && !keptRooms.has(id),
      finishes: !roomsLocked,
    }),
    wall: (id: string): boolean => {
      if (wallsLocked) return false;
      const w = plan.walls.find((x) => x.id === id);
      if (!w) return false;
      return !(outerKept && w.kind === 'exterior');
    },
  };
}

// ---------------------------------------------------------------------------------------------
// The editing session: the shared design history.

export type EditHistory = DesignHistory;

export const startEdit = (plan: PlanScene, locks: readonly Lock[]): EditHistory =>
  startDesignHistory(plan, locks);

export type EditResult = { ok: true; history: EditHistory } | { ok: false; message: string };

/**
 * One step (one undo entry) through `runDesign`: the engine refuses with its own sentence ("The
 * walls layer is locked.", "That is outside the sheet.") and a kept lock refuses with its breach
 * sentence. A step that changes nothing adds no entry.
 */
export function applyEdit(h: EditHistory, commands: readonly PlanCommand[]): EditResult {
  const res = runDesign(h, { commands, lock_changes: [] });
  if (!res.ok)
    return {
      ok: false,
      message: res.error ?? res.breaches[0]?.message ?? 'That change could not be made.',
    };
  if (res.history.present.plan === h.present.plan) return { ok: true, history: h };
  return { ok: true, history: res.history };
}

export const undoEdit = undoDesign;
export const redoEdit = redoDesign;
export const canUndo = (h: EditHistory) => h.past.length > 0;
export const canRedo = (h: EditHistory) => h.future.length > 0;

// ---------------------------------------------------------------------------------------------
// The one read: finish names and swatches.

/**
 * The web's `readCatalogueFinishes`: `GET /catalogue/finishes`, the catalogue rows by slug, with
 * the code list as the fallback for an empty answer or a failure (swatches are data, not theme
 * colours).
 */
export async function readFinishes(): Promise<readonly FinishInfo[]> {
  try {
    const res = await api.request('/catalogue/finishes', { schema: CatalogueFinishList });
    return res.data.length === 0 ? CODE_FINISHES : finishesFromCatalogue(res.data);
  } catch {
    return CODE_FINISHES;
  }
}
