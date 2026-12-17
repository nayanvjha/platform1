import type { Storage } from '@tatva/storage';
import type { Logger } from 'pino';
import type { Sql } from 'postgres';
import sharp from 'sharp';
import { MAX_INPUT_PIXELS } from './derivatives';
import { readMediaFeatures } from './media-settings';

/** `file_features.focus_box` (0190): shares of the picture, and how they were worked out. */
export interface FocusBox {
  x: number;
  y: number;
  w: number;
  h: number;
  method: 'attention' | 'centre';
  version: 1;
}

/** The box's side, as a share of the picture's short side. PROPOSED (D-SMC-09). */
const SIDE = 0.6;
const MAX_READ_BYTES = 80_000_000;
const round = (n: number) => Math.round(n * 10_000) / 10_000;

/** A square of `SIDE` around a point, kept inside the picture, as shares. */
function around(
  size: { w: number; h: number },
  at: { x: number; y: number },
  method: FocusBox['method'],
): FocusBox {
  const side = Math.min(size.w, size.h) * SIDE;
  const w = side / size.w;
  const h = side / size.h;
  return {
    x: round(Math.min(1 - w, Math.max(0, at.x / size.w - w / 2))),
    y: round(Math.min(1 - h, Math.max(0, at.y / size.h - h / 2))),
    w: round(w),
    h: round(h),
    method,
    version: 1,
  };
}

/**
 * SMC-04 (F-62): where a picture's detail is, from the image library's attention strategy (edges,
 * saturation and skin tones; no model, nothing sent anywhere). The same pixels always give the same
 * box. The middle of the picture when it has no such point.
 */
export async function computeFocus(picture: Buffer): Promise<FocusBox> {
  const { data, info } = await sharp(picture, { limitInputPixels: MAX_INPUT_PIXELS })
    .resize(320, 320, { fit: 'inside', withoutEnlargement: true })
    .removeAlpha()
    .png()
    .toBuffer({ resolveWithObject: true });
  const size = { w: info.width, h: info.height };
  const short = Math.min(size.w, size.h);
  const centre = around(size, { x: size.w / 2, y: size.h / 2 }, 'centre');
  if (short < 2) return centre;
  // A square cut, so the point is chosen over the whole picture; it comes back in input pixels.
  const { info: a } = await sharp(data)
    .resize(short, short, { fit: 'cover', position: sharp.strategy.attention })
    .toBuffer({ resolveWithObject: true });
  if (typeof a.attentionX !== 'number' || typeof a.attentionY !== 'number') return centre;
  return around(size, { x: a.attentionX, y: a.attentionY }, 'attention');
}

/** Nothing is worked out while `features.smc_canvas_edit` is off. */
export async function canvasEditOn(sql: Sql): Promise<boolean> {
  const [row] = await sql<{ on: boolean }[]>`
    SELECT coalesce((value->>'enabled')::boolean, false) AS on
      FROM settings WHERE key = 'features.smc_canvas_edit'`;
  return row?.on === true;
}

export async function saveFocus(sql: Sql, fileId: string, picture: Buffer): Promise<void> {
  const box = await computeFocus(picture);
  await sql`
    UPDATE file_features SET focus_box = ${JSON.stringify(box)}::jsonb WHERE file_id = ${fileId}`;
}

/**
 * Runs after the features backfill: pictures that are on a canvas and have no focus box yet. A file
 * that cannot be read is counted and left for the next run. Same pace and batch as that job.
 */
export async function runFocusBackfill(deps: {
  sql: Sql;
  storage: Storage;
  log: Pick<Logger, 'warn'>;
  sleep?: (ms: number) => Promise<void>;
}): Promise<{ filled: number; unreadable: number; disabled?: true }> {
  const { sql, storage, log } = deps;
  const sleep = deps.sleep ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)));
  const setting = await readMediaFeatures(sql);
  if (!setting.enabled || !(await canvasEditOn(sql)))
    return { filled: 0, unreadable: 0, disabled: true };
  const rows = await sql<{ id: string; key: string }[]>`
    SELECT f.id, f.variants->>'w400' AS key
      FROM files f JOIN file_features ff ON ff.file_id = f.id
     WHERE ff.focus_box IS NULL AND f.deleted_at IS NULL AND f.scan_status = 'clean'
       AND f.variants ? 'w400'
       AND EXISTS (SELECT 1 FROM canvas_elements e WHERE e.file_id = f.id AND e.deleted_at IS NULL)
     ORDER BY f.created_at DESC, f.id LIMIT ${setting.backfill_batch}`;
  let filled = 0;
  let unreadable = 0;
  for (const row of rows) {
    try {
      await saveFocus(sql, row.id, await storage.read(row.key, MAX_READ_BYTES));
      filled += 1;
    } catch (err) {
      unreadable += 1;
      log.warn(
        { fileId: row.id, error: err instanceof Error ? err.name : 'unknown' },
        'focus backfill skipped a file',
      );
    }
    await sleep(Math.ceil(60_000 / setting.backfill_per_minute));
  }
  return { filled, unreadable };
}
