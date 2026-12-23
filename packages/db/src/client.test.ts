import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDb } from './client';
import { createTempDatabase } from './testing/temp-database';

/**
 * A transaction that starts while many queries wait on the only free connection. The driver's own
 * limit is 100 queries on one connection, and the transaction that was the 100th behind the
 * running one failed and left its connection inside an open transaction.
 */
let temp: Awaited<ReturnType<typeof createTempDatabase>>;
beforeAll(async () => {
  temp = await createTempDatabase({ seed: false });
  await temp.sql`CREATE TABLE pipeline_probe (v int NOT NULL)`;
}, 120_000);
afterAll(async () => temp?.drop());

describe('createDb', () => {
  it.each([99, 100, 101])(
    'starts a transaction behind %i waiting queries and keeps later writes',
    async (waiting) => {
      await temp.sql`TRUNCATE pipeline_probe`;
      const pool = createDb({ url: temp.url, max: 2 });
      let release = () => {};
      try {
        // Both connections open, then one is held by a transaction so the rest share the other.
        await Promise.all([pool.sql`SELECT 1`, pool.sql`SELECT 1`]);
        let held: Promise<unknown> = Promise.resolve();
        await new Promise<void>((started) => {
          held = pool.sql.begin(async (tx) => {
            await tx`SELECT 1`;
            await new Promise<void>((done) => {
              release = done;
              started();
            });
          });
        });
        const queued = Array.from({ length: waiting }, () => pool.sql`SELECT 1`.execute());
        const [inside] = await Promise.allSettled([
          pool.db.transaction((tx) => tx.execute(sql`INSERT INTO pipeline_probe VALUES (1)`)),
        ]);
        await Promise.all(queued);
        // An ordinary write by someone else, read back from another connection.
        await pool.sql`INSERT INTO pipeline_probe VALUES (2)`;
        const rows = await temp.sql<{ v: number }[]>`SELECT v FROM pipeline_probe ORDER BY v`;
        expect({ began: inside.status, saved: rows.map((r) => r.v) }).toEqual({
          began: 'fulfilled',
          saved: [1, 2],
        });
        release();
        await held;
      } finally {
        release();
        await pool.close();
      }
    },
  );
});
