import postgres, { type Sql } from 'postgres';

export interface LoginRole {
  name: string;
  password: string;
  /** NOLOGIN group roles from migration 0001 whose grants this login receives (D-P1-07). */
  groups: string[];
  connectionLimit: number;
}

const IDENT = /^[a-z_][a-z0-9_]{0,62}$/;

/** A connection pooler names the project after the login (`postgres.<ref>`), so ours needs it too. */
export function loginThrough(owner: string, name: string): string {
  const dot = owner.indexOf('.');
  return dot === -1 ? name : `${name}${owner.slice(dot)}`;
}

/** Whether the role already signs in with this password, at the address the owner is using. */
async function signsIn(owner: Sql, role: LoginRole): Promise<boolean> {
  const { host, port, database, ssl, user } = owner.options;
  const sql = postgres({
    host: host[0],
    port: port[0],
    database,
    ssl,
    username: loginThrough(user, role.name),
    password: role.password,
    max: 1,
    connect_timeout: 10,
    onnotice: () => undefined,
  });
  try {
    await sql`SELECT 1`;
    return true;
  } catch {
    // A refused password is the ordinary case (it was rotated). Any other failure leaves us not
    // knowing, and then the password is set, as every release did before this check.
    return false;
  } finally {
    await sql.end({ timeout: 5 });
  }
}

/**
 * Creates or updates least-privilege login roles (D-RW-05). Idempotent: an existing role gets
 * the current password (so rotating the variable rotates the role), its group memberships and
 * its connection limit. A password that already works is left alone: setting the same one again
 * stores a new secret, and a connection pooler that remembers the old secret then refuses the
 * first login after the release (production, 15 and 17 Dec 2026). Runs as the database owner from the API's pre-deploy step. Passwords
 * are sent as literals quoted by the server (`format %L`) and never logged.
 */
export async function ensureLoginRoles(sql: Sql, roles: LoginRole[]): Promise<string[]> {
  const done: string[] = [];
  for (const role of roles) {
    for (const id of [role.name, ...role.groups]) {
      if (!IDENT.test(id)) throw new Error(`invalid role name: ${id}`);
    }
    if (role.password.length < 24) throw new Error(`password for ${role.name} is too short`);
    const [known] = await sql`SELECT 1 FROM pg_roles WHERE rolname = ${role.name}`;
    const keepPassword = known ? await signsIn(sql, role) : false;
    await sql.begin(async (tx) => {
      for (const group of role.groups) {
        const [g] = await tx`SELECT 1 FROM pg_roles WHERE rolname = ${group}`;
        if (!g) await tx.unsafe(`CREATE ROLE ${group} NOLOGIN`);
      }
      const [built] = keepPassword
        ? await tx<{ stmt: string }[]>`
            SELECT format('ALTER ROLE %I WITH LOGIN CONNECTION LIMIT %s',
                          ${role.name}::text, ${role.connectionLimit}::int) AS stmt`
        : await tx<{ stmt: string }[]>`
            SELECT format(
              ${known ? 'ALTER ROLE %I WITH LOGIN PASSWORD %L CONNECTION LIMIT %s' : 'CREATE ROLE %I WITH LOGIN PASSWORD %L CONNECTION LIMIT %s'},
              ${role.name}::text, ${role.password}::text, ${role.connectionLimit}::int
            ) AS stmt`;
      if (!built) throw new Error('could not build the role statement');
      await tx.unsafe(built.stmt);
      for (const group of role.groups) await tx.unsafe(`GRANT ${group} TO ${role.name}`);
    });
    done.push(role.name);
  }
  return done;
}

/** The two runtime logins, from the API service's variables (docs/deploy.md). */
export function runtimeRolesFromEnv(env: NodeJS.ProcessEnv): LoginRole[] {
  const api = env.TATVA_API_DB_PASSWORD;
  const worker = env.TATVA_WORKER_DB_PASSWORD;
  if (!api || !worker) {
    throw new Error('TATVA_API_DB_PASSWORD and TATVA_WORKER_DB_PASSWORD are required');
  }
  return [
    { name: 'tatva_api', password: api, groups: ['tatva_app', 'tatva_admin'], connectionLimit: 30 },
    { name: 'tatva_worker_svc', password: worker, groups: ['tatva_worker'], connectionLimit: 10 },
  ];
}
