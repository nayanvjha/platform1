import { notScored, renderDrift, rgbToGrey, type RenderDrift } from '@tatva/ai';
import {
  PlanCamera,
  PlanSceneAny,
  type PictureDrift,
  type PlanPictureSource,
} from '@tatva/contracts';
import { pictureLineReference, upgradePlan } from '@tatva/design';
import type { Sql } from 'postgres';
import { rgbOf } from '../media/composite';

/**
 * AHS-P07.3: the drift of a stored picture made from a 3D view (doc 20 I-04), written to
 * `ai_run_outputs.checks.drift` beside `checks.source`. The worker makes the plan's line drawing of
 * the same camera again from the stored version, checks it against `source.line_ref_sha256` (the
 * drawing the API recorded), decodes the picture privately at the 256 px work width and scores it
 * with `renderDrift`. Nothing leaves the worker; no model is called. A report only: this module
 * reads `home_plan_versions` and never writes a plan, a version or a spec (its caller writes only
 * `ai_run_outputs.checks`). Runs only on picture runs, which exist only while
 * `plan_picture_from_view` is on.
 */

/** The work width `line_align_v1`'s 3 px tolerance was set for (`METRIC_WORK_WIDTH`). */
export const DRIFT_WORK_WIDTH = 256;

export interface DriftInput {
  source: PlanPictureSource;
  /** `ai_runs.params.camera` (checked here). */
  camera: unknown;
  picture: Uint8Array;
  render_delivered: boolean;
}

export async function measurePictureDrift(
  sql: Sql,
  input: DriftInput,
  clock: () => number = () => Date.now(),
): Promise<PictureDrift> {
  const started = clock();
  const done = (d: RenderDrift): PictureDrift => ({
    ...d,
    elapsed_ms: Math.max(0, Math.round(clock() - started)),
  });
  if (!input.render_delivered) return done(notScored('render_not_delivered'));
  const camera = PlanCamera.safeParse(input.camera);
  if (!camera.success) return done(notScored('reference_mismatch'));
  const { source } = input;
  const [row] = await sql<{ scene: unknown }[]>`
    SELECT scene FROM home_plan_versions
     WHERE plan_id = ${source.plan_id} AND version = ${source.plan_version}`;
  const scene = PlanSceneAny.safeParse(row?.scene);
  if (!scene.success) return done(notScored('reference_mismatch'));
  const ref = await pictureLineReference(upgradePlan(scene.data), camera.data, {
    width_px: source.width_px,
    height_px: source.height_px,
    fov_deg: source.fov_deg,
  });
  if (ref.sha256 !== source.line_ref_sha256) return done(notScored('reference_mismatch'));
  let grey;
  try {
    const bytes = Buffer.from(input.picture);
    const full = await rgbOf(bytes);
    const size = {
      width: DRIFT_WORK_WIDTH,
      height: Math.max(1, Math.round((DRIFT_WORK_WIDTH * full.height) / full.width)),
    };
    const small = await rgbOf(bytes, size);
    grey = rgbToGrey({
      width: small.width,
      height: small.height,
      data: new Uint8Array(small.data.buffer, small.data.byteOffset, small.data.length),
    });
  } catch {
    return done(notScored('decode_failed'));
  }
  return done(
    renderDrift(ref.lines.lines, grey, {
      reference_width_px: ref.lines.width_px,
      reference_height_px: ref.lines.height_px,
    }),
  );
}

/** The block, or null when it could not be computed (logged); a picture run never fails for it. */
export async function tryPictureDrift(
  deps: { sql: Sql; log: { warn: (o: object, m: string) => void } },
  input: DriftInput,
  runId: string,
): Promise<PictureDrift | null> {
  try {
    return await measurePictureDrift(deps.sql, input);
  } catch (e) {
    deps.log.warn(
      { run_id: runId, err: { type: (e as Error).name } },
      'picture drift not computed',
    );
    return null;
  }
}
