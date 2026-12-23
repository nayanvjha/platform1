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

  it('0201: the app writes extras, staff mark a qualification and drop prices, the worker erases', async () => {
    const may = async (role: string, table: string) => {
      const [row] = await temp.sql<Record<string, boolean>[]>`
        SELECT has_table_privilege(${role}, ${table}, 'SELECT') AS sel,
               has_table_privilege(${role}, ${table}, 'INSERT') AS ins,
               has_table_privilege(${role}, ${table}, 'UPDATE') AS upd,
               has_table_privilege(${role}, ${table}, 'DELETE') AS del`;
      return Object.entries(row!)
        .filter(([, yes]) => yes)
        .map(([what]) => what)
        .join(' ');
    };
    expect(await may('tatva_app', 'professional_qualifications')).toBe('sel ins upd del');
    expect(await may('tatva_admin', 'professional_qualifications')).toBe('sel upd');
    expect(await may('tatva_worker', 'professional_qualifications')).toBe('sel del');
    expect(await may('tatva_app', 'professional_rates')).toBe('sel ins del');
    expect(await may('tatva_admin', 'professional_rates')).toBe('sel del');
    expect(await may('tatva_worker', 'professional_rates')).toBe('sel del');
    // A declaration is proof: written once, by the app only, and erased by nobody.
    expect(await may('tatva_app', 'professional_declarations')).toBe('sel ins');
    expect(await may('tatva_admin', 'professional_declarations')).toBe('sel');
    expect(await may('tatva_worker', 'professional_declarations')).toBe('');
  });

  it('0399: staff may only hold a photo question, the worker only settle or erase it', async () => {
    const column = async (role: string, col: string) => {
      const [row] = await temp.sql<{ ok: boolean }[]>`
        SELECT has_column_privilege(${role}, 'photo_questions', ${col}, 'UPDATE') AS ok`;
      return row!.ok;
    };
    expect(await column('tatva_admin', 'question_hidden_at')).toBe(true);
    expect(await column('tatva_admin', 'body')).toBe(false);
    expect(await column('tatva_admin', 'answer_body')).toBe(false);
    expect(await column('tatva_worker', 'status')).toBe(true);
    expect(await column('tatva_worker', 'answer_body')).toBe(false);
    const [follows] = await temp.sql<{ admin: boolean; app_update: boolean }[]>`
      SELECT has_table_privilege('tatva_admin', 'follows', 'SELECT') AS admin,
             has_table_privilege('tatva_app', 'follows', 'UPDATE') AS app_update`;
    expect(follows).toEqual({ admin: false, app_update: false });
  });

  it('0201: the database refuses a half check, a wrong price, and one file as both images', async () => {
    const { sql } = temp;
    const [pro] = await sql<{ id: string; user_id: string }[]>`
      WITH u AS (INSERT INTO users (phone) VALUES ('+919812340201') RETURNING id)
      INSERT INTO professionals (user_id, slug, display_name, primary_category_id)
      SELECT u.id, 'extras-check', 'Extras Check', c.id FROM u, categories c LIMIT 1
      RETURNING id, user_id`;
    await expect(
      sql`INSERT INTO professional_qualifications (professional_id, kind, title, checked_at)
          VALUES (${pro!.id}, 'degree', 'B.Arch', now())`,
    ).rejects.toThrow(/professional_qualifications_checked_ck/);
    await expect(
      sql`INSERT INTO professional_rates (professional_id, basis, amount_min_paise, amount_max_paise)
          VALUES (${pro!.id}, 'per_day', 200000, 100000)`,
    ).rejects.toThrow(/professional_rates_max_ck/);
    await expect(
      sql`INSERT INTO professional_rates (professional_id, basis, amount_min_paise)
          VALUES (${pro!.id}, 'per_month', 100000)`,
    ).rejects.toThrow(/professional_rates_basis_ck/);
    const [file] = await sql<{ id: string }[]>`
      INSERT INTO files (owner_user_id, purpose, storage_key, mime, size_bytes)
      VALUES (${pro!.user_id}, 'cover', 'incoming/extras-check', 'image/jpeg', 1000) RETURNING id`;
    await expect(
      sql`UPDATE professionals SET cover_file_id = ${file!.id}, logo_file_id = ${file!.id}
           WHERE id = ${pro!.id}`,
    ).rejects.toThrow(/professionals_logo_not_cover_ck/);
  });

  it('0202: staff approving a picture and the automatic check may both put it in place', async () => {
    for (const role of ['tatva_app', 'tatva_admin', 'tatva_worker']) {
      const [row] = await temp.sql<{ pro: boolean; files: boolean; audit: boolean }[]>`
        SELECT has_table_privilege(${role}, 'professionals', 'UPDATE') AS pro,
               has_table_privilege(${role}, 'files', 'UPDATE') AS files,
               has_table_privilege(${role}, 'audit_log', 'INSERT') AS audit`;
      expect(row, role).toEqual({ pro: true, files: true, audit: true });
    }
  });
});
