import type { DbHandle } from '@tatva/db';
import type { Storage } from '@tatva/storage';
import { randomUUID } from 'node:crypto';
import sharp from 'sharp';

/** MB-03 FR-6: the largest picture that is cut out (the API checks too, before the job is made). */
const MAX_BYTES = 8 * 1024 * 1024;
const MAX_EDGE = 4096;
/** Less than this left is an empty picture; more than this means nothing was cut away. */
const LEAST = 0.05;
const MOST = 0.95;

/** Something that can take a picture out of its background: a picture in, a PNG with alpha out. */
export interface CutoutAdapter {
  name: string;
  cut: (picture: Buffer) => Promise<Buffer>;
}

/**
 * The only one built (MB-03): no model, no cost. It keeps an oval in the middle, so the screens and the
 * path around it can be tested. It is refused outside local and test (`cutoutAdapterFor`), so it can
 * never be shown to a member as a real cut out.
 */
export const fakeCutout: CutoutAdapter = {
  name: 'fake',
  cut: async (picture) => {
    const { data, info } = await sharp(picture).png().toBuffer({ resolveWithObject: true });
    const { width: w, height: h } = info;
    const oval = Buffer.from(
      `<svg width="${w}" height="${h}"><ellipse cx="${w / 2}" cy="${h / 2}" rx="${w * 0.4}" ry="${h * 0.4}"/></svg>`,
    );
    return sharp(data)
      .ensureAlpha()
      .composite([{ input: oval, blend: 'dest-in' }])
      .png()
      .toBuffer();
  },
};

/** Which one this server uses: none on a real server until D-EC-03 and D-MVX-01 are recorded. */
export const cutoutAdapterFor = (appEnv: string): CutoutAdapter | null =>
  appEnv === 'local' || appEnv === 'test' ? fakeCutout : null;

/** How much of the picture is left, 0 to 1. */
export async function coverage(png: Buffer): Promise<number> {
  const meta = await sharp(png).metadata();
  if (!meta.hasAlpha) return 1;
  // `stats` reads the picture as stored, before any step in the chain: alpha is its last channel.
  const { channels } = await sharp(png).stats();
  return (channels.at(-1)?.mean ?? 0) / 255;
}

class CutoutError extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}

export interface CutoutDeps {
  sql: DbHandle['sql'];
  storage: Storage;
  adapter: CutoutAdapter | null;
  log?: { warn: (o: object, m: string) => void };
}

/** Ends a job as failed, unless the person stopped it first. */
export async function markCutoutFailed(
  sql: DbHandle['sql'],
  id: string,
  error: string,
): Promise<void> {
  await sql`UPDATE canvas_cutout_jobs SET status = 'failed', error = ${error}, finished_at = now()
             WHERE id = ${id} AND status IN ('queued', 'running')`;
}

/**
 * MB-03 FR-6: makes the cut out picture and keeps it as a private file of the person who asked. The API
 * places it on the moodboard at their next read, as an ordinary change. A poor result (nothing left, or
 * nothing cut away) is a failure: the person keeps the original and is told to try a clearer photo.
 */
export async function runCanvasCutout(
  deps: CutoutDeps,
  id: string,
): Promise<'done' | 'failed' | 'skipped'> {
  const { sql, storage, adapter } = deps;
  const [job] = await sql<
    { member_id: string; source_file_id: string; storage_key: string | null; edge: number | null }[]
  >`
    UPDATE canvas_cutout_jobs j SET status = 'running'
      FROM canvas_cutout_jobs k LEFT JOIN files f ON f.id = k.source_file_id AND f.deleted_at IS NULL
     WHERE j.id = ${id} AND k.id = j.id AND j.status IN ('queued', 'running')
    RETURNING j.member_id, j.source_file_id, f.storage_key, greatest(f.width, f.height) AS edge`;
  if (!job) return 'skipped';
  const key = (file: string, name: string) => `files/${file}/${name}.png`;
  const fileId = randomUUID();
  const written: string[] = [];
  const clear = () => Promise.allSettled(written.map((k) => storage.remove(k)));
  try {
    if (!adapter) throw new CutoutError('no_adapter');
    if (!job.storage_key) throw new CutoutError('source_gone');
    if ((job.edge ?? 0) > MAX_EDGE) throw new CutoutError('too_large');
    const bytes = await storage.read(job.storage_key, MAX_BYTES).catch(() => null);
    if (!bytes) throw new CutoutError('unreadable');
    // Upright first: the photo's own turn does not survive in a PNG.
    const upright = await sharp(bytes, { failOn: 'none' }).rotate().toBuffer();
    const cut = await adapter.cut(upright);
    const left = await coverage(cut);
    if (left < LEAST || left > MOST) throw new CutoutError('poor_result');
    const sized = async (long: number) =>
      sharp(cut)
        .resize({ width: long, height: long, fit: 'inside', withoutEnlargement: true })
        .png()
        .toBuffer({ resolveWithObject: true });
    const display = await sized(1600);
    const thumb = await sized(480);
    for (const [name, body] of [
      ['original', cut],
      ['display', display.data],
      ['thumb', thumb.data],
    ] as const) {
      written.push(key(fileId, name));
      await storage.write(key(fileId, name), body, 'image/png');
    }
    const size = await sharp(cut).metadata();
    const kept = await sql.begin(async (tx) => {
      await tx`
        INSERT INTO files (id, owner_user_id, purpose, visibility, storage_key, mime, size_bytes, width, height,
                           scan_status, moderation_status, exif_stripped, upload_completed_at, variants, source_file_id)
        VALUES (${fileId}, ${job.member_id}, 'canvas_asset', 'private', ${key(fileId, 'original')}, 'image/png',
                ${cut.byteLength}, ${size.width ?? null}, ${size.height ?? null}, 'clean', 'pending', true, now(),
                ${JSON.stringify({ display: key(fileId, 'display'), thumb: key(fileId, 'thumb') })}::jsonb,
                ${job.source_file_id})`;
      const [ok] = await tx`
        UPDATE canvas_cutout_jobs SET status = 'done', file_id = ${fileId}, finished_at = now()
         WHERE id = ${id} AND status = 'running' RETURNING id`;
      // Stopped while it was being made: the file row goes with it, nothing is kept.
      if (!ok) await tx`DELETE FROM files WHERE id = ${fileId}`;
      return !!ok;
    });
    if (!kept) {
      await clear();
      return 'skipped';
    }
    return 'done';
  } catch (err) {
    await clear();
    const code = err instanceof CutoutError ? err.code : 'adapter';
    deps.log?.warn(
      { cutoutId: id, code, err: err instanceof Error ? err.name : 'Error' },
      'cutout',
    );
    await markCutoutFailed(sql, id, code);
    return 'failed';
  }
}
