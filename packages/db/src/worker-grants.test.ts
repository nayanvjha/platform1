import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { connectAs, createTempDatabase } from './testing/temp-database';

/**
 * Migration 0203. The worker's deletion and collections tests run the jobs themselves as
 * `tatva_worker`; this file covers the two rights those do not reach, and that the new rights stop
 * at the columns the jobs change.
 */
type TempDb = Awaited<ReturnType<typeof createTempDatabase>>;
let temp: TempDb;
let worker: ReturnType<typeof connectAs>;
let admin: ReturnType<typeof connectAs>;
beforeAll(async () => {
  temp = await createTempDatabase({ seed: false });
  worker = connectAs(temp.url, 'tatva_worker');
  admin = connectAs(temp.url, 'tatva_admin');
});
afterAll(async () => {
  await worker?.end();
  await admin?.end();
  await temp?.drop();
});

describe('0203 worker and staff rights', () => {
  it('lets the worker refresh the Ideas order and count it', async () => {
    await worker`SELECT refresh_ideas_feed_order()`;
    const [row] = await worker<{ n: number }[]>`SELECT count(*)::int AS n FROM ideas_feed_order`;
    expect(row?.n).toBe(0);
  });

  it('lets staff move a product picture, and change nothing else about it', async () => {
    await admin`UPDATE catalogue_product_images SET product_id = product_id WHERE false`;
    await expect(
      admin`UPDATE catalogue_product_images SET file_id = file_id WHERE false`,
    ).rejects.toThrow(/permission denied/);
  });

  it('keeps the worker to the columns its jobs change', async () => {
    await worker`UPDATE collections SET status = status, unpublished_at = NULL WHERE false`;
    await expect(worker`UPDATE collections SET slug = slug WHERE false`).rejects.toThrow(
      /permission denied/,
    );
    await worker`UPDATE catalogue_suppliers SET profile_draft_by = NULL WHERE false`;
    await expect(worker`UPDATE catalogue_suppliers SET name = name WHERE false`).rejects.toThrow(
      /permission denied/,
    );
  });
});
