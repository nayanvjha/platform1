import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import postgres from 'postgres';
import { createDb, type DbHandle } from './client';
import { scopedSql, setScope, skipsRowRules, type FirmScope } from './firm-scope';
import { connectAs, createTempDatabase } from './testing/temp-database';

/**
 * The row rules in the database alone (0464, 0465): two made-up firms with near-identical names, asked
 * through the same logins the services use, with no help from any check in the API.
 */
let t: Awaited<ReturnType<typeof createTempDatabase>>;
let scope: FirmScope | undefined;
let app: ReturnType<typeof scopedSql>;
let appRaw: postgres.Sql;
let workerRaw: postgres.Sql;
let worker: ReturnType<typeof scopedSql>;

interface Side {
  firm: string;
  owner: string;
  left: string;
  client: string;
  job: string;
  plan: string;
  file: string;
  run: string;
  link: string;
}
let a: Side;
let b: Side;

async function side(mark: string, digit: string): Promise<Side> {
  const user = async (n: string) =>
    (
      await t.sql`INSERT INTO users (phone, name, status) VALUES (${`+9190411${digit}000${n}`}, ${mark}, 'active') RETURNING id`
    )[0]!.id as string;
  const owner = await user('1');
  const left = await user('2');
  const link = digit.repeat(64);
  const ids = await t.sql.begin(async (tx) => {
    const one = async (q: PromiseLike<postgres.Row[]>) => (await q)[0]!.id as string;
    const firm = await one(tx`
      INSERT INTO firms (business_name, created_by_user_id) VALUES (${`Asha Interiors ${mark}`}, ${owner}) RETURNING id`);
    await tx`INSERT INTO firm_members (firm_id, user_id, role, status) VALUES
      (${firm}, ${owner}, 'owner', 'active')`;
    await tx`INSERT INTO firm_members (firm_id, user_id, role, status, ended_at) VALUES
      (${firm}, ${left}, 'manager', 'left', now())`;
    const client = await one(tx`
      INSERT INTO firm_clients (firm_id, name, note) VALUES (${firm}, ${mark}, ${mark}) RETURNING id`);
    const job = await one(tx`
      INSERT INTO projects (kind, firm_id, firm_client_id, title, status, created_by_user_id)
      VALUES ('external', ${firm}, ${client}, ${mark}, 'proposed', ${owner}) RETURNING id`);
    const plan = await one(tx`
      INSERT INTO home_plans (title, firm_id, firm_job_id) VALUES (${mark}, ${firm}, ${job}) RETURNING id`);
    await tx`INSERT INTO project_estimates (project_id, version) VALUES (${job}, 1)`;
    await tx`INSERT INTO project_estimate_shares (project_id, version, token_hash, created_by_user_id, expires_at)
      VALUES (${job}, 1, ${link}, ${owner}, now() + interval '1 day')`;
    const file = await one(tx`
      INSERT INTO files (owner_user_id, purpose, storage_key, mime, size_bytes, sha256, firm_id)
      VALUES (${left}, 'site_photo', ${mark}, 'image/png', 10, ${digit.repeat(64)}, ${firm}) RETURNING id`);
    await tx`INSERT INTO firm_permissions (firm_id, purpose, allowed, wording_version, decided_by_user_id) VALUES (${firm}, 'ai', true, 'test', ${owner})`;
    const run = await one(tx`
      INSERT INTO ai_runs (user_id, capability, status, prompt_version, input_hash, firm_id, cost_paise, consent_version, data_left_india)
      VALUES (${left}, 'room_analysis', 'done', 'v1', ${digit.repeat(64)}, ${firm}, 100, 'ai-processing-0', false) RETURNING id`);
    await tx`INSERT INTO intelligence_projects (firm_id, id, title, body) VALUES (${firm}, gen_random_uuid(), ${mark}, '{}')`;
    return { firm, client, job, plan, file, run };
  });
  return { ...ids, owner, left, link };
}

const RULED = `SELECT c.relname AS t FROM pg_class c
  WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND c.relrowsecurity ORDER BY 1`;

/** Every ruled table the login may read, with the rows of either firm it returns. */
async function seen(client: postgres.Sql): Promise<string[]> {
  const out: string[] = [];
  for (const { t: table } of await t.sql.unsafe<{ t: string }[]>(RULED)) {
    let text: string;
    try {
      const rows = await client.unsafe(`SELECT row_to_json(x)::text AS j FROM "${table}" x`, []);
      text = rows.map((r) => String(r.j)).join('\n');
    } catch (error) {
      if ((error as { code?: string }).code === '42501') continue;
      throw error;
    }
    for (const s of [a, b])
      if ([s.firm, s.job, s.plan, s.file, s.run, s.client].some((id) => text.includes(id)))
        out.push(`${table}:${s === a ? 'a' : 'b'}`);
  }
  return out;
}

beforeAll(async () => {
  t = await createTempDatabase({ seed: false });
  a = await side('MARK-ALPHA', '3');
  b = await side('MARK-BRAVO', '4');
  appRaw = connectAs(t.url, 'tatva_app');
  workerRaw = connectAs(t.url, 'tatva_worker');
  app = scopedSql(appRaw, () => scope);
  worker = scopedSql(workerRaw, () => scope);
}, 60_000);
afterAll(async () => {
  await appRaw?.end();
  await workerRaw?.end();
  await t?.drop();
});

const as = async <T>(s: FirmScope | undefined, work: () => Promise<T>): Promise<T> => {
  scope = s;
  try {
    return await work();
  } finally {
    scope = undefined;
  }
};

describe('the second lock', () => {
  it('holds the service logins and knows a login it does not hold', async () => {
    expect(await skipsRowRules(appRaw)).toBe(false);
    expect(await skipsRowRules(workerRaw)).toBe(false);
    expect(await skipsRowRules(t.sql)).toBe(true);
  });

  it('shows no row of any firm when nobody says who is asking', async () => {
    expect(await seen(app)).toEqual([]);
    expect(await seen(worker)).toEqual([]);
  });

  it('shows a member their own firm in every table and nothing of the other', async () => {
    const mine = await as({ userId: a.owner, firmIds: [a.firm] }, () => seen(app));
    expect(mine.filter((x) => x.endsWith(':b'))).toEqual([]);
    expect(mine).toEqual(
      expect.arrayContaining(
        [
          'firms',
          'firm_members',
          'firm_clients',
          'projects',
          'home_plans',
          'files',
          'ai_runs',
          'project_estimates',
          'project_estimate_shares',
          'intelligence_projects',
        ].map((x) => `${x}:a`),
      ),
    );
  });

  it('shows nothing of a firm the person names but does not work for', async () => {
    const other = await as({ userId: a.owner, firmIds: [b.firm] }, () => seen(app));
    // Their own membership row stays readable to them.
    expect(other).toEqual(['firm_members:a']);
  });

  it('shows a person who left only that they were there', async () => {
    const gone = await as({ userId: a.left, firmIds: [a.firm] }, () => seen(app));
    expect(gone).toEqual(['firm_members:a']);
  });

  it('does not let the API name a firm without a person, and lets the worker', async () => {
    expect(await as({ firmIds: [a.firm] }, () => seen(app))).toEqual([]);
    const job = await as({ firmIds: [a.firm] }, () => seen(worker));
    expect(job.filter((x) => x.endsWith(':b'))).toEqual([]);
    expect(job).toContain('projects:a');
  });

  it('refuses to write into, change or delete from the other firm', async () => {
    await as({ userId: a.owner, firmIds: [a.firm] }, async () => {
      await expect(
        app`INSERT INTO firm_clients (firm_id, name) VALUES (${b.firm}, 'x')`,
      ).rejects.toMatchObject({ code: '42501' });
      await expect(
        app`INSERT INTO firm_members (firm_id, user_id, role, status) VALUES (${b.firm}, ${a.owner}, 'owner', 'active')`,
      ).rejects.toMatchObject({ code: '42501' });
      expect((await app`UPDATE firm_clients SET name = 'x' WHERE id = ${b.client}`).count).toBe(0);
      expect((await app`DELETE FROM firm_clients WHERE id = ${b.client}`).count).toBe(0);
      expect((await app`UPDATE home_plans SET title = 'x' WHERE id = ${b.plan}`).count).toBe(0);
      await expect(
        app`UPDATE firm_clients SET firm_id = ${b.firm} WHERE id = ${a.client}`,
      ).rejects.toMatchObject({ code: '42501' });
    });
  });

  it('opens one job to a live quote link, and none to a revoked one', async () => {
    const link = await as({ linkHash: a.link }, () => seen(app));
    expect(link).toEqual(expect.arrayContaining(['firms:a', 'projects:a', 'project_estimates:a']));
    expect(
      link.filter((x) => x.endsWith(':b') || /client|member|plans|intelligence|files|ai_/.test(x)),
    ).toEqual([]);
    await t.sql`UPDATE project_estimate_shares SET revoked_at = now() WHERE token_hash = ${b.link}`;
    expect(await as({ linkHash: b.link }, () => seen(app))).toEqual([]);
  });

  it('gives new files and AI runs the firm they were made for, and never trains on them', async () => {
    const [f] = await as(
      { userId: a.owner, firmIds: [a.firm] },
      () => app`
      INSERT INTO files (owner_user_id, purpose, storage_key, mime, size_bytes, sha256)
      VALUES (${a.owner}, 'site_photo', 'new', 'image/png', 1, ${'5'.repeat(64)}) RETURNING firm_id`,
    );
    expect(f!.firm_id).toBe(a.firm);
    await expect(
      t.sql`UPDATE ai_runs SET training_use = true WHERE id = ${a.run}`,
    ).rejects.toMatchObject({ constraint_name: 'ai_runs_firm_training_ck' });
  });

  it('still counts money over every firm, as numbers only', async () => {
    const [row] = await app`SELECT * FROM tatva_ai_spend(now() - interval '1 day')`;
    expect(Number(row!.cost_paise)).toBe(200);
    expect(await app`SELECT 1 FROM ai_runs`).toHaveLength(0);
  });

  it('keeps a table owner that is not a superuser out as well', async () => {
    await t.sql.unsafe(`CREATE ROLE ${OWNER} NOLOGIN`);
    try {
      await t.sql
        .begin(async (tx) => {
          await tx.unsafe(`ALTER TABLE firm_clients OWNER TO ${OWNER}`);
          await tx.unsafe(`GRANT USAGE ON SCHEMA public TO ${OWNER}`);
          await tx.unsafe(`SET LOCAL ROLE ${OWNER}`);
          expect(await tx`SELECT 1 FROM firm_clients`).toHaveLength(0);
          throw new Error('undo');
        })
        .catch((e: Error) => expect(e.message).toBe('undo'));
    } finally {
      await t.sql.unsafe(`DROP ROLE ${OWNER}`);
    }
  });
});
const OWNER = `tatva_test_owner_${process.pid}`;

describe('one connection, many people', () => {
  it('never carries a firm from one request to the next', async () => {
    const one = postgres(t.url, {
      max: 2,
      connection: { role: 'tatva_app' },
      onnotice: () => undefined,
    });
    try {
      let wrong = 0;
      await Promise.all(
        Array.from({ length: 600 }, async (_, i) => {
          const s = [a, b, undefined][i % 3];
          const own = scopedSql(one, () =>
            s ? { userId: s.owner, firmIds: [s.firm] } : undefined,
          );
          const rows = await own`SELECT firm_id FROM firm_clients`;
          if (rows.some((r) => r.firm_id !== s?.firm) || rows.length !== (s ? 1 : 0)) wrong++;
        }),
      );
      expect(wrong).toBe(0);
    } finally {
      await one.end();
    }
  });

  it('keeps the driver working: fragments, raw values, errors, transactions and drizzle', async () => {
    const url = new URL(t.url);
    const db: DbHandle = createDb({ url: url.toString(), max: 2, scope: () => scope });
    try {
      await as({ userId: a.owner, firmIds: [a.firm] }, async () => {
        const part = db.sql`AND id = ${a.client}`;
        expect(await db.sql`SELECT name FROM firm_clients WHERE true ${part}`).toHaveLength(1);
        expect(await db.sql.unsafe('SELECT 1 AS n', []).values()).toEqual([[1]]);
        expect(Array.from(await db.sql`SELECT 1 AS n WHERE false`)).toEqual([]);
        await expect(db.sql`SELECT * FROM nowhere_at_all`).rejects.toMatchObject({ code: '42P01' });
        const named = await db.db.transaction(async (tx) => {
          const [r] = (await tx.execute(
            "SELECT current_setting('app.firm_id') AS f",
          )) as unknown as { f: string }[];
          await setScope(tx, { userId: b.owner, firmIds: [b.firm] });
          const [n] = (await tx.execute(
            "SELECT current_setting('app.firm_id') AS f",
          )) as unknown as { f: string }[];
          return [r!.f, n!.f];
        });
        expect(named).toEqual([a.firm, b.firm]);
      });
      expect((await db.sql`SELECT current_setting('app.firm_id', true) AS f`)[0]!.f ?? '').toBe('');
    } finally {
      await db.close();
    }
  });
});
