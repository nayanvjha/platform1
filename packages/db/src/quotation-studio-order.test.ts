import { cpSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Sql } from 'postgres';
import { MIGRATIONS_DIR, migrate, status } from './migrator';
import { createTempDatabase } from './testing/temp-database';

/**
 * Migration 0142 was reserved before 0143 and later files, and lands after them. A fresh database
 * runs it in the middle; staging and production run it last. Both must end up the same.
 */
const FILE = '0142_quotation_studio.sql';
/** Later files that change what 0142 made: they are only ever applied after it. */
const BUILDS_ON_IT = [
  '0305_quote_profile_gstin.sql',
  '0462_firms.sql',
  '0463_firm_projects.sql',
  '0464_firm_row_rules.sql',
  '0465_firm_support_access.sql',
  '0466_firm_rates.sql',
  '0467_client_rooms.sql',
  '0468_firm_proposals.sql',
  '0469_firm_cost_rates.sql',
  '0470_firm_privacy.sql',
  '0471_firm_files.sql',
  '0472_firm_timings.sql',
  '0473_firm_actuals.sql',
];
type Temp = Awaited<ReturnType<typeof createTempDatabase>>;
let fresh: Temp;
let late: Temp;
let without: string;

/** Everything a migration can leave behind in `public`, as sorted lines. */
async function shape(sql: Sql): Promise<Record<string, string[]>> {
  const lines = (rows: { line: string }[]) => rows.map((r) => r.line).sort();
  return {
    // By name, not by position: a column added late sits last in its table, and nothing reads
    // columns by position.
    columns: lines(
      await sql<{ line: string }[]>`
      SELECT concat_ws(' ', c.relname, a.attname, format_type(a.atttypid, a.atttypmod),
                       a.attnotnull, a.attgenerated, pg_get_expr(d.adbin, d.adrelid)) AS line
        FROM pg_attribute a
        JOIN pg_class c ON c.oid = a.attrelid AND c.relkind IN ('r', 'p', 'v', 'm')
        LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
       WHERE c.relnamespace = 'public'::regnamespace AND a.attnum > 0 AND NOT a.attisdropped`,
    ),
    constraints: lines(
      await sql<{ line: string }[]>`
      SELECT concat_ws(' ', conrelid::regclass, conname, pg_get_constraintdef(oid)) AS line
        FROM pg_constraint WHERE connamespace = 'public'::regnamespace`,
    ),
    indexes: lines(
      await sql<{ line: string }[]>`
      SELECT indexdef AS line FROM pg_indexes WHERE schemaname = 'public'`,
    ),
    triggers: lines(
      await sql<{ line: string }[]>`
      SELECT pg_get_triggerdef(t.oid) AS line
        FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid
       WHERE NOT t.tgisinternal AND c.relnamespace = 'public'::regnamespace`,
    ),
    functions: lines(
      await sql<{ line: string }[]>`
      SELECT pg_get_functiondef(p.oid) AS line
        FROM pg_proc p
       WHERE p.pronamespace = 'public'::regnamespace AND p.prokind IN ('f', 'p')
         AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid = p.oid AND d.deptype = 'e')`,
    ),
    // Who may do what: order matters here, because a grant on all tables covers only those there.
    grants: lines(
      await sql<{ line: string }[]>`
      SELECT concat_ws(' ', c.relname, g.grantee::regrole, g.privilege_type) AS line
        FROM pg_class c CROSS JOIN LATERAL aclexplode(c.relacl) g
       WHERE c.relnamespace = 'public'::regnamespace AND g.grantee <> 0`,
    ),
    enums: lines(
      await sql<{ line: string }[]>`
      SELECT concat_ws(' ', t.typname, e.enumsortorder, e.enumlabel) AS line
        FROM pg_enum e JOIN pg_type t ON t.oid = e.enumtypid
       WHERE t.typnamespace = 'public'::regnamespace`,
    ),
  };
}

beforeAll(async () => {
  without = mkdtempSync(join(tmpdir(), 'migrations-without-0142-'));
  cpSync(MIGRATIONS_DIR, without, {
    recursive: true,
    filter: (f) => ![FILE, ...BUILDS_ON_IT].some((name) => f.endsWith(name)),
  });
  fresh = await createTempDatabase({ seed: false });
  late = await createTempDatabase({ seed: false, migrationsDir: without });
});
afterAll(async () => {
  await fresh?.drop();
  await late?.drop();
  if (without) rmSync(without, { recursive: true, force: true });
});

describe('migration 0142 after every later file', () => {
  it('is applied with the files that build on it, and leaves the database a fresh run leaves', async () => {
    const pending = (await status(late.sql)).filter((m) => !m.applied).map((m) => m.version);
    expect(pending).toEqual([
      '0142',
      '0305',
      '0462',
      '0463',
      '0464',
      '0465',
      '0466',
      '0467',
      '0468',
      '0469',
      '0470',
      '0471',
      '0472',
      '0473',
    ]);

    expect((await migrate(late.sql)).applied).toEqual([
      '0142',
      '0305',
      '0462',
      '0463',
      '0464',
      '0465',
      '0466',
      '0467',
      '0468',
      '0469',
      '0470',
      '0471',
      '0472',
      '0473',
    ]);
    expect((await status(late.sql)).every((m) => m.applied)).toBe(true);

    const [a, b] = [await shape(late.sql), await shape(fresh.sql)];
    for (const key of Object.keys(b)) {
      expect(b[key]!.length, key).toBeGreaterThan(0);
      expect(a[key], key).toEqual(b[key]);
    }
  });
});
