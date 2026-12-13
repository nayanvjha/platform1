import type { PlanCamera, PlanPictureSource, PlanScene } from '@tatva/contracts';
import { describe, expect, it } from 'vitest';
import { applyPlanCommands } from './commands';
import { planWithTable } from './parts/__fixtures__/plan-with-table';
import { applyPartCommand, buildPartSpec } from './parts/commands';
import { pictureLineReference, pictureSpecHashes } from './picture-source';
import { pictureNow, pictureStaleness } from './picture-staleness';

const CAMERA: PlanCamera = {
  name: 'Dining',
  level_id: null,
  kind: 'orbit',
  target: { x_mm: 2_500, y_mm: 2_000, z_mm: 0 },
  yaw_deg: 30,
  pitch_deg: 35,
  distance_mm: 9_000,
  eye: null,
};
const FRAME = { width_px: 1536, height_px: 1024, fov_deg: 45 };

/** The dining room with a modelled table, plus an upper floor holding a modelled stool. */
function base(): PlanScene {
  const scene = planWithTable();
  const spec = buildPartSpec('table', {
    overall_width: 1200,
    overall_depth: 600,
    table_height: 750,
  }).spec;
  const ground = scene.levels[0]!;
  const upper = { ...ground, id: 'level_upper', name: 'Upper' };
  const table = { ...scene.furniture[0]!, part_spec: spec };
  const upstairs = { ...table, id: 'table_up', level_id: upper.id };
  return { ...scene, levels: [ground, upper], furniture: [table, upstairs] };
}

async function sourceOf(plan: PlanScene, version: number): Promise<PlanPictureSource> {
  const level = plan.levels[0]!.id;
  return {
    plan_id: '00000000-0000-4000-8000-000000000001',
    plan_version: version,
    spec_hashes: await pictureSpecHashes(plan, level),
    camera_hash: 'a'.repeat(64),
    render_sha256: 'b'.repeat(64),
    line_ref_sha256: (await pictureLineReference(plan, CAMERA, FRAME)).sha256,
    ...FRAME,
  };
}
const now = (plan: PlanScene, version: number) => pictureNow(plan, version, CAMERA, FRAME);
const resize = (plan: PlanScene, id: string, width: number) =>
  applyPartCommand(plan, {
    type: 'edit_part_params',
    furniture_id: id,
    params: { overall_width: width, overall_depth: 600, table_height: 750 },
  });

describe('AHS-P07.3: picture staleness', () => {
  it('the same version is current', async () => {
    const plan = base();
    const src = await sourceOf(plan, 4);
    expect(src.spec_hashes).toHaveLength(1);
    expect(pictureStaleness(src, await now(plan, 4))).toBe('current');
  });

  it('a version bump that moves a wall in view is stale_version', async () => {
    const plan = base();
    const src = await sourceOf(plan, 4);
    const wall = plan.walls[0]!;
    const moved = applyPlanCommands(plan, [
      { type: 'move_wall', id: wall.id, dx_mm: 400, dy_mm: 400 },
    ]);
    const n = await now(moved, 5);
    expect(n.spec_hashes).toEqual(src.spec_hashes);
    expect(pictureStaleness(src, n)).toBe('stale_version');
  });

  it('edit_part_params on a piece in view is stale_piece', async () => {
    const plan = base();
    const src = await sourceOf(plan, 4);
    const edited = resize(plan, 'table_1', 1400);
    expect(pictureStaleness(src, await now(edited, 5))).toBe('stale_piece');
  });

  it('a change to a piece out of view (another floor) leaves current', async () => {
    const plan = base();
    const src = await sourceOf(plan, 4);
    const edited = resize(plan, 'table_up', 1400);
    expect(edited.furniture[1]!.part_spec).not.toEqual(plan.furniture[1]!.part_spec);
    expect(pictureStaleness(src, await now(edited, 5))).toBe('current');
  });

  it('a newer version with no line drawing to compare is stale_version (the safe side)', async () => {
    const plan = base();
    const src = await sourceOf(plan, 4);
    const n = await pictureNow(plan, 5, null, FRAME);
    expect(n.line_ref_sha256).toBeNull();
    expect(pictureStaleness(src, n)).toBe('stale_version');
    expect(pictureStaleness(src, { ...n, plan_version: 4 })).toBe('current');
  });

  it('is pure and fast: under 1 ms per picture once the hashes are made', async () => {
    const plan = base();
    const src = await sourceOf(plan, 4);
    const n = await now(resize(plan, 'table_1', 1400), 5);
    const t = performance.now();
    for (let i = 0; i < 1_000; i++) pictureStaleness(src, n);
    expect((performance.now() - t) / 1_000).toBeLessThan(1);
    expect(pictureStaleness(src, n)).toBe(pictureStaleness(src, n));
  });
});
