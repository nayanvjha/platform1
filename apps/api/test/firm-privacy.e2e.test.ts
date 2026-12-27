import {
  Firm,
  FIRM_PRIVACY_WORDING,
  FirmAccessHistory,
  FirmDataExport,
  FirmDeletionPreview,
  FirmDeletionReport,
  FirmMember,
  FirmPrivacy,
  type FirmRole,
} from '@tatva/contracts';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { conversationKit } from './conversations';
import { createHarness, type Harness } from './harness';
import { bearer } from './member';

/**
 * Against the real database: what a firm allows, its copy of its data, its deletion and who
 * looked. Every firm and person is made up.
 */
let h: Harness;
let k: ReturnType<typeof conversationKit>;
type Person = { token: string; userId: string };
let owner: Person;
let manager: Person;
let rival: Person;
let firm: string;
const NAME = 'Quiet Interiors';

const send = (
  p: Person,
  method: 'get' | 'post' | 'put' | 'delete',
  path: string,
  body?: object,
) => {
  const r = request(k.server())[method](`/api/v1${path}`).set(bearer(p.token));
  return body === undefined ? r : r.send(body);
};
const setFlag = (key: string, enabled: boolean) =>
  h.db.sql`UPDATE settings SET value = ${JSON.stringify({ enabled })}::jsonb WHERE key = ${key}`;
const code = (body: unknown) => (body as { error: { code: string } }).error.code;
const now = async () =>
  FirmPrivacy.parse((await send(owner, 'get', `/firms/${firm}/privacy`).expect(200)).body);
const decide = (purpose: string, body: object, by = owner) =>
  send(by, 'put', `/firms/${firm}/privacy/${purpose}`, body);
const yes = (allowed: boolean) => ({ allowed, wording_version: FIRM_PRIVACY_WORDING });
const aiRun = () => h.db.sql`
  INSERT INTO ai_runs (user_id, firm_id, capability, status, prompt_version, input_hash, consent_version, data_left_india)
  VALUES (${owner.userId}, ${firm}, 'plan_edit', 'done', 'v1', ${'a'.repeat(64)}, '0', false)
  RETURNING permission_id`;

async function join(p: Person, role: FirmRole) {
  const [u] = await h.db.sql<{ phone: string }[]>`SELECT phone FROM users WHERE id = ${p.userId}`;
  const m = FirmMember.parse(
    (await send(owner, 'post', `/firms/${firm}/members`, { phone: u!.phone, role }).expect(201))
      .body,
  );
  await send(p, 'post', `/firm-invites/${m.id}/accept`, {}).expect(200);
}

beforeAll(async () => {
  h = await createHarness({ valkeyDb: 14, serviceLogin: true });
  k = conversationKit(h, '9788');
  for (const f of ['project_record', 'quotation_studio', 'plan_studio', 'lab_firms'])
    await setFlag(`features.${f}`, true);
  owner = await k.homeowner('Asha Owner', 'homeowner');
  manager = await k.homeowner('Mohan Manager', 'homeowner');
  rival = await k.homeowner('Ravi Rival', 'homeowner');
  firm = Firm.parse(
    (await send(owner, 'post', '/firms', { business_name: NAME }).expect(201)).body,
  ).id;
  await send(rival, 'post', '/firms', { business_name: 'Other Interiors' }).expect(201);
  await join(manager, 'manager');
}, 120_000);
afterAll(async () => {
  await h?.close();
});
beforeEach(() => h.valkey.flushdb());

describe('what a firm allows', () => {
  it('is off by default, page and all, and the rule holds without it', async () => {
    await send(owner, 'get', `/firms/${firm}/privacy`).expect(404);
    await decide('ai', yes(true)).expect(404);
    await expect(aiRun()).rejects.toThrow('firm_ai_not_allowed');
    await setFlag('features.lab_firm_privacy', true);
  });

  it('starts with nothing allowed and no provider approved', async () => {
    const p = await now();
    expect(p).toMatchObject({
      ai: { allowed: false, decided_at: null, decided_by: null },
      support: { allowed: false },
      ai_providers: [],
      ai_text_days: 30,
      last_export: null,
      deletion: null,
    });
  });

  it('is two separate answers of an owner, and training is not one of them', async () => {
    expect(FirmPrivacy.parse((await decide('ai', yes(true)).expect(200)).body)).toMatchObject({
      ai: { allowed: true, decided_by: 'Asha' },
      support: { allowed: false, decided_at: null },
    });
    for (const purpose of ['training', 'measurement', 'service'])
      expect(code((await decide(purpose, yes(true)).expect(404)).body)).toBe('NOT_FOUND');
    await decide('ai', { ...yes(true), training: true }).expect(400);
    await decide('ai', { allowed: true, wording_version: 'older words' }).expect(400);
    await decide('ai', yes(false), manager).expect(403);
    await decide('ai', yes(false), rival).expect(404);
    await expect(
      h.db.sql`INSERT INTO firm_permissions (firm_id, purpose, allowed, wording_version)
               VALUES (${firm}, 'training', true, 'x')`,
    ).rejects.toThrow(/firm_permissions_purpose_ck/);
  });

  it('counts at once, both ways, and every AI request names the answer it rests on', async () => {
    const [run] = await aiRun();
    const [answer] = await h.db.sql`SELECT id FROM firm_permissions WHERE firm_id = ${firm}`;
    expect(run!.permission_id).toBe(answer!.id);
    await decide('ai', yes(false)).expect(200);
    await expect(aiRun()).rejects.toThrow('firm_ai_not_allowed');
    expect((await now()).ai).toMatchObject({ allowed: false, decided_by: 'Asha' });
  });
});

describe("a copy of the firm's data", () => {
  it('is asked for by an owner, one at a time, and is not built in the request', async () => {
    await send(manager, 'post', `/firms/${firm}/data-exports`).expect(403);
    const res = await send(owner, 'post', `/firms/${firm}/data-exports`).expect(202);
    const one = FirmDataExport.parse(res.body);
    expect(one).toMatchObject({ status: 'queued', url: null, expires_at: null });
    const two = FirmDataExport.parse(
      (await send(owner, 'post', `/firms/${firm}/data-exports`).expect(202)).body,
    );
    expect(two.id).toBe(one.id);
    expect((await now()).last_export?.id).toBe(one.id);
  });

  it('gives a short link to an owner only, and none after its days', async () => {
    const { last_export } = await now();
    const at = `/firms/${firm}/data-exports/${last_export!.id}`;
    await h.db.sql`
      UPDATE firm_exports SET status = 'ready', storage_key = ${`exports/firm-data/${firm}/x.zip`},
             byte_size = 10, finished_at = now(), expires_at = now() + interval '3 days'`;
    const ready = FirmDataExport.parse((await send(owner, 'get', at).expect(200)).body);
    expect(ready.url).toContain(firm);
    // The page itself never carries the link.
    expect((await now()).last_export).toMatchObject({ status: 'ready', url: null });
    await send(manager, 'get', at).expect(403);
    await send(rival, 'get', at).expect(404);
    await h.db.sql`UPDATE firm_exports SET expires_at = now() - interval '1 minute'`;
    expect((await send(owner, 'get', at).expect(200)).body).toMatchObject({
      status: 'expired',
      url: null,
    });
  });
});

describe('deletion', () => {
  it('shows first what it takes, needs the name typed, waits, and can be taken back', async () => {
    const p = FirmDeletionPreview.parse(
      (await send(owner, 'get', `/firms/${firm}/deletion`).expect(200)).body,
    );
    expect(p).toMatchObject({ firm_name: NAME, wait_days: 14, people: 2, backup_days: null });
    expect(p.counts.length).toBeGreaterThan(3);
    await send(owner, 'post', `/firms/${firm}/deletion`, { firm_name: 'Quiet' }).expect(400);
    await send(manager, 'post', `/firms/${firm}/deletion`, { firm_name: NAME }).expect(403);
    await send(owner, 'delete', `/firms/${firm}/deletion`).expect(404);
    const asked = FirmPrivacy.parse(
      (await send(owner, 'post', `/firms/${firm}/deletion`, { firm_name: NAME }).expect(202)).body,
    );
    const wait = Date.parse(asked.deletion!.execute_after) - Date.now();
    expect(Math.round(wait / 86_400_000)).toBe(14);
    await send(owner, 'post', `/firms/${firm}/deletion`, { firm_name: NAME }).expect(409);
    const back = await send(owner, 'delete', `/firms/${firm}/deletion`).expect(200);
    expect(FirmPrivacy.parse(back.body).deletion).toBeNull();
  });

  it('leaves its report to the person who asked, and to nobody else', async () => {
    const report = { counts: [{ what: 'Jobs', rows: 3 }], files_marked: 2, backups_gone_on: null };
    const [row] = await h.db.sql<{ id: string }[]>`
      INSERT INTO firm_deletions (firm_id, requested_by_user_id, status, execute_after, completed_at, report)
      VALUES (gen_random_uuid(), ${owner.userId}, 'done', now(), now(), ${JSON.stringify(report)}::jsonb)
      RETURNING id`;
    const at = `/firm-deletions/${row!.id}`;
    expect(FirmDeletionReport.parse((await send(owner, 'get', at).expect(200)).body)).toMatchObject(
      report,
    );
    await send(manager, 'get', at).expect(404);
    await send(rival, 'get', at).expect(404);
  });
});

describe('who did what', () => {
  it('is a list for the owner in plain words, newest first', async () => {
    const list = FirmAccessHistory.parse(
      (await send(owner, 'get', `/firms/${firm}/access-history`).expect(200)).body,
    ).data;
    expect(list.map((e) => e.what)).toEqual([
      "cancelled the firm's deletion",
      "asked for the firm's deletion",
      "opened the link to the copy of the firm's data",
      "asked for a copy of the firm's data",
      "took back Tatva AI for the firm's work",
      "allowed Tatva AI for the firm's work",
      'joined the firm',
      'invited someone',
      'started the firm',
    ]);
    expect(new Set(list.map((e) => e.who))).toEqual(new Set(['Asha', 'Mohan']));
    await send(manager, 'get', `/firms/${firm}/access-history`).expect(403);
    await send(rival, 'get', `/firms/${firm}/access-history`).expect(404);
  });
});
