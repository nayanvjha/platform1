import { describe, expect, it } from 'vitest';
import { project } from '../view3d';
import { applyPlanCommands } from './commands';
import { gridPlan } from './fixtures/large-plans';
import { PLAN_ISO_FACE_CAP, planIsometricFaces } from './iso';
import { createBlankPlan } from './model';
import {
  clampPitch,
  orbitGroundPoint,
  orbitProject,
  orbitRoomAt,
  PLAN_ORBIT_DEFAULT,
  PLAN_ORBIT_PITCH,
  planOrbitFaces,
  planOrbitFit,
  planOrbitModel,
  wrapYaw,
} from './orbit';

/** Design parity P4.2 (065): the phone's free-orbit 3D view. */

const twoRooms = () =>
  applyPlanCommands(createBlankPlan('Two rooms'), [
    {
      type: 'add_rect_room',
      x_mm: 0,
      y_mm: 0,
      w_mm: 4_000,
      h_mm: 3_000,
      name: 'Kitchen',
      room_type: 'kitchen',
      source: 'user',
    },
    {
      type: 'add_rect_room',
      x_mm: 6_000,
      y_mm: 0,
      w_mm: 3_000,
      h_mm: 3_000,
      name: 'Bedroom',
      room_type: 'bedroom',
      source: 'user',
    },
  ]);

describe('planOrbitModel and planOrbitFaces (065)', () => {
  it('the default view is the old isometric view, to scale', () => {
    const plan = twoRooms();
    const m = planOrbitModel(plan);
    const p = { x: 4_000, y: 3_000 };
    const a = orbitProject(
      m,
      { yaw_deg: 45, pitch_deg: Math.asin(1 / Math.sqrt(3)) * (180 / Math.PI) },
      p,
      1_000,
    );
    const o = orbitProject(
      m,
      { yaw_deg: 45, pitch_deg: Math.asin(1 / Math.sqrt(3)) * (180 / Math.PI) },
      m.centre,
      0,
    );
    // The old projection measured from the same centre, scaled by sqrt(3/2).
    const old = (q: { x: number; y: number }, z: number) => project({ ...q, z }, 0, 0, 0);
    const b = old(p, 1_000);
    const bo = old(m.centre, 0);
    const k = Math.sqrt(3 / 2);
    expect((b.x - bo.x) / k).toBeCloseTo(a.x - o.x, 6);
    expect((b.y - bo.y) / k).toBeCloseTo(a.y - o.y, 6);
    expect(PLAN_ORBIT_DEFAULT).toEqual({ yaw_deg: 45, pitch_deg: 35 });
  });

  it('draws floors first, then only the sides that face the viewer, and every top', () => {
    const m = planOrbitModel(twoRooms());
    const faces = planOrbitFaces(m, PLAN_ORBIT_DEFAULT);
    const floors = faces.filter((f) => f.floor);
    expect(floors.map((f) => f.object_id).sort()).toEqual(m.floors.map((f) => f.room_id).sort());
    expect(faces.slice(0, floors.length).every((f) => f.floor)).toBe(true);
    // A rectangular piece shows two of its four sides at a corner angle, plus its top.
    expect(faces.length - floors.length).toBe(m.boxes.length * 3);
    // Isometric parity: no more faces than the quarter-turn view draws.
    expect(faces.length).toBeLessThanOrEqual(planIsometricFaces(twoRooms()).faces.length);
  });

  it('turning changes the drawing; a full turn gives the same drawing back', () => {
    const m = planOrbitModel(twoRooms());
    const a = planOrbitFaces(m, { yaw_deg: 10, pitch_deg: 40 });
    const b = planOrbitFaces(m, { yaw_deg: 100, pitch_deg: 40 });
    const c = planOrbitFaces(m, { yaw_deg: 370, pitch_deg: 40 });
    expect(b).not.toEqual(a);
    expect(c.length).toBe(a.length);
    c.forEach((f, i) =>
      f.points.forEach((p, j) => {
        expect(p.x).toBeCloseTo(a[i]!.points[j]!.x, 6);
        expect(p.y).toBeCloseTo(a[i]!.points[j]!.y, 6);
      }),
    );
  });

  it('pitch and yaw stay in range', () => {
    expect(clampPitch(5)).toBe(PLAN_ORBIT_PITCH.min);
    expect(clampPitch(120)).toBe(PLAN_ORBIT_PITCH.max);
    expect(clampPitch(50)).toBe(50);
    expect(wrapYaw(-30)).toBe(330);
    expect(wrapYaw(725)).toBe(5);
  });

  it('the fit holds every face at every yaw and every allowed pitch', () => {
    const m = planOrbitModel(twoRooms());
    const fit = planOrbitFit(m);
    for (const yaw of [0, 33, 90, 145, 270])
      for (const pitch of [PLAN_ORBIT_PITCH.min, 45, PLAN_ORBIT_PITCH.max])
        for (const f of planOrbitFaces(m, { yaw_deg: yaw, pitch_deg: pitch }))
          for (const p of f.points) {
            expect(p.x).toBeGreaterThanOrEqual(fit.minX - 1e-6);
            expect(p.x).toBeLessThanOrEqual(fit.minX + fit.w + 1e-6);
            expect(p.y).toBeGreaterThanOrEqual(fit.minY - 1e-6);
            expect(p.y).toBeLessThanOrEqual(fit.minY + fit.h + 1e-6);
          }
  });

  it('a tap finds the room under it from any angle (the floor plane, through walls)', () => {
    const plan = twoRooms();
    const m = planOrbitModel(plan);
    const kitchen = plan.rooms.find((r) => r.name === 'Kitchen')!.id;
    const bedroom = plan.rooms.find((r) => r.name === 'Bedroom')!.id;
    for (const view of [PLAN_ORBIT_DEFAULT, { yaw_deg: 200, pitch_deg: 70 }]) {
      const at = orbitProject(m, view, { x: 2_000, y: 1_500 });
      expect(orbitRoomAt(m, view, at)).toBe(kitchen);
      const g = orbitGroundPoint(m, view, at);
      expect(g.x).toBeCloseTo(2_000, 6);
      expect(g.y).toBeCloseTo(1_500, 6);
      expect(orbitRoomAt(m, view, orbitProject(m, view, { x: 7_500, y: 1_500 }))).toBe(bedroom);
      expect(orbitRoomAt(m, view, orbitProject(m, view, { x: 5_000, y: 1_500 }))).toBeNull();
    }
  });

  it('the reduced model keeps solid walls only and carries no shading', () => {
    const base = twoRooms();
    const plan = applyPlanCommands(base, [
      {
        type: 'add_opening',
        opening: {
          wall_id: base.walls[0]!.id,
          kind: 'window',
          offset_mm: 1_000,
          width_mm: 1_200,
          height_mm: 1_200,
          sill_mm: 900,
          swing: 'left',
          side: 1,
        },
      },
    ]);
    const full = planOrbitModel(plan);
    expect(full.boxes.some((b) => b.kind !== 'wall')).toBe(true);
    const reduced = planOrbitModel(plan, null, { reduced: true });
    expect(reduced.reduced).toBe(true);
    expect(reduced.boxes.every((b) => b.kind === 'wall')).toBe(true);
    expect(reduced.boxes.length).toBeLessThan(full.boxes.length);
    expect(reduced.count).toBeLessThan(full.count);
    expect(planOrbitFaces(reduced, PLAN_ORBIT_DEFAULT).every((f) => f.shade === 0)).toBe(true);
    expect(planOrbitFaces(full, PLAN_ORBIT_DEFAULT).some((f) => f.shade > 0)).toBe(true);
  });

  it('a plan over the face cap draws nothing and says so; an empty plan draws nothing', () => {
    const big = planOrbitModel(gridPlan(400));
    expect(big.count).toBeGreaterThan(PLAN_ISO_FACE_CAP);
    expect(big.over_cap).toBe(true);
    expect(planOrbitFaces(big, PLAN_ORBIT_DEFAULT)).toEqual([]);
    const blank = planOrbitModel(createBlankPlan('Blank'));
    expect(blank.over_cap).toBe(false);
    expect(planOrbitFaces(blank, PLAN_ORBIT_DEFAULT)).toEqual([]);
  });
});
