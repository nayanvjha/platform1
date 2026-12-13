import { PlanCabinetRun, type PlanCamera, type PlanFurniture, PlanScene } from '@tatva/contracts';
import { BENCH_IE_ROOMS, buildBenchPlan } from './index';
import { applyPlanCommands } from '../commands';
import { runAxis } from '../../modules/geometry';
import { analysePlan } from '../analyse';
import { wallAt } from '../fixtures/wet-plans';
import { roomAt } from '../furniture/clearance';
import type { PictureFrame } from '../picture-source';

/**
 * AHS-P07.2: three bench-ie-v0 rooms with pieces, runs, finishes and a fixed camera each, for the
 * picture prompt goldens. Built from the bench rooms with plain pieces, runs and a table part spec.
 */

export const PICTURE_FRAME: PictureFrame = { width_px: 1536, height_px: 1024, fov_deg: 70 };

const bench = (id: string) => buildBenchPlan(BENCH_IE_ROOMS.find((s) => s.id === id)!);

const walk = (levelId: string, x: number, y: number, yaw: number): PlanCamera => ({
  name: 'Picture view',
  level_id: levelId,
  kind: 'walk',
  target: { x_mm: x, y_mm: y, z_mm: 1_500 },
  yaw_deg: yaw,
  pitch_deg: -5,
  distance_mm: null,
  eye: { x_mm: x, y_mm: y, z_mm: 1_500 },
});

const piece = (
  id: string,
  levelId: string,
  category: string,
  x: number,
  y: number,
  w: number,
  d: number,
  h: number,
  label = 'Test piece',
): PlanFurniture => ({
  id,
  level_id: levelId,
  item: { kind: 'generic', ref: category, variant_ref: null, label },
  category,
  x_mm: x,
  y_mm: y,
  rotation_deg: 0,
  size: { width_mm: w, depth_mm: d, height_mm: h, source: 'generic_standard', note: null },
  elevation_mm: 0,
  front_access: 'none',
  floor_layer: false,
  layer_id: null,
  locked: false,
});

const withFinishes = (
  p: PlanScene,
  f: { floor: string | null; wall: string | null; ceiling: string | null },
) => PlanScene.parse({ ...p, rooms: p.rooms.map((r) => ({ ...r, finishes: f })) });

/** The run on a wall, on whichever side faces into the room. */
function runOn(
  p: PlanScene,
  x: number,
  y: number,
  run: Omit<PlanCabinetRun, 'level_id' | 'wall_id' | 'side' | 'start_mm'>,
): PlanCabinetRun {
  const w = wallAt(p, x, y);
  const an = analysePlan(p);
  const make = (side: 'left' | 'right') =>
    PlanCabinetRun.parse({
      ...run,
      level_id: p.levels[0]!.id,
      wall_id: w.id,
      side,
      start_mm: 300,
    });
  const right = make('right');
  const ax = runAxis(right, an)!;
  const probe = { x: ax.o.x + ax.inward.x * 300, y: ax.o.y + ax.inward.y * 300 };
  return roomAt(an, probe) ? right : make('left');
}

/** ie-04 master bedroom: a sliding wardrobe on the north wall, a bed, a chair behind the camera. */
export function bedroomCase(): { plan: PlanScene; camera: PlanCamera } {
  let p = bench('ie-04-master-bedroom');
  const l = p.levels[0]!.id;
  p = withFinishes(p, { floor: 'oak-natural', wall: 'paint-ivory', ceiling: 'gypsum-white' });
  const wardrobe = runOn(p, 2_100, 0, {
    id: 'wr_1',
    tier: 'base',
    length_mm: 1_800,
    modules: [1, 2, 3].map((i) => ({ id: `s${i}`, kind: 'wardrobe', width_mm: 600 })),
    carcass: 'bwp_ply',
    board_mm: 18,
    shutter_finish: 'white-laminate',
    hardware: 'soft_close',
    family: 'wardrobe',
    shutter: 'sliding',
  });
  p = PlanScene.parse({
    ...p,
    furniture: [
      piece('bed_1', l, 'bed', 3_000, 1_800, 1_830, 2_000, 900, 'My bed 2'),
      piece('chair_behind', l, 'chair', 2_100, 3_700, 500, 500, 850),
    ],
    cabinet_runs: [wardrobe],
  });
  return { plan: p, camera: walk(l, 1_500, 3_300, 180) };
}

/** ie-05 modular kitchen: a base run of four units on the north wall. */
export function kitchenCase(): { plan: PlanScene; camera: PlanCamera } {
  let p = bench('ie-05-modular-kitchen');
  const l = p.levels[0]!.id;
  p = withFinishes(p, { floor: 'kota-stone', wall: 'gypsum-white', ceiling: 'gypsum-white' });
  const run = runOn(p, 1_200, 0, {
    id: 'k_base',
    tier: 'base',
    length_mm: 1_800,
    modules: [
      { id: 'm1', kind: 'sink_base', width_mm: 600 },
      { id: 'm2', kind: 'drawer_base', width_mm: 450 },
      { id: 'm3', kind: 'hob_base', width_mm: 600 },
      { id: 'm4', kind: 'filler', width_mm: 150 },
    ],
    carcass: 'bwp_ply',
    board_mm: 18,
    shutter_finish: 'ash-veneer',
    hardware: 'standard',
  });
  p = PlanScene.parse({ ...p, cabinet_runs: [run] });
  return { plan: p, camera: walk(l, 1_200, 2_700, 180) };
}

/** ie-02 large living: a modelled dining table (in `tableFinish`) and a sofa; looking north. */
export function livingCase(tableFinish = 'teak-honey'): { plan: PlanScene; camera: PlanCamera } {
  let p = bench('ie-02-large-living');
  const l = p.levels[0]!.id;
  p = withFinishes(p, { floor: 'marble-white', wall: 'paint-olive', ceiling: null });
  p = PlanScene.parse({
    ...p,
    furniture: [
      piece('table_1', l, 'dining_table', 3_600, 1_800, 1_200, 600, 750),
      piece('sofa_1', l, 'sofa', 1_200, 1_200, 2_100, 900, 850),
    ],
  });
  p = applyPlanCommands(p, [
    {
      type: 'set_part_spec',
      furniture_id: 'table_1',
      family: 'table',
      params: { overall_width: 1200, overall_depth: 600, table_height: 750 },
    },
  ]);
  const parts = p.furniture.find((f) => f.id === 'table_1')!.part_spec!.parts;
  p = applyPlanCommands(
    p,
    parts.map((part) => ({
      type: 'set_part_finish' as const,
      furniture_id: 'table_1',
      part_id: part.id,
      finish_id: tableFinish,
    })),
  );
  return { plan: p, camera: walk(l, 2_700, 4_400, 180) };
}

/** The three picture prompt cases by room, for the goldens and the worker's hook check. */
export const PICTURE_BENCH_CASES = {
  bedroom: bedroomCase,
  kitchen: kitchenCase,
  living: () => livingCase(),
} as const;
export const PICTURE_BENCH_FRAME = PICTURE_FRAME;
