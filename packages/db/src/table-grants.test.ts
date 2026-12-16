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

  it('0200: staff notes are written once by the console role, erased by the worker, closed to the app', async () => {
    const may = async (role: string) => {
      const [row] = await temp.sql<Record<string, boolean>[]>`
        SELECT has_table_privilege(${role}, 'professional_notes', 'SELECT') AS sel,
               has_table_privilege(${role}, 'professional_notes', 'INSERT') AS ins,
               has_table_privilege(${role}, 'professional_notes', 'UPDATE') AS upd,
               has_table_privilege(${role}, 'professional_notes', 'DELETE') AS del`;
      return row;
    };
    expect(await may('tatva_admin')).toEqual({ sel: true, ins: true, upd: false, del: false });
    expect(await may('tatva_worker')).toEqual({ sel: true, ins: false, upd: false, del: true });
    expect(await may('tatva_app')).toEqual({ sel: false, ins: false, upd: false, del: false });
  });

  it('0200: a hidden listing always names the staff member, and a note is never empty', async () => {
    const [pro] = await temp.sql<{ id: string }[]>`
      WITH u AS (INSERT INTO users (phone) VALUES ('+919812340200') RETURNING id)
      INSERT INTO professionals (user_id, slug, display_name, primary_category_id)
      SELECT u.id, 'hidden-check', 'Hidden Check', c.id FROM u, categories c LIMIT 1 RETURNING id`;
    const [staff] = await temp.sql<{ id: string }[]>`
      INSERT INTO staff (email, name, role) VALUES ('hide@tatva.test', 'Ops Person', 'ops') RETURNING id`;
    await expect(
      temp.sql`UPDATE professionals SET listing_hidden_at = now() WHERE id = ${pro!.id}`,
    ).rejects.toThrow(/professionals_listing_hidden_ck/);
    await temp.sql`UPDATE professionals SET listing_hidden_at = now(),
      listing_hidden_by_staff_id = ${staff!.id} WHERE id = ${pro!.id}`;
    await expect(
      temp.sql`INSERT INTO professional_notes (professional_id, staff_id, body)
               VALUES (${pro!.id}, ${staff!.id}, '')`,
    ).rejects.toThrow(/professional_notes_body_ck/);
  });
});
