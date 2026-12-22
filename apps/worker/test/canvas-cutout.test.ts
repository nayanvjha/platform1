import { createTempDatabase } from '@tatva/db/testing';
import type { Storage } from '@tatva/storage';
import sharp from 'sharp';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  coverage,
  cutoutAdapterFor,
  fakeCutout,
  runCanvasCutout,
  type CutoutAdapter,
} from '../src/jobs/canvas-cutout';

/**
 * MB-03 cut out: a see-through PNG is kept as the person's own private file and the original is not
 * touched; an empty or uncut result, a missing picture and a server with no remover all fail with a
 * reason; one stopped while it runs keeps nothing.
 */
type Temp = Awaited<ReturnType<typeof createTempDatabase>>;
let temp: Temp;
let me: string;
let doc: string;
let source: string;
const objects = new Map<string, Buffer>();
const storage = {
  read: (k: string) =>
    objects.has(k) ? Promise.resolve(objects.get(k)!) : Promise.reject(new Error('missing')),
  write: (k: string, b: Buffer) => {
    objects.set(k, b);
    return Promise.resolve();
  },
  remove: (k: string) => {
    objects.delete(k);
    return Promise.resolve();
  },
} as unknown as Storage;
const KEY = 'files/source/original.jpg';
const ask = async () => {
  const [j] = await temp.sql<{ id: string }[]>`
    INSERT INTO canvas_cutout_jobs (document_id, element_id, member_id, source_file_id)
    VALUES (${doc}, gen_random_uuid(), ${me}, ${source}) RETURNING id`;
  return j!.id;
};
const row = async (id: string) =>
  (
    await temp.sql<{ status: string; error: string | null; file_id: string | null }[]>`
      SELECT status, error, file_id FROM canvas_cutout_jobs WHERE id = ${id}`
  )[0]!;
const run = (id: string, adapter: CutoutAdapter | null = fakeCutout) =>
  runCanvasCutout({ sql: temp.sql, storage, adapter }, id);

beforeAll(async () => {
  temp = await createTempDatabase();
  const [u] = await temp.sql<{ id: string }[]>`
    INSERT INTO users (phone, name, status, active_role) VALUES ('+919754100001', 'Asha Rao', 'active', 'homeowner') RETURNING id`;
  me = u!.id;
  const [d] = await temp.sql<{ id: string }[]>`
    INSERT INTO canvas_documents (owner_user_id, title) VALUES (${me}, 'Living room') RETURNING id`;
  doc = d!.id;
  const [f] = await temp.sql<{ id: string }[]>`
    INSERT INTO files (owner_user_id, purpose, storage_key, mime, size_bytes, width, height)
    VALUES (${me}, 'canvas_asset', ${KEY}, 'image/jpeg', 10, 200, 100) RETURNING id`;
  source = f!.id;
});
beforeEach(async () => {
  objects.clear();
  objects.set(
    KEY,
    await sharp({ create: { width: 200, height: 100, channels: 3, background: '#a3b18a' } })
      .jpeg()
      .toBuffer(),
  );
});
afterAll(async () => {
  await temp?.drop();
});

describe('cut out', () => {
  it('keeps a see-through picture as their own private file, and leaves the original', async () => {
    const before = objects.get(KEY)!;
    const id = await ask();
    expect(await run(id)).toBe('done');
    const r = await row(id);
    const [f] = await temp.sql<
      Record<string, unknown>[]
    >`SELECT owner_user_id, purpose::text AS purpose, visibility::text AS visibility, mime, source_file_id, storage_key, variants FROM files WHERE id = ${r.file_id}`;
    expect(f).toMatchObject({
      owner_user_id: me,
      purpose: 'canvas_asset',
      visibility: 'private',
      mime: 'image/png',
      source_file_id: source,
    });
    const shown = objects.get((f!.variants as { display: string }).display)!;
    const left = await coverage(shown);
    expect(left).toBeGreaterThan(0.4);
    expect(left).toBeLessThan(0.6);
    expect(objects.get(KEY)).toBe(before);
    // A second run of the same job does nothing.
    expect(await run(id)).toBe('skipped');
  });

  it.each([
    ['nothing left', 0],
    ['nothing cut away', 1],
  ])('a poor result fails and keeps nothing: %s', async (_name, alpha) => {
    const id = await ask();
    const poor: CutoutAdapter = {
      name: 'poor',
      cut: () =>
        sharp({
          create: { width: 20, height: 20, channels: 4, background: { r: 1, g: 2, b: 3, alpha } },
        })
          .png()
          .toBuffer(),
    };
    expect(await run(id, poor)).toBe('failed');
    expect(await row(id)).toEqual({ status: 'failed', error: 'poor_result', file_id: null });
    expect([...objects.keys()]).toEqual([KEY]);
  });

  it('one stopped while it runs keeps nothing', async () => {
    const id = await ask();
    const slow: CutoutAdapter = {
      name: 'slow',
      cut: async (b) => {
        await temp.sql`UPDATE canvas_cutout_jobs SET status = 'cancelled' WHERE id = ${id}`;
        return fakeCutout.cut(b);
      },
    };
    const [n] = await temp.sql<{ n: number }[]>`SELECT count(*)::int AS n FROM files`;
    expect(await run(id, slow)).toBe('skipped');
    expect(await row(id)).toEqual({ status: 'cancelled', error: null, file_id: null });
    expect([...objects.keys()]).toEqual([KEY]);
    expect((await temp.sql`SELECT count(*)::int AS n FROM files`)[0]).toEqual(n);
  });

  it('no remover on a real server: it fails with a reason and calls nothing', async () => {
    expect(cutoutAdapterFor('production')).toBeNull();
    expect(cutoutAdapterFor('staging')).toBeNull();
    expect(cutoutAdapterFor('test')).toBe(fakeCutout);
    const id = await ask();
    expect(await run(id, null)).toBe('failed');
    expect((await row(id)).error).toBe('no_adapter');
  });
});
