import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { rasteriseLines } from '@tatva/ai';
import type { PlanCamera, PlanPictureSource, PlanScene } from '@tatva/contracts';
import { applyPlanCommands, createBlankPlan, pictureLineReference } from '@tatva/design';
import sharp from 'sharp';
import type { Sql } from 'postgres';
import { describe, expect, it } from 'vitest';
import { measurePictureDrift, tryPictureDrift } from './picture-drift';

/** AHS-P07.3: the worker's drift of a stored picture from the plan's drawing of the same camera. */

const CAMERA: PlanCamera = {
  name: 'Living',
  level_id: null,
  kind: 'orbit',
  target: { x_mm: 2_500, y_mm: 2_000, z_mm: 0 },
  yaw_deg: 30,
  pitch_deg: 35,
  distance_mm: 9_000,
  eye: null,
};
const FRAME = { width_px: 1536, height_px: 1024, fov_deg: 45 };
const PLAN_ID = '00000000-0000-4000-8000-0000000000aa';

function room(): PlanScene {
  return applyPlanCommands(createBlankPlan('Drift'), [
    {
      type: 'add_rect_room',
      x_mm: 0,
      y_mm: 0,
      w_mm: 5_000,
      h_mm: 4_000,
      name: 'Living',
      room_type: 'living',
    },
  ]);
}

/** A stand-in for `sql`: answers the version read with the given scene. */
const sqlWith = (scene: unknown): Sql =>
  ((..._args: unknown[]) => Promise.resolve(scene === null ? [] : [{ scene }])) as never;

async function setup() {
  const scene = room();
  const ref = await pictureLineReference(scene, CAMERA, FRAME);
  const source: PlanPictureSource = {
    plan_id: PLAN_ID,
    plan_version: 3,
    spec_hashes: [],
    camera_hash: 'c'.repeat(64),
    render_sha256: 'd'.repeat(64),
    line_ref_sha256: ref.sha256,
    ...FRAME,
  };
  const png = async (lines = ref.lines.lines) => {
    const g = rasteriseLines(lines, FRAME.width_px, FRAME.height_px);
    return new Uint8Array(
      await sharp(Buffer.from(g.data), { raw: { width: g.width, height: g.height, channels: 1 } })
        .png()
        .toBuffer(),
    );
  };
  return { scene, ref, source, png };
}

describe('AHS-P07.3: picture drift in the worker', () => {
  it('the line drawing itself as the picture is close, and is timed', async () => {
    const { scene, source, png } = await setup();
    const d = await measurePictureDrift(sqlWith(scene), {
      source,
      camera: CAMERA,
      picture: await png(),
      render_delivered: true,
    });
    expect(d.verdict).toBe('close');
    expect(d.method).toBe('line_align_v2');
    expect(d.gap!).toBeGreaterThan(0);
    expect(d.elapsed_ms).toBeGreaterThanOrEqual(0);
  });

  it('the drawing shifted by 18 work pixels on both axes is loose', async () => {
    const { scene, source, ref, png } = await setup();
    const k = FRAME.width_px / 256; // 18 px at the 256 px work width
    const moved = ref.lines.lines.map((l) => ({
      ...l,
      x1: l.x1 + 18 * k,
      x2: l.x2 + 18 * k,
      y1: l.y1 + 18 * k,
      y2: l.y2 + 18 * k,
    }));
    const d = await measurePictureDrift(sqlWith(scene), {
      source,
      camera: CAMERA,
      picture: await png(moved),
      render_delivered: true,
    });
    expect(d.verdict).toBe('loose');
  });

  it('a render not delivered, a changed drawing, a missing version or bad bytes are not scored', async () => {
    const { scene, source, png } = await setup();
    const pic = await png();
    const run = (over: Partial<Parameters<typeof measurePictureDrift>[1]>, sc: unknown = scene) =>
      measurePictureDrift(sqlWith(sc), {
        source,
        camera: CAMERA,
        picture: pic,
        render_delivered: true,
        ...over,
      });
    expect((await run({ render_delivered: false })).reason).toBe('render_not_delivered');
    expect((await run({ camera: { ...CAMERA, yaw_deg: 120 } })).reason).toBe(
      'reference_mismatch',
    );
    expect((await run({ camera: undefined })).reason).toBe('reference_mismatch');
    expect((await run({}, null)).reason).toBe('reference_mismatch');
    expect((await run({ picture: new Uint8Array([1, 2, 3]) })).reason).toBe('decode_failed');
    const blank = await sharp({
      create: { width: 1536, height: 1024, channels: 3, background: '#cccccc' },
    })
      .png()
      .toBuffer();
    const b = await run({ picture: new Uint8Array(blank) });
    expect(b.verdict).toBe('not_scored');
    expect(b.reason).toBe('no_edges');
  });

  it('a failure inside is logged and returns null, never failing the run', async () => {
    const { source, png } = await setup();
    const warns: string[] = [];
    const failing = (() => Promise.reject(new Error('db down'))) as never as Sql;
    const d = await tryPictureDrift(
      { sql: failing, log: { warn: (_o, m) => warns.push(m) } },
      { source, camera: CAMERA, picture: await png(), render_delivered: true },
      'run-1',
    );
    expect(d).toBeNull();
    expect(warns).toEqual(['picture drift not computed']);
  });

  it('writes nothing: the module issues no UPDATE, INSERT or DELETE and never touches a spec', () => {
    const src = readFileSync(join(__dirname, 'picture-drift.ts'), 'utf8');
    expect(src).not.toMatch(/\b(UPDATE|INSERT|DELETE)\b/);
    expect(src).not.toMatch(/applyPlanCommand|applyPartCommand|part_spec\s*=/);
  });
});
