import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { TransactionSql } from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { migrate } from './migrator';
import { createTempDatabase } from './testing/temp-database';

/** On a database with marketplace rows already in it, then the rules. */
type Temp = Awaited<ReturnType<typeof createTempDatabase>>;
const MIGRATIONS = join(__dirname, '..', 'migrations');
let temp: Temp;
let before: { jobs: unknown[]; plans: unknown[] };
let ids: { user: string; other: string; market: string; plan: string; conversation: string };

const snapshot = async () => ({
  jobs: await temp.sql`
    SELECT id, conversation_id, homeowner_user_id, professional_id, title, status, created_by_user_id,
           created_at, updated_at FROM projects ORDER BY id`,
  plans: await temp.sql`
    SELECT id, owner_user_id, project_id, title, current_version, created_at, updated_at
      FROM home_plans ORDER BY id`,
});

beforeAll(async () => {
  const dir = mkdtempSync(join(tmpdir(), 'before-0462-'));
  for (const f of readdirSync(MIGRATIONS))
    // 0463, 0464 to 0467, 0468 to 0470, 0472 and 0473 name a firm, so they come after 0462 as well.
    if (![411, 430, 440, 441, 442, 443, 448, 449, 450, 452, 453].includes(Number(f.slice(0, 4))))
      cpSync(join(MIGRATIONS, f), join(dir, f));
  temp = await createTempDatabase({ migrationsDir: dir });
  rmSync(dir, { recursive: true });
  const user = async (phone: string) =>
    (
      await temp.sql<{ id: string }[]>`
      INSERT INTO users (phone, name, status) VALUES (${phone}, 'Made Up', 'active') RETURNING id`
    )[0]!.id;
  const home = await user('+919041100001');
  const proUser = await user('+919041100002');
  const [pro] = await temp.sql<{ id: string }[]>`
    INSERT INTO professionals (user_id, slug, display_name, primary_category_id)
    SELECT ${proUser}, 'made-up-0462', 'Made Up', id FROM categories WHERE slug = 'painters'
    RETURNING id`;
  const [c] = await temp.sql<{ id: string }[]>`
    INSERT INTO conversations (homeowner_user_id, professional_id, status, first_reply_at)
    VALUES (${home}, ${pro!.id}, 'active', now()) RETURNING id`;
  const [job] = await temp.sql<{ id: string }[]>`
    INSERT INTO projects (conversation_id, homeowner_user_id, professional_id, title, created_by_user_id)
    VALUES (${c!.id}, ${home}, ${pro!.id}, 'Kitchen', ${proUser}) RETURNING id`;
  const [plan] = await temp.sql<{ id: string }[]>`
    INSERT INTO home_plans (owner_user_id, title) VALUES (${home}, 'Home') RETURNING id`;
  ids = { user: proUser, other: home, market: job!.id, plan: plan!.id, conversation: c!.id };
  before = await snapshot();
  expect(await migrate(temp.sql)).toBeDefined();
});
afterAll(async () => temp?.drop());

async function firm(owner = ids.user, name = 'Made Up Interiors') {
  return temp.sql.begin(async (tx) => {
    const [f] = await tx<{ id: string }[]>`
      INSERT INTO firms (business_name, created_by_user_id) VALUES (${name}, ${owner}) RETURNING id`;
    await tx`INSERT INTO firm_members (firm_id, user_id, role, status)
             VALUES (${f!.id}, ${owner}, 'owner', 'active')`;
    const [client] = await tx<{ id: string }[]>`
      INSERT INTO firm_clients (firm_id, name) VALUES (${f!.id}, 'Client') RETURNING id`;
    const [job] = await tx<{ id: string }[]>`
      INSERT INTO projects (kind, firm_id, firm_client_id, title, created_by_user_id)
      VALUES ('external', ${f!.id}, ${client!.id}, 'Bedroom', ${owner}) RETURNING id`;
    return { id: f!.id, client: client!.id, job: job!.id };
  });
}

describe('0462 on a database that is in use', () => {
  it('leaves every old job and plan as it was, as marketplace jobs and personal plans', async () => {
    expect(await snapshot()).toEqual(before);
    expect(await temp.sql`SELECT kind, firm_id, firm_client_id FROM projects`).toEqual([
      { kind: 'marketplace', firm_id: null, firm_client_id: null },
    ]);
  });

  it('still refuses a marketplace job without its people, or with a pair that is not the chat', async () => {
    await expect(
      temp.sql`INSERT INTO projects (title, created_by_user_id) VALUES ('No pair', ${ids.user})`,
    ).rejects.toThrow(/projects_pair_ck|projects_kind_ck/);
    await expect(
      temp.sql`UPDATE projects SET homeowner_user_id = ${ids.user} WHERE id = ${ids.market}`,
    ).rejects.toThrow(/projects_pair_ck/);
  });
});

describe('0462 rules', () => {
  it('an outside job needs a firm and its own client, and takes nobody from the marketplace', async () => {
    const a = await firm();
    const b = await firm(ids.other, 'Second Made Up');
    const add = (firmId: string | null, clientId: string | null) => temp.sql`
      INSERT INTO projects (kind, firm_id, firm_client_id, title, created_by_user_id)
      VALUES ('external', ${firmId}, ${clientId}, 'Job', ${ids.user})`;
    await expect(add(a.id, null)).rejects.toThrow(/projects_kind_ck/);
    await expect(add(null, null)).rejects.toThrow(/projects_kind_ck/);
    await expect(add(a.id, b.client)).rejects.toThrow(/projects_firm_client_fk/);
    await expect(
      temp.sql`UPDATE projects SET firm_client_id = ${b.client} WHERE id = ${a.job}`,
    ).rejects.toThrow(/projects_firm_client_fk/);
    await expect(
      temp.sql`UPDATE projects SET homeowner_user_id = ${ids.other} WHERE id = ${a.job}`,
    ).rejects.toThrow(/projects_kind_ck/);
  });

  it('a job never changes kind or firm', async () => {
    const a = await firm();
    const b = await firm(ids.other);
    await expect(
      temp.sql`UPDATE projects SET kind = 'external', firm_id = ${a.id}, firm_client_id = ${a.client},
                 conversation_id = NULL, homeowner_user_id = NULL, professional_id = NULL
                WHERE id = ${ids.market}`,
    ).rejects.toThrow(/projects_kind_fixed/);
    await expect(
      temp.sql`UPDATE projects SET firm_id = ${b.id}, firm_client_id = ${b.client} WHERE id = ${a.job}`,
    ).rejects.toThrow(/projects_kind_fixed/);
  });

  it("a plan is one person's or one firm job's, and stays so", async () => {
    const a = await firm();
    const b = await firm(ids.other);
    const plan = (owner: string | null, firmId: string | null, job: string | null) => temp.sql`
      INSERT INTO home_plans (owner_user_id, firm_id, firm_job_id, title)
      VALUES (${owner}, ${firmId}, ${job}, 'Plan')`;
    await expect(plan(null, null, null)).rejects.toThrow(/home_plans_owner_ck/);
    await expect(plan(ids.user, a.id, a.job)).rejects.toThrow(/home_plans_owner_ck/);
    await expect(plan(null, a.id, null)).rejects.toThrow(/home_plans_owner_ck/);
    await expect(plan(null, a.id, b.job)).rejects.toThrow(/home_plans_firm_job_fk/);
    await expect(plan(null, a.id, ids.market)).rejects.toThrow(/home_plans_firm_job_fk/);
    await plan(null, a.id, a.job);
    await expect(
      temp.sql`UPDATE home_plans SET owner_user_id = NULL, firm_id = ${a.id}, firm_job_id = ${a.job}
                WHERE id = ${ids.plan}`,
    ).rejects.toThrow(/home_plans_owner_kind_fixed/);
  });

  it('a firm always has an active owner, and may hand over in one step', async () => {
    const a = await firm();
    const drop = (run: TransactionSql) => run`
      UPDATE firm_members SET status = 'left' WHERE firm_id = ${a.id} AND user_id = ${ids.user}`;
    await expect(temp.sql.begin(drop)).rejects.toThrow(/firms_owner_ck/);
    await expect(
      temp.sql`UPDATE firm_members SET role = 'manager' WHERE firm_id = ${a.id}`,
    ).rejects.toThrow(/firms_owner_ck/);
    await expect(temp.sql`DELETE FROM firm_members WHERE firm_id = ${a.id}`).rejects.toThrow(
      /firms_owner_ck/,
    );
    await expect(
      temp.sql`INSERT INTO firms (business_name) VALUES ('Nobody owns this')`,
    ).rejects.toThrow(/firms_owner_ck/);
    await temp.sql.begin(async (tx) => {
      await drop(tx);
      await tx`INSERT INTO firm_members (firm_id, user_id, role, status)
               VALUES (${a.id}, ${ids.other}, 'owner', 'active')`;
    });
    await temp.sql`DELETE FROM projects WHERE firm_id = ${a.id}`;
    await temp.sql`DELETE FROM firms WHERE id = ${a.id}`;
  });

  it('a client keeps one way to be reached at most, and nothing once erased', async () => {
    const a = await firm();
    await expect(
      temp.sql`UPDATE firm_clients SET contact_kind = 'phone' WHERE id = ${a.client}`,
    ).rejects.toThrow(/firm_clients_contact_ck/);
    await expect(
      temp.sql`UPDATE firm_clients SET contact_kind = 'address', contact_value = 'Somewhere'
                WHERE id = ${a.client}`,
    ).rejects.toThrow(/firm_clients_contact_ck/);
    await expect(
      temp.sql`UPDATE firm_clients SET note = 'Prefers evenings', erased_at = now()
                WHERE id = ${a.client}`,
    ).rejects.toThrow(/firm_clients_erased_ck/);
  });

  it('a recorded approval is written once and belongs to its firm', async () => {
    const a = await firm();
    const b = await firm(ids.other);
    await temp.sql`INSERT INTO project_estimates (project_id, version) VALUES (${a.job}, 1)`;
    const record = (firmId: string) => temp.sql`
      INSERT INTO firm_job_approvals
        (project_id, version, firm_id, recorded_by_user_id, approved_on, proof_kind, total_paise)
      VALUES (${a.job}, 1, ${firmId}, ${ids.user}, '2026-12-26', 'email', 100)`;
    await expect(record(b.id)).rejects.toThrow(/firm_job_approvals_job_fk/);
    await record(a.id);
    await expect(
      temp.sql`UPDATE firm_job_approvals SET total_paise = 200 WHERE project_id = ${a.job}`,
    ).rejects.toThrow(/firm_job_approvals_frozen/);
    await temp.sql`UPDATE firm_job_approvals SET recorded_by_user_id = NULL WHERE project_id = ${a.job}`;
  });
});

describe('seed 531', () => {
  it('stores the switch off, without overwriting', () => {
    const seed = readFileSync(join(__dirname, '..', 'seeds', '531_firm_pages.sql'), 'utf8');
    expect(seed).toMatch(/'features\.lab_firms', '\{"enabled":\s*false\}'/);
    expect(seed).toMatch(/ON CONFLICT \(key\) DO NOTHING/);
    expect(seed).not.toMatch(/[–—]/);
  });
});
