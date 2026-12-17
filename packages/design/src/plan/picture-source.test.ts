import type { PlanCamera } from '@tatva/contracts';
import { describe, expect, it, vi } from 'vitest';
import { planWithTable } from './parts/__fixtures__/plan-with-table';
import { buildPartSpec } from './parts/commands';
import { specHash } from './parts/spec-hash';
import {
  cameraHash,
  PictureLineCache,
  pictureLineReference,
  pictureSpecHashes,
} from './picture-source';

const orbit = (yaw_deg = 30): PlanCamera => ({
  name: 'Dining',
  level_id: null,
  kind: 'orbit',
  target: { x_mm: 2_000, y_mm: 1_500, z_mm: 0 },
  yaw_deg,
  pitch_deg: 35,
  distance_mm: 9_000,
  eye: null,
});

const modelled = () => {
  const scene = planWithTable();
  const spec = buildPartSpec('table', {
    overall_width: 1200,
    overall_depth: 600,
    table_height: 750,
  }).spec;
  scene.furniture[0] = { ...scene.furniture[0]!, part_spec: spec };
  return { scene, spec };
};
const FRAME = { width_px: 1536, height_px: 1024, fov_deg: 45 };

describe('AHS-P07.1: the source hashes of a picture from a 3D view', () => {
  it('the same camera gives the same camera_hash, whatever the key order', async () => {
    const a = orbit();
    const reordered = JSON.parse(
      JSON.stringify({
        eye: a.eye,
        distance_mm: a.distance_mm,
        pitch_deg: a.pitch_deg,
        yaw_deg: a.yaw_deg,
        target: { z_mm: 0, y_mm: 1_500, x_mm: 2_000 },
        kind: a.kind,
        level_id: a.level_id,
        name: a.name,
      }),
    ) as PlanCamera;
    const h = await cameraHash(a);
    expect(h).toMatch(/^[0-9a-f]{64}$/);
    expect(await cameraHash(reordered)).toBe(h);
  });

  it('a moved or turned camera changes camera_hash', async () => {
    const h = await cameraHash(orbit());
    expect(await cameraHash(orbit(31))).not.toBe(h);
    expect(
      await cameraHash({ ...orbit(), target: { x_mm: 2_010, y_mm: 1_500, z_mm: 0 } }),
    ).not.toBe(h);
  });

  it('spec hashes list each modelled piece once, sorted and stable', async () => {
    const { scene, spec } = modelled();
    const level = scene.levels[0]!.id;
    const once = await pictureSpecHashes(scene, level);
    expect(once).toEqual([await specHash(spec)]);
    // A second modelled piece on the same level joins the list in sorted order.
    const other = buildPartSpec('table', {
      overall_width: 900,
      overall_depth: 600,
      table_height: 750,
    }).spec;
    scene.furniture.push({ ...scene.furniture[0]!, id: 'table_2', part_spec: other });
    const two = await pictureSpecHashes(scene, level);
    expect(two).toHaveLength(2);
    expect([...two].sort()).toEqual(two);
    expect(await pictureSpecHashes(scene, level)).toEqual(two);
    // Plain pieces and other levels add nothing.
    expect(await pictureSpecHashes(planWithTable(), level)).toEqual([]);
    expect(await pictureSpecHashes(scene, 'no_such_level')).toEqual([]);
  });

  it('the line reference is deterministic and follows the frame', async () => {
    const { scene } = modelled();
    const a = await pictureLineReference(scene, orbit(), FRAME);
    const b = await pictureLineReference(scene, orbit(), FRAME);
    expect(a.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(b.sha256).toBe(a.sha256);
    expect(a.lines.width_px).toBe(1536);
    expect(a.lines.height_px).toBe(1024);
    expect(a.lines.fov_deg).toBe(45);
    expect(a.lines.lines.length).toBeGreaterThan(0);
    const narrower = await pictureLineReference(scene, orbit(), { ...FRAME, fov_deg: 40 });
    expect(narrower.sha256).not.toBe(a.sha256);
  });

  it('the same camera and version reuse the cached line reference by key', async () => {
    const { scene } = modelled();
    const cache = new PictureLineCache(2);
    const make = vi.fn(() => pictureLineReference(scene, orbit(), FRAME));
    const key = PictureLineCache.key('plan-1', 3, await cameraHash(orbit()), FRAME);
    const first = await cache.get(key, make);
    const second = await cache.get(key, make);
    expect(make).toHaveBeenCalledTimes(1);
    expect(second).toBe(first);
    // A new version is a new key; the cache keeps at most `max` entries.
    await cache.get(PictureLineCache.key('plan-1', 4, 'x', FRAME), make);
    await cache.get(PictureLineCache.key('plan-1', 5, 'x', FRAME), make);
    expect(make).toHaveBeenCalledTimes(3);
    expect(cache.size).toBe(2);
  });
});
