import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTempDatabase } from './testing/temp-database';

/**
 * The API, worker and console sign in as members of `tatva_app`, `tatva_worker` and `tatva_admin`,
 * while every other test connects as the database owner, who may do everything. So a migration that
 * creates a table and forgets its GRANT passes the suite and answers 500 on staging (0140, 0181).
 */
type TempDb = Awaited<ReturnType<typeof createTempDatabase>>;
let temp: TempDb;
beforeAll(async () => {
  temp = await createTempDatabase();
});
afterAll(async () => temp?.drop());

describe('table grants', () => {
  it('every table can be read by at least one service', async () => {
    const rows = await temp.sql<{ name: string }[]>`
      SELECT c.relname AS name FROM pg_class c
       WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'p')
         AND NOT EXISTS (SELECT 1 FROM unnest(ARRAY['tatva_app', 'tatva_worker', 'tatva_admin']) r
                          WHERE has_table_privilege(r, c.oid, 'SELECT'))
       ORDER BY 1`;
    expect(rows.map((r) => r.name)).toEqual([]);
  });

  it('0182: the API writes and reads a project share, and cannot change or delete one', async () => {
    for (const table of ['enquiry_project_shares', 'enquiry_project_share_items']) {
      const [may] = await temp.sql<Record<string, boolean>[]>`
        SELECT has_table_privilege('tatva_app', ${table}, 'SELECT') AS sel,
               has_table_privilege('tatva_app', ${table}, 'INSERT') AS ins,
               has_table_privilege('tatva_app', ${table}, 'UPDATE') AS upd,
               has_table_privilege('tatva_app', ${table}, 'DELETE') AS del`;
      expect(may).toEqual({ sel: true, ins: true, upd: false, del: false });
    }
  });
});
