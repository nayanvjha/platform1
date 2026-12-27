import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { countFirmData, firmDataCounts, FIRM_DATA, firmRows } from './firm-data';
import { setSqlScope } from './firm-scope';
import { connectAs, createTempDatabase } from './testing/temp-database';

/** The list of firm data against the database, and what the database itself refuses. */
let t: Awaited<ReturnType<typeof createTempDatabase>>;
let firm: string;
let owner: string;
beforeAll(async () => {
  t = await createTempDatabase({ seed: false });
  const [person] = await t.sql<{ id: string }[]>`
    INSERT INTO users (phone, name, status) VALUES ('+919041100009', 'Made Up', 'active') RETURNING id`;
  owner = person!.id;
  firm = await t.sql.begin(async (tx) => {
    const [row] = await tx<{ id: string }[]>`
      INSERT INTO firms (business_name, created_by_user_id) VALUES ('Made Up Interiors', ${owner}) RETURNING id`;
    await tx`INSERT INTO firm_members (firm_id, user_id, role, status) VALUES (${row!.id}, ${owner}, 'owner', 'active')`;
    return row!.id;
  });
}, 60_000);
afterAll(async () => {
  await t?.drop();
});

const allow = (purpose: string, allowed: boolean) => t.sql`
  INSERT INTO firm_permissions (firm_id, purpose, allowed, wording_version, decided_by_user_id)
  VALUES (${firm}, ${purpose}, ${allowed}, 'draft-1', ${owner})`;
const aiRun = (firmId: string | null) => t.sql<{ permission_id: string | null }[]>`
  INSERT INTO ai_runs (user_id, firm_id, status, capability, provider, model_id, region, prompt_version,
                       input_hash, consent_version, data_left_india)
  VALUES (${owner}, ${firmId}, 'done', 'plan_edit', 'fake', 'fake-1', 'local', 'p1', ${'a'.repeat(64)}, '1', false)
  RETURNING permission_id`;

describe('the list of firm data', () => {
  it('has every ruled table once, and no other', async () => {
    const rows = await t.sql<{ name: string }[]>`
      SELECT relname::text AS name FROM pg_class
       WHERE relnamespace = 'public'::regnamespace AND relkind = 'r' AND relrowsecurity ORDER BY 1`;
    expect(Object.keys(FIRM_DATA).sort()).toEqual(rows.map((r) => r.name).sort());
  });

  it('leaves out only columns that exist, and every secret there is', async () => {
    const rows = await t.sql<{ t: string; c: string }[]>`
      SELECT table_name AS t, column_name AS c FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name IN ${t.sql(Object.keys(FIRM_DATA))}`;
    const all = new Set(rows.map((r) => `${r.t}.${r.c}`));
    const left = Object.entries(FIRM_DATA).flatMap(([name, d]) =>
      Object.keys(d.omit ?? {}).map((c) => `${name}.${c}`),
    );
    expect(left.filter((c) => !all.has(c))).toEqual([]);
    const secret = [...all].filter((c) => /token_hash|phone_hash|storage_key|secret/.test(c));
    expect(secret.filter((c) => !left.includes(c))).toEqual([]);
  });

  it('says for each table why it is kept, who reaches it and for how long', () => {
    for (const [name, d] of Object.entries(FIRM_DATA)) {
      expect(d.what.length, name).toBeGreaterThan(3);
      expect(d.kept.length, name).toBeGreaterThan(3);
      expect(firmRows(name), name).toContain('$1::uuid');
    }
  });

  it('counts one firm only, never a personal row', async () => {
    await t.sql`INSERT INTO home_plans (owner_user_id, title) VALUES (${owner}, 'My own flat')`;
    const counts = await countFirmData(t.sql, firm);
    expect(counts.firms).toBe(1);
    expect(counts.firm_members).toBe(1);
    expect(counts.home_plans).toBe(0);
    expect(firmDataCounts(counts).map((c) => c.rows)).toEqual([1, 1]);
  });
});

describe('permissions in the database', () => {
  it('has no way to record a permission for training', async () => {
    await expect(allow('training', true)).rejects.toThrow('firm_permissions_purpose_ck');
  });

  it('refuses an AI request of a firm until it is allowed, and after it is taken back', async () => {
    await expect(aiRun(firm)).rejects.toThrow('firm_ai_not_allowed');
    await allow('support', true);
    await expect(aiRun(firm)).rejects.toThrow('firm_ai_not_allowed');
    await allow('ai', true);
    const [now] = await t.sql<{ id: string }[]>`
      SELECT id FROM firm_permissions WHERE purpose = 'ai' ORDER BY seq DESC LIMIT 1`;
    expect((await aiRun(firm))[0]!.permission_id).toBe(now!.id);
    await allow('ai', false);
    await expect(aiRun(firm)).rejects.toThrow('firm_ai_not_allowed');
    expect((await aiRun(null))[0]!.permission_id).toBeNull();
  });

  it('never rewrites an answer', async () => {
    await expect(t.sql`UPDATE firm_permissions SET allowed = true`).rejects.toThrow(
      'firm_permissions_frozen',
    );
  });

  it('opens support only while the firm allows it, and ends it at once', async () => {
    const [staff] = await t.sql<{ id: string }[]>`
      INSERT INTO staff (email, name, password_hash, role)
      VALUES ('made-up@example.test', 'Made Up', '$argon2id$made-up', 'support') RETURNING id`;
    const staffId = staff!.id;
    const open = () => t.sql<{ id: string }[]>`
      INSERT INTO firm_support_access (firm_id, staff_id, reason, expires_at)
      VALUES (${firm}, ${staffId}, 'Made up reason for a test', now() + interval '5 minutes') RETURNING id`;
    await allow('support', true);
    const [access] = await open();
    const admin = connectAs(t.url, 'tatva_admin');
    const sees = () =>
      admin.begin(async (tx) => {
        await setSqlScope(tx, { support: { id: access!.id, staffId } });
        return (await tx`SELECT id FROM firms`).length;
      });
    expect(await sees()).toBe(1);
    await allow('support', false);
    expect(await sees()).toBe(0);
    await expect(open()).rejects.toThrow('firm_support_not_allowed');
    await admin.end();
  });
});
