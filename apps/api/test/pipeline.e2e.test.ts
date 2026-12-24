import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import { Pipeline, PipelineLead, ProMetrics } from '@tatva/contracts';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { CONV, conversationKit } from './conversations';
import { createHarness, type Harness } from './harness';
import { bearer } from './member';
import { setWebSignin, WEB_ORIGIN, webGet, webSignIn, webWrite } from './web-member';

/**
 * HZ-10: the professional's pipeline and metrics. The stage follows facts (a reply moves New to
 * Contacted), a hand move stands, an accepted job is always Won, a note is private, another
 * professional cannot touch the lead, and a median is hidden below 10 requests. TEST FIXTURES only.
 */
let h: Harness;
let k: ReturnType<typeof conversationKit>;
let pro: { token: string; userId: string; proId: string };
let other: { token: string; userId: string; proId: string };
let ho: { token: string; userId: string };
let convId: string;
const setFlag = (key: string, enabled: boolean) =>
  h.db
    .sql`INSERT INTO settings (key, value, description) VALUES (${key}, ${JSON.stringify({ enabled })}::jsonb, 'test')
             ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`;
const get = (token: string, path: string) =>
  request(k.server()).get(`/api/v1/professionals/me${path}`).set(bearer(token));
const patchStage = (token: string, id: string, stage: string) =>
  request(k.server())
    .patch(`/api/v1/professionals/me/conversations/${id}/stage`)
    .set(bearer(token))
    .send({ stage });
const putNote = (token: string, id: string, body: string | null) =>
  request(k.server())
    .put(`/api/v1/professionals/me/conversations/${id}/note`)
    .set(bearer(token))
    .send({ body });
const lead = async () =>
  Pipeline.parse((await get(pro.token, '/pipeline').expect(200)).body).leads.find(
    (l) => l.conversation_id === convId,
  )!;

beforeAll(async () => {
  // Logs on, so the private-note test reads real log lines.
  vi.stubEnv('TEST_LOG_LEVEL', 'debug');
  h = await createHarness({ valkeyDb: 11 });
  vi.unstubAllEnvs();
  k = conversationKit(h, '9882');
  pro = await k.verifiedPro('Meera Shah');
  other = await k.verifiedPro('Nikhil Rao');
  ho = await k.homeowner('Asha Rao', 'homeowner');
  await setFlag('features.mvx_pro_pipeline', true);
  convId = (await k.enquire(ho.token, pro.proId)).conversation.id;
});
afterAll(async () => {
  await h?.close();
});

describe('pipeline', () => {
  it('is 404 while the switch is off, and for a homeowner', async () => {
    await setFlag('features.mvx_pro_pipeline', false);
    expect((await get(pro.token, '/pipeline')).status).toBe(404);
    await setFlag('features.mvx_pro_pipeline', true);
    expect((await get(ho.token, '/pipeline')).status).toBeGreaterThanOrEqual(400);
  });

  it('starts a new enquiry in New and moves it to Contacted by the first reply', async () => {
    const first = await lead();
    expect(first).toMatchObject({
      stage: 'new',
      manual: false,
      homeowner_first_name: 'Asha',
      note: null,
    });
    await request(k.server())
      .post(`${CONV}/${convId}/messages`)
      .set(bearer(pro.token))
      .send({ body: 'Happy to help. When can we talk?', client_msg_id: randomUUID() })
      .expect(201);
    expect((await lead()).stage).toBe('contacted');
  });

  it('counts leads per stage, every stage present', async () => {
    const p = Pipeline.parse((await get(pro.token, '/pipeline').expect(200)).body);
    expect(Object.keys(p.counts).sort()).toEqual(
      ['contacted', 'lost', 'negotiating', 'new', 'quote_sent', 'site_visit', 'won'].sort(),
    );
    expect(p.counts.contacted).toBe(1);
  });

  it('lets the professional move it by hand and records the move', async () => {
    const moved = PipelineLead.parse(
      (await patchStage(pro.token, convId, 'site_visit').expect(200)).body,
    );
    expect(moved).toMatchObject({ stage: 'site_visit', manual: true });
    // The reply's own move is recorded first, as the system's; then the hand move.
    const events = await h.db.sql<{ from_stage: string; to_stage: string; actor: string }[]>`
      SELECT from_stage, to_stage, actor FROM lead_stage_events
       WHERE conversation_id = ${convId} ORDER BY created_at`;
    expect(events).toEqual([
      { from_stage: 'new', to_stage: 'contacted', actor: 'system' },
      { from_stage: 'contacted', to_stage: 'site_visit', actor: 'professional' },
    ]);
    expect((await patchStage(pro.token, convId, 'nonsense')).status).toBe(400);
  });

  it('keeps a private note, and another professional cannot reach the lead', async () => {
    const noted = PipelineLead.parse(
      (await putNote(pro.token, convId, 'Call after Diwali').expect(200)).body,
    );
    expect(noted.note).toBe('Call after Diwali');
    expect((await putNote(pro.token, convId, 'x'.repeat(501))).status).toBe(400);
    expect((await patchStage(other.token, convId, 'won')).status).toBe(404);
    expect((await putNote(other.token, convId, 'mine')).status).toBe(404);
    const theirs = Pipeline.parse((await get(other.token, '/pipeline').expect(200)).body);
    expect(theirs.leads).toHaveLength(0);
    await putNote(pro.token, convId, null).expect(200);
    expect((await lead()).note).toBeNull();
  });

  it('says Reply due only after 24 hours with no reply', async () => {
    const c2 = (await k.enquire((await k.homeowner('Ravi Kumar', 'homeowner')).token, pro.proId))
      .conversation.id;
    const find = async () =>
      Pipeline.parse((await get(pro.token, '/pipeline').expect(200)).body).leads.find(
        (l) => l.conversation_id === c2,
      )!;
    expect((await find()).reply_due).toBe(false);
    await h.db
      .sql`UPDATE conversations SET created_at = now() - interval '2 days' WHERE id = ${c2}`;
    expect((await find()).reply_due).toBe(true);
    // Unanswered leads come first.
    const p = Pipeline.parse((await get(pro.token, '/pipeline').expect(200)).body);
    expect(p.leads[0]!.conversation_id).toBe(c2);
    expect(p.reply_due).toBe(1);
  });

  it('an accepted job is always Won and cannot be moved away', async () => {
    const [prj] = await h.db.sql<{ id: string }[]>`
      INSERT INTO projects (conversation_id, homeowner_user_id, professional_id, title, status,
                            accepted_estimate_version, accepted_at, created_by_user_id)
      VALUES (${convId}, ${ho.userId}, ${pro.proId}, 'Kitchen', 'active', 1, now(), ${pro.userId})
      RETURNING id`;
    expect(prj).toBeTruthy();
    expect((await lead()).stage).toBe('won');
    expect((await patchStage(pro.token, convId, 'lost')).status).toBe(409);
  });

  it('hides the median and the rate below 10 requests, and counts what it can', async () => {
    const m = ProMetrics.parse((await get(pro.token, '/metrics').expect(200)).body);
    expect(m.median_first_reply_s).toBeNull();
    expect(m.reply_rate_percent).toBeNull();
    expect(m.requests_received_30d).toBeGreaterThanOrEqual(2);
    expect(m.jobs_won_90d).toBe(1);
    expect(m.note).toMatch(/replying sooner/);
    // QA-08: the figures are the caller's own; a homeowner has none to read.
    expect((await get(ho.token, '/metrics')).status).toBeGreaterThanOrEqual(400);
    const theirs = ProMetrics.parse((await get(other.token, '/metrics').expect(200)).body);
    expect(theirs.jobs_won_90d).toBe(0);
  });
});

describe('pipeline: privacy, blocks and newer facts', () => {
  const NOTE = 'sentinel-note-7f3a91';
  let client: { token: string; userId: string };
  let cid: string;
  const list = async () => Pipeline.parse((await get(pro.token, '/pipeline').expect(200)).body);
  const find = async (id: string) => (await list()).leads.find((l) => l.conversation_id === id);
  const send = (token: string, id: string, body: string) =>
    request(k.server())
      .post(`${CONV}/${id}/messages`)
      .set(bearer(token))
      .send({ body, client_msg_id: randomUUID() })
      .expect(201);

  beforeAll(async () => {
    client = await k.homeowner('Divya Nair', 'homeowner');
    cid = (await k.enquire(client.token, pro.proId)).conversation.id;
  });

  it('keeps the note out of everything the client can read, the notices, records and logs', async () => {
    const lines: string[] = [];
    const sinks = [vi.spyOn(fs, 'write'), vi.spyOn(fs, 'writeSync')];
    try {
      await putNote(pro.token, cid, NOTE).expect(200);
      await patchStage(pro.token, cid, 'negotiating').expect(200);
      await send(pro.token, cid, 'See you then.');
      // A refused write must not echo the note back or log it.
      const refused = await putNote(pro.token, cid, `${NOTE}${'x'.repeat(500)}`);
      expect(refused.status).toBe(400);
      expect(JSON.stringify(refused.body)).not.toContain(NOTE);
      for (const sink of sinks)
        for (const call of sink.mock.calls as unknown[][]) lines.push(String(call[1]));
    } finally {
      for (const sink of sinks) sink.mockRestore();
    }
    expect(lines.join('')).toContain('"route"');
    expect(lines.join('')).not.toContain(NOTE);

    for (const path of [
      `${CONV}/${cid}`,
      `${CONV}/${cid}/messages`,
      CONV,
      '/api/v1/notifications',
      '/api/v1/me',
    ]) {
      const res = await request(k.server()).get(path).set(bearer(client.token));
      expect(res.status, path).toBe(200);
      expect(JSON.stringify(res.body), path).not.toContain(NOTE);
    }
    expect((await get(client.token, '/pipeline')).status).toBeGreaterThanOrEqual(400);
    for (const table of ['notifications', 'audit_log', 'messages', 'analytics_events']) {
      const [n] = await h.db.sql<{ n: number }[]>`
        SELECT count(*)::int AS n FROM ${h.db.sql(table)} t
         WHERE row_to_json(t)::text LIKE ${`%${NOTE}%`}`;
      expect(n!.n, table).toBe(0);
    }
    const [g] = await h.db.sql<{ admin: boolean }[]>`
      SELECT has_table_privilege('tatva_admin', 'lead_notes', 'SELECT') AS admin`;
    expect(g!.admin).toBe(false);
  });

  it('gives way to a newer estimate, and says Reply due again when the client writes back', async () => {
    await patchStage(pro.token, cid, 'site_visit').expect(200);
    expect((await find(cid))!.reply_due).toBe(false);
    await send(client.token, cid, 'Can you come on Friday?');
    await h.db.sql`UPDATE messages SET created_at = now() - interval '26 hours'
                    WHERE conversation_id = ${cid} AND sender_user_id = ${client.userId}
                      AND body = 'Can you come on Friday?'`;
    await h.db.sql`UPDATE messages SET created_at = now() - interval '27 hours'
                    WHERE conversation_id = ${cid} AND sender_user_id = ${pro.userId}`;
    await h.db
      .sql`UPDATE conversations SET first_reply_at = now() - interval '27 hours' WHERE id = ${cid}`;
    expect((await find(cid))!.reply_due).toBe(true);

    await h.db
      .sql`UPDATE lead_pipeline SET changed_at = now() - interval '1 hour' WHERE conversation_id = ${cid}`;
    const [prj] = await h.db.sql<{ id: string }[]>`
      INSERT INTO projects (conversation_id, homeowner_user_id, professional_id, title, status,
                            created_by_user_id)
      VALUES (${cid}, ${client.userId}, ${pro.proId}, 'Study', 'proposed', ${pro.userId})
      RETURNING id`;
    await h.db.sql`
      INSERT INTO project_estimates (project_id, version, sent_at, total_paise)
      VALUES (${prj!.id}, 1, now(), 100000)`;
    expect(await find(cid)).toMatchObject({ stage: 'quote_sent', manual: false });
  });

  it('says why a lead is Lost', async () => {
    const other2 = await k.homeowner('Imran Ali', 'homeowner');
    const id = (await k.enquire(other2.token, pro.proId)).conversation.id;
    await request(k.server())
      .post(`${CONV}/${id}/decline`)
      .set(bearer(pro.token))
      .send({ reason_code: 'fully_booked' })
      .expect(200);
    expect(await find(id)).toMatchObject({
      stage: 'lost',
      lost_reason: 'Fully booked right now',
      reply_due: false,
    });
  });

  it('judges the reply rate only on requests that are answered or past 48 hours', async () => {
    const m = ProMetrics.parse((await get(pro.token, '/metrics').expect(200)).body);
    expect(m.reply_rate_sample).toBeLessThan(m.requests_received_30d);
  });

  it('is scoped to the signed-in professional, whatever they ask for', async () => {
    expect((await list()).leads.length).toBeGreaterThan(0);
    const theirs = Pipeline.parse((await get(other.token, '/pipeline').expect(200)).body);
    expect(theirs.leads).toHaveLength(0);
    expect(Object.values(theirs.counts).every((n) => n === 0)).toBe(true);
    const m = ProMetrics.parse((await get(other.token, '/metrics').expect(200)).body);
    expect(m).toMatchObject({ reply_sample: 0, requests_received_30d: 0, jobs_won_90d: 0 });
    expect((await patchStage(other.token, cid, 'lost')).status).toBe(404);
    expect((await putNote(other.token, cid, null)).status).toBe(404);
  });

  it('reads and writes with the web session cookie; a write needs the CSRF header', async () => {
    await setWebSignin(h, true);
    const [u] = await h.db.sql<
      { phone: string }[]
    >`SELECT phone FROM users WHERE id = ${pro.userId}`;
    const web = await webSignIn(h, u!.phone.slice(3));
    const base = '/api/v1/professionals/me';
    expect((await webGet(h, web, `${base}/pipeline`)).status).toBe(200);
    expect((await webGet(h, web, `${base}/metrics`)).status).toBe(200);
    for (const [method, path] of [
      ['put', `${base}/conversations/${cid}/note`],
      ['patch', `${base}/conversations/${cid}/stage`],
    ] as const) {
      const agent = request(k.server());
      const forged = await agent[method](path)
        .set('Origin', WEB_ORIGIN)
        .set('Cookie', web.cookie)
        .send(method === 'put' ? { body: 'forged' } : { stage: 'lost' });
      expect(forged.status, path).toBe(403);
    }
    expect(
      (await webWrite(h, web, 'put', `${base}/conversations/${cid}/note`).send({ body: NOTE }))
        .status,
    ).toBe(200);
    expect(
      (
        await webWrite(h, web, 'patch', `${base}/conversations/${cid}/stage`).send({
          stage: 'negotiating',
        })
      ).status,
    ).toBe(200);
  });

  it('counts no review request for a blocked client', async () => {
    const flag = (on: boolean) =>
      h.db.sql`UPDATE settings SET value = ${JSON.stringify({
        overrides: on ? { mvx_reviews: true } : {},
      })}::jsonb WHERE key = 'features.flags'`;
    await flag(true);
    const other = await k.homeowner('Review Client', 'homeowner');
    const chat = (await k.enquire(other.token, pro.proId)).conversation.id;
    const before = (await list()).review_requests_due;
    await h.db.sql`
      INSERT INTO projects (conversation_id, homeowner_user_id, professional_id, title, status,
                            accepted_estimate_version, accepted_at, handover_requested_at,
                            created_by_user_id)
      VALUES (${chat}, ${other.userId}, ${pro.proId}, 'Kitchen', 'handover', 1, now(), now(),
              ${pro.userId})`;
    const due = async () => (await list()).review_requests_due;
    expect(await due()).toBe(before + 1);
    for (const [a, b] of [
      [other.userId, pro.userId],
      [pro.userId, other.userId],
    ] as const) {
      await h.db.sql`INSERT INTO blocks (blocker_user_id, blocked_user_id) VALUES (${a}, ${b})`;
      expect(await due()).toBe(before);
      await h.db.sql`DELETE FROM blocks WHERE blocker_user_id = ${a}`;
    }
    await flag(false);
  });

  it('counts no review request for a client whose account is going or gone', async () => {
    const setReviews = (on: boolean) =>
      h.db.sql`UPDATE settings SET value = ${JSON.stringify({
        overrides: on ? { mvx_reviews: true } : {},
      })}::jsonb WHERE key = 'features.flags'`;
    await setReviews(true);
    const gone = await k.homeowner('Erased Client', 'homeowner');
    const chat = (await k.enquire(gone.token, pro.proId)).conversation.id;
    const due = async () => (await list()).review_requests_due;
    const before = await due();
    await h.db.sql`
      INSERT INTO projects (conversation_id, homeowner_user_id, professional_id, title, status,
                            accepted_estimate_version, accepted_at, handover_requested_at,
                            created_by_user_id)
      VALUES (${chat}, ${gone.userId}, ${pro.proId}, 'Bath', 'handover', 1, now(), now(),
              ${pro.userId})`;
    expect(await due()).toBe(before + 1);
    // No block is involved: the account's own state is the only thing that changes.
    await h.db.sql`UPDATE users SET deleted_at = now() WHERE id = ${gone.userId}`;
    expect(await due()).toBe(before);
    await h.db.sql`UPDATE users SET deleted_at = NULL WHERE id = ${gone.userId}`;
    expect(await due()).toBe(before + 1);
    await h.db.sql`UPDATE users SET status = 'deleted', deleted_at = now(), phone = NULL,
                          name = NULL, email = NULL WHERE id = ${gone.userId}`;
    expect(await due()).toBe(before);
    await setReviews(false);
  });

  it('drops a blocked pair from the list and every write, in either direction', async () => {
    for (const [a, b] of [
      [client.userId, pro.userId],
      [pro.userId, client.userId],
    ] as const) {
      await h.db.sql`INSERT INTO blocks (blocker_user_id, blocked_user_id) VALUES (${a}, ${b})`;
      expect(await find(cid)).toBeUndefined();
      expect((await patchStage(pro.token, cid, 'won')).status).toBe(404);
      expect((await putNote(pro.token, cid, 'x')).status).toBe(404);
      await h.db.sql`DELETE FROM blocks WHERE blocker_user_id = ${a}`;
    }
  });
});

/**
 * AC-5 asks for the pipeline to load within 1.5 s with 100 conversations. This records the API's
 * share on whatever machine runs it (the figure is printed); it is not a measurement of a screen
 * on a phone or in a browser, and the bound is deliberately loose for shared runners.
 */
describe('pipeline: 100 conversations', () => {
  it('answers with all 100 and records how long it took', async () => {
    const big = await k.verifiedPro('Fixture Hundred');
    await h.db.sql`
      WITH clients AS (
        INSERT INTO users (phone, name, status, active_role)
        SELECT '+9198829' || lpad(n::text, 5, '0'), 'Fixture ' || n, 'active', 'homeowner'
          FROM generate_series(1, 100) n
        RETURNING id)
      INSERT INTO conversations (homeowner_user_id, professional_id, status)
      SELECT id, ${big.proId}, 'new' FROM clients`;
    const times: number[] = [];
    for (let i = 0; i < 5; i += 1) {
      const from = performance.now();
      const res = await get(big.token, '/pipeline').expect(200);
      times.push(performance.now() - from);
      expect(Pipeline.parse(res.body).leads).toHaveLength(100);
    }
    const median = [...times].sort((a, b) => a - b)[2]!;
    process.stdout.write(
      `AC-5 API: GET /pipeline with 100 leads, median of 5: ${median.toFixed(0)} ms\n`,
    );
    expect(median).toBeLessThan(5_000);
  });
});
