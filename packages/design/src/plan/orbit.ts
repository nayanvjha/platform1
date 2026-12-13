import type { PlanScene } from '@tatva/contracts';
import { pointInPolygon, type Point } from '../geometry';
import type { Face } from '../view3d';
import { analysePlan } from './analyse';
import { PLAN_ISO_FACE_CAP, PLAN_ISO_FILLS } from './iso';
import { wallBoxes, type Box3 } from './outputs';

/**
 * Design parity P4.2 (audit row 065, tracker decision 3): the phone's 3D view with a free orbit.
 * DS-041 item 8 (D-DS-041a) built the phone's 3D view as quarter turns only (`planIsometricFaces`);
 * the founder's design-parity order (12 Dec 2026) asks for drag-to-orbit, so this adds a free yaw
 * and a clamped pitch beside it. `planIsometricFaces` and its face cap are unchanged.
 *
 * Pure and split in two so a drag stays cheap: `planOrbitModel` does the plan analysis and the
 * wall pieces once per plan and level; `planOrbitFaces` only projects and orders them for one
 * view. The projection is orthographic: yaw turns the plan about its centre, pitch tilts the
 * camera between a low side view and straight down. At yaw 45 and pitch 35 degrees it is the
 * isometric view the phone showed before (to scale).
 *
 * The reduced model (for a low-end phone) keeps only the solid wall pieces (no sills, lintels or
 * glass) and its faces carry no shading; the phone draws them as outlines.
 */

/** The view a fresh 3D view opens on: today's isometric angle, in whole degrees. */
export const PLAN_ORBIT_DEFAULT = { yaw_deg: 45, pitch_deg: 35 } as const;

/** Pitch limits in degrees: above the floor and short of straight down (a design choice). */
export const PLAN_ORBIT_PITCH = { min: 20, max: 80 } as const;

export interface PlanOrbitView {
  yaw_deg: number;
  pitch_deg: number;
}

export interface PlanOrbitBox {
  wall_id: string;
  kind: Box3['kind'];
  /** Plan corners, in order around the piece. */
  corners: Point[];
  z0: number;
  z1: number;
}

export interface PlanOrbitModel {
  floors: { room_id: string; polygon: Point[] }[];
  boxes: PlanOrbitBox[];
  /** The plan centre the view turns about (plan millimetres). */
  centre: Point;
  /** Farthest plan point from the centre, and the tallest piece. */
  radius: number;
  height: number;
  /** Faces the model can draw at most (floors plus five per piece), counted before culling. */
  count: number;
  over_cap: boolean;
  reduced: boolean;
}

export interface PlanOrbitFace extends Face {
  /** A room floor (the only faces a tap selects). */
  floor: boolean;
}

const FACES_PER_BOX = 5;
const deg = (d: number) => (d * Math.PI) / 180;

/** Pitch kept inside the limits. */
export const clampPitch = (p: number): number =>
  Math.min(PLAN_ORBIT_PITCH.max, Math.max(PLAN_ORBIT_PITCH.min, p));

/** Yaw kept in [0, 360). */
export const wrapYaw = (y: number): number => ((y % 360) + 360) % 360;

function corners(b: Box3): Point[] {
  const ux = Math.cos(b.angle);
  const uy = Math.sin(b.angle);
  const hl = b.length / 2;
  const ht = b.thickness / 2;
  return [
    { x: b.cx - ux * hl + uy * ht, y: b.cy - uy * hl - ux * ht },
    { x: b.cx + ux * hl + uy * ht, y: b.cy + uy * hl - ux * ht },
    { x: b.cx + ux * hl - uy * ht, y: b.cy + uy * hl + ux * ht },
    { x: b.cx - ux * hl - uy * ht, y: b.cy - uy * hl + ux * ht },
  ];
}

/** The geometry of one level, ready to project from any angle. */
export function planOrbitModel(
  plan: PlanScene,
  levelId?: string | null,
  opts: { reduced?: boolean; cap?: number } = {},
): PlanOrbitModel {
  const reduced = opts.reduced ?? false;
  const cap = opts.cap ?? PLAN_ISO_FACE_CAP;
  const an = analysePlan(plan, levelId);
  const all = wallBoxes(plan, an, levelId);
  const kept = reduced ? all.filter((b) => b.kind === 'wall') : all;
  const floors = an.rooms
    .filter((r): r is typeof r & { polygon: Point[] } => !!r.polygon && r.polygon.length >= 3)
    .map((r) => ({ room_id: r.room.id, polygon: r.polygon }));
  const count = floors.length + kept.length * FACES_PER_BOX;
  const empty: PlanOrbitModel = {
    floors: [],
    boxes: [],
    centre: { x: 0, y: 0 },
    radius: 0,
    height: 0,
    count,
    over_cap: count > cap,
    reduced,
  };
  if (count > cap || count === 0) return empty;
  const boxes = kept.map((b) => ({
    wall_id: b.wall_id,
    kind: b.kind,
    corners: corners(b),
    z0: b.cz - b.height / 2,
    z1: b.cz + b.height / 2,
  }));
  const pts = [...boxes.flatMap((b) => b.corners), ...floors.flatMap((f) => f.polygon)];
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  const centre = {
    x: (Math.min(...xs) + Math.max(...xs)) / 2,
    y: (Math.min(...ys) + Math.max(...ys)) / 2,
  };
  const radius = Math.max(1, ...pts.map((p) => Math.hypot(p.x - centre.x, p.y - centre.y)));
  const height = Math.max(0, ...boxes.map((b) => b.z1));
  return { floors, boxes, centre, radius, height, count, over_cap: false, reduced };
}

/** The view's rotation: plan point to (across the screen, toward the viewer). */
function frame(model: PlanOrbitModel, view: PlanOrbitView) {
  const c = Math.cos(deg(view.yaw_deg));
  const s = Math.sin(deg(view.yaw_deg));
  const p = deg(clampPitch(view.pitch_deg));
  const sp = Math.sin(p);
  const cp = Math.cos(p);
  const rot = (q: Point) => {
    const dx = q.x - model.centre.x;
    const dy = q.y - model.centre.y;
    return { rx: dx * c - dy * s, ry: dx * s + dy * c };
  };
  const project = (q: Point, z: number): Point => {
    const { rx, ry } = rot(q);
    return { x: rx, y: ry * sp - z * cp };
  };
  return { c, s, sp, cp, rot, project };
}

/** One plan point at height `z`, projected for `view` (units: millimetres on the screen plane). */
export function orbitProject(model: PlanOrbitModel, view: PlanOrbitView, p: Point, z = 0): Point {
  return frame(model, view).project(p, z);
}

/**
 * The fixed frame that holds the model at every yaw and every allowed pitch, so nothing rescales
 * while a person orbits: across is the plan's radius both ways; up and down are the highest and
 * lowest any point can reach over the pitch range.
 */
export function planOrbitFit(model: PlanOrbitModel): {
  minX: number;
  minY: number;
  w: number;
  h: number;
} {
  const R = model.radius;
  const H = model.height;
  const lo = deg(PLAN_ORBIT_PITCH.min);
  const hi = deg(PLAN_ORBIT_PITCH.max);
  // The top of the view, R sin p + H cos p, is largest at tan p = R / H when that is in range.
  const peak = H > 0 ? Math.atan(R / H) : hi;
  const tops = [lo, hi, Math.min(hi, Math.max(lo, peak))].map(
    (p) => R * Math.sin(p) + H * Math.cos(p),
  );
  const top = Math.max(...tops);
  const bottom = R * Math.sin(hi);
  return { minX: -R, minY: -top, w: 2 * R || 1, h: top + bottom || 1 };
}

/**
 * The faces of the model for one view, back to front: floors first (they sit under every wall),
 * then each wall piece from the far side to the near, each piece's sides that face the viewer and
 * its top. A side facing away is never drawn (a closed box hides it), which also halves the work.
 */
export function planOrbitFaces(model: PlanOrbitModel, view: PlanOrbitView): PlanOrbitFace[] {
  if (model.over_cap || (!model.floors.length && !model.boxes.length)) return [];
  const f = frame(model, view);
  const depth = (p: Point) => f.rot(p).ry;
  const faces: PlanOrbitFace[] = [];
  const floors = model.floors
    .map((r) => ({ r, key: Math.max(...r.polygon.map(depth)) }))
    .sort((a, b) => a.key - b.key);
  for (const { r } of floors)
    faces.push({
      object_id: r.room_id,
      points: r.polygon.map((p) => f.project(p, 0)),
      fill: PLAN_ISO_FILLS.floor,
      shade: 0,
      floor: true,
    });
  const order = model.boxes
    .map((b) => ({ b, key: Math.max(...b.corners.map(depth)) }))
    .sort((a, b) => a.key - b.key);
  for (const { b } of order) {
    const fill = b.kind === 'glass' ? PLAN_ISO_FILLS.glass : PLAN_ISO_FILLS.wall;
    const mid = {
      x: b.corners.reduce((s, p) => s + p.x, 0) / b.corners.length,
      y: b.corners.reduce((s, p) => s + p.y, 0) / b.corners.length,
    };
    const sides = b.corners
      .map((a, i) => {
        const c = b.corners[(i + 1) % b.corners.length]!;
        // The side's outward normal (away from the piece's middle), turned into the view.
        let nx = -(c.y - a.y);
        let ny = c.x - a.x;
        const sx = (a.x + c.x) / 2 - mid.x;
        const sy = (a.y + c.y) / 2 - mid.y;
        if (nx * sx + ny * sy < 0) {
          nx = -nx;
          ny = -ny;
        }
        const len = Math.hypot(nx, ny) || 1;
        const across = (nx * f.c - ny * f.s) / len;
        const toward = (nx * f.s + ny * f.c) / len;
        return { a, c, across, toward, key: depth({ x: (a.x + c.x) / 2, y: (a.y + c.y) / 2 }) };
      })
      .filter((s) => s.toward > 1e-9)
      .sort((s, t) => s.key - t.key);
    for (const s of sides)
      faces.push({
        object_id: b.wall_id,
        points: [
          f.project(s.a, b.z0),
          f.project(s.c, b.z0),
          f.project(s.c, b.z1),
          f.project(s.a, b.z1),
        ],
        fill,
        // Sides turned across the view read darker than sides square to it (no light model).
        shade: model.reduced ? 0 : 0.14 + 0.18 * Math.abs(s.across),
        floor: false,
      });
    faces.push({
      object_id: b.wall_id,
      points: b.corners.map((p) => f.project(p, b.z1)),
      fill,
      shade: 0,
      floor: false,
    });
  }
  return faces;
}

/** The floor point (plan millimetres) under a point of the projected view. */
export function orbitGroundPoint(model: PlanOrbitModel, view: PlanOrbitView, s: Point): Point {
  const f = frame(model, view);
  const rx = s.x;
  const ry = s.y / f.sp;
  return { x: model.centre.x + rx * f.c + ry * f.s, y: model.centre.y - rx * f.s + ry * f.c };
}

/**
 * The room whose floor is under a point of the projected view, or null. A tap selects by the
 * floor plane, so a room is reachable even where a near wall is drawn over its floor.
 */
export function orbitRoomAt(model: PlanOrbitModel, view: PlanOrbitView, s: Point): string | null {
  const g = orbitGroundPoint(model, view, s);
  for (const r of model.floors) if (pointInPolygon(g, r.polygon)) return r.room_id;
  return null;
}
