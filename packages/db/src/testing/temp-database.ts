import { randomBytes } from 'node:crypto';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { createDb, type DbHandle } from '../client';
import { migrate, seed } from '../migrator';
import * as schema from '../schema';

/** Group roles the migrations create with `IF NOT EXISTS` (0001, 0013, 0464). */
const GROUP_ROLES = ['tatva_app', 'tatva_admin', 'tatva_worker', 'tatva_ai', 'tatva_rules'];
/** Stands for the API's own login (`tatva_api` in `roles.ts`): its two groups and nothing more. */
export const TEST_API_ROLE = 'tatva_test_api';
/** Any fixed number; every test process takes the same advisory lock on the admin database. */
const ROLE_LOCK = 742_011;
const CREATE_DB_LOCK = 742_012;

/**
 * Roles belong to the whole server, so two test processes migrating at once (db and worker under
 * turbo in CI) can both see a role missing and both create it, and one fails on
 * `pg_authid_rolname_index`. Creating them first, one process at a time, leaves the migrations'
 * own `IF NOT EXISTS` with nothing to race on. Migrations are not edited (they are applied).
 */
async function ensureGroupRoles(admin: postgres.Sql): Promise<void> {
  await admin`SELECT pg_advisory_lock(${ROLE_LOCK})`;
  try {
    for (const role of GROUP_ROLES) {
      const [found] = await admin`SELECT 1 FROM pg_roles WHERE rolname = ${role}`;
      if (!found) await admin.unsafe(`CREATE ROLE ${role} NOLOGIN`);
    }
    const [api] = await admin`SELECT 1 FROM pg_roles WHERE rolname = ${TEST_API_ROLE}`;
    if (!api)
      await admin.unsafe(`CREATE ROLE ${TEST_API_ROLE} NOLOGIN IN ROLE tatva_app, tatva_admin`);
  } finally {
    await admin`SELECT pg_advisory_unlock(${ROLE_LOCK})`;
  }
}

/**
 * Creates a throwaway database on the local or CI PostgreSQL 16 server, migrates and seeds it.
 * `migrationsDir` migrates from another folder (a test of files that land out of order).
 * TEST_DATABASE_ADMIN_URL points at a database the test user can CREATE DATABASE from.
 */
export async function createTempDatabase(
  options: { seed?: boolean; migrationsDir?: string } = {},
): Promise<DbHandle & { url: string; drop(): Promise<void> }> {
  const adminUrl =
    process.env.TEST_DATABASE_ADMIN_URL ?? 'postgres://postgres@127.0.0.1:5433/postgres';
  const name = `tatva_test_${randomBytes(6).toString('hex')}`;
  const admin = postgres(adminUrl, { max: 1, onnotice: () => undefined });
  await ensureGroupRoles(admin);
  // CREATE DATABASE copies template1 and fails (55006, "template1 is being accessed by other
  // users") while another CREATE DATABASE copies it. Packages test side by side on one server in
  // CI, so creation is serialised with an advisory lock on the admin database every caller connects
  // to (advisory locks are per database); nothing else waits on it.
  await admin`SELECT pg_advisory_lock(${CREATE_DB_LOCK})`;
  try {
    await admin.unsafe(`CREATE DATABASE ${name}`);
  } finally {
    await admin`SELECT pg_advisory_unlock(${CREATE_DB_LOCK})`;
  }
  const url = new URL(adminUrl);
  url.pathname = `/${name}`;
  const handle = createDb({ url: url.toString(), max: 4, applicationName: 'tatva-test' });
  await migrate(handle.sql, options.migrationsDir);
  if (options.seed !== false) await seed(handle.sql);
  return {
    ...handle,
    url: url.toString(),
    async drop() {
      await handle.close();
      await admin.unsafe(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
      await admin.end({ timeout: 5 });
    },
  };
}

/**
 * A connection to a temporary database that has only the rights of one group role, as the deployed
 * services do. The owner connection above may do everything, so a missing GRANT passes every test
 * that uses it (0181, 0182 and 0203 were all found on a deployed environment). End it before `drop()`.
 */
export function connectAs(
  url: string,
  role: 'tatva_app' | 'tatva_admin' | 'tatva_worker' | 'tatva_ai',
): postgres.Sql {
  const sql = postgres(url, {
    max: 4,
    onnotice: () => undefined,
    connection: { role, TimeZone: 'UTC' },
  });
  // `drizzle()` sets how this client reads and writes JSON and timestamps, as `createDb` does.
  drizzle(sql, { schema });
  return sql;
}
