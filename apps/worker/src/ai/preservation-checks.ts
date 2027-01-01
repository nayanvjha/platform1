import { preservationChecks, preservationWorkSize, type RegionMask } from '@tatva/ai';
import {
  AiChecksSetting,
  FeatureSwitchSetting,
  type PreservationChecks,
  type PreservationSetting,
} from '@tatva/contracts';
import type { Sql } from 'postgres';
import { rgbOf } from '../media/composite';
import { maskBits } from '../media/mask-raster';
import { readSetting } from './settings';

/**
 * AHS-P06.7: the structure preservation checks (I-01, I-02, I-03; doc 20 section 5) of a photo
 * result, written to `ai_run_outputs.checks.preservation`. They run only while BOTH
 * `ai.checks.preservation.mode` is not `off` and `features.ahs_photo_tools` is on; otherwise nothing
 * is computed or written (rollback: set the mode to `off` or the switch off). Nothing here refuses,
 * hides or retries a result, `block` included: AI-02's gate (output-gate.ts) does, for a new design
 * only, never for an edit. The checks run here on private rasters; no picture leaves
 * the worker for them. A failure inside them is logged and the result is stored as before.
 */

/** The thresholds to report with, or null when the checks are off. Never throws. */
export async function preservationSetting(sql: Sql): Promise<PreservationSetting | null> {
  try {
    const checks = await readSetting(sql, 'ai.checks', AiChecksSetting);
    const p = checks?.preservation;
    if (!p || p.mode === 'off') return null;
    const [row] = await sql<{ value: unknown }[]>`
      SELECT value FROM settings WHERE key = 'features.ahs_photo_tools'`;
    const raw: unknown = typeof row?.value === 'string' ? JSON.parse(row.value) : row?.value;
    const flag = FeatureSwitchSetting.safeParse(raw);
    return flag.success && flag.data.enabled ? p : null;
  } catch {
    return null;
  }
}

export interface PreservationPictures {
  /** The base master (an edit) or the input photo (a generation), encoded. */
  base: Buffer;
  /** The provider's own picture, encoded, before any composite. */
  provider: Buffer;
  /** The stored picture after the composite (marked edits). */
  final?: Buffer | null;
  /** The canonical mask PNG (white = edit); absent for a whole-picture result. */
  mask?: Buffer | null;
  compared_with: PreservationChecks['compared_with'];
}

/** Decodes at the 512 px work size and computes the block. Throws on a decode failure. */
export async function measurePreservation(
  pics: PreservationPictures,
  setting: PreservationSetting,
  now: () => Date = () => new Date(),
): Promise<PreservationChecks> {
  const started = Date.now();
  const base = await rgbOf(pics.base);
  const size = preservationWorkSize(base.width, base.height);
  const [b, p, f, m] = await Promise.all([
    rgbOf(pics.base, size),
    rgbOf(pics.provider, size),
    pics.final ? rgbOf(pics.final, size) : Promise.resolve(null),
    pics.mask ? maskBits(pics.mask, size.width, size.height) : Promise.resolve(null),
  ]);
  const raster = (r: { data: Buffer; width: number; height: number }) => ({
    width: r.width,
    height: r.height,
    data: new Uint8Array(r.data.buffer, r.data.byteOffset, r.data.length),
  });
  const region: RegionMask | null = m ? { ...size, data: m } : null;
  return preservationChecks(
    { base: raster(b), provider: raster(p), final: f ? raster(f) : null, editRegion: region },
    setting,
    { compared_with: pics.compared_with, computed_at: now().toISOString(), started },
  );
}

/**
 * The block, or null when the checks are off or failed (logged). Used by `runRoomEdit` and the
 * generation path so neither can fail because of a check.
 */
export async function tryPreservation(
  deps: { sql: Sql; log: { warn: (o: object, m: string) => void } },
  pics: PreservationPictures,
  runId: string,
  setting?: PreservationSetting | null,
): Promise<PreservationChecks | null> {
  const s = setting === undefined ? await preservationSetting(deps.sql) : setting;
  if (!s) return null;
  try {
    return await measurePreservation(pics, s);
  } catch (e) {
    deps.log.warn(
      { run_id: runId, err: { type: (e as Error).name } },
      'preservation checks not computed',
    );
    return null;
  }
}
