import { randomUUID } from 'node:crypto';
import { ConsultationCreated, ConsultationRequest, MessageList } from '@tatva/contracts';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CONV, conversationKit, errorOf } from './conversations';
import { createHarness, type Harness } from './harness';
import { bearer } from './member';

/**
 * HZ-09: a structured consultation request on the first message. The message stays plain text; the
 * facts are kept for the professional; the professional never sees the homeowner's project id;
 * sending twice with the same key returns the same request; five a day; the professional accepts a
 * window or proposes another, as plain messages. TEST FIXTURES only.
 */
let h: Harness;
let k: ReturnType<typeof conversationKit>;
let pro: { token: string; userId: string; proId: string };
let pro2: { token: string; userId: string; proId: string };
let ho: { token: string; userId: string };
let projectId: string;
const setFlag = (key: string, enabled: boolean) =>
  h.db
    .sql`INSERT INTO settings (key, value, description) VALUES (${key}, ${JSON.stringify({ enabled })}::jsonb, 'test')
             ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`;
const dayFromNow = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
const body = (professional_id: string, over: object = {}) => ({
  professional_id,
  room_type: 'kitchen',
  area_sqft: 120,
  budget_band: '5_to_15l',
  timeline: 'within_1_month',
  pincode: '122011',
  mode: 'video_call',
  windows: [
    { date: dayFromNow(2), part: 'morning' },
    { date: dayFromNow(3), part: 'evening' },
  ],
  message: 'We want an L-shaped kitchen.',
  client_msg_id: randomUUID(),
  ...over,
});
const send = (token: string, b: object, key: string = randomUUID()) =>
  request(k.server())
    .post(`${CONV}/consultation`)
    .set(bearer(token))
    .set('Idempotency-Key', key)
    .send(b);

beforeAll(async () => {
  h = await createHarness({ valkeyDb: 10 });
  k = conversationKit(h, '9881');
  pro = await k.verifiedPro('Meera Shah');
  pro2 = await k.verifiedPro('Nikhil Rao');
  ho = await k.homeowner('Asha Rao', 'homeowner');
  // Home projects sit behind the plan studio switch (home-projects.e2e.test.ts).
  await setFlag('features.plan_studio', true);
  await setFlag('features.mvx_consultation', true);
  projectId = (
    await request(k.server())
      .post('/api/v1/home-projects')
      .set(bearer(ho.token))
      .send({ name: 'Our flat' })
      .expect(201)
  ).body.id;
});
afterAll(async () => {
  await h?.close();
});

describe('consultation request', () => {
  it('is 404 while the switch is off', async () => {
    await setFlag('features.mvx_consultation', false);
    expect((await send(ho.token, body(pro.proId))).status).toBe(404);
    await setFlag('features.mvx_consultation', true);
  });

  it('creates the conversation, a plain-text first message and the structured request', async () => {
    const res = await send(ho.token, body(pro.proId, { home_project_id: projectId })).expect(201);
    const c = ConsultationCreated.parse(res.body);
    expect(c.consultation).toMatchObject({
      room_type: 'kitchen',
      area_sqft: 120,
      budget_band: '5_to_15l',
      mode: 'video_call',
      status: 'requested',
      home_project_id: projectId,
    });
    expect(c.message.body).toContain('Consultation request: kitchen, about 120 sq ft.');
    expect(c.message.body).toContain('We want an L-shaped kitchen.');
  });

  it('keeps the homeowner project id away from the professional', async () => {
    const [conv] = await h.db.sql<{ id: string }[]>`
      SELECT id FROM conversations WHERE professional_id = ${pro.proId}`;
    const seen = ConsultationRequest.parse(
      (
        await request(k.server())
          .get(`${CONV}/${conv!.id}/consultation`)
          .set(bearer(pro.token))
          .expect(200)
      ).body,
    );
    expect(seen.home_project_id).toBeNull();
    expect(seen.windows).toHaveLength(2);
    const mine = ConsultationRequest.parse(
      (
        await request(k.server())
          .get(`${CONV}/${conv!.id}/consultation`)
          .set(bearer(ho.token))
          .expect(200)
      ).body,
    );
    expect(mine.home_project_id).toBe(projectId);
  });

  it('returns the same request for the same key (sent twice)', async () => {
    const key = randomUUID();
    const b = body(pro2.proId);
    const first = ConsultationCreated.parse((await send(ho.token, b, key).expect(201)).body);
    const again = await send(ho.token, b, key);
    expect(again.status).toBe(201);
    expect(ConsultationCreated.parse(again.body).consultation.id).toBe(first.consultation.id);
    const [n] = await h.db.sql<{ n: number }[]>`
      SELECT count(*)::int AS n FROM consultation_requests WHERE conversation_id = ${first.conversation.id}`;
    expect(n!.n).toBe(1);
  });

  it('refuses a past window, a bad band, and a project that is not the member own', async () => {
    const past = await send(
      ho.token,
      body(pro.proId, { windows: [{ date: '2020-01-01', part: 'morning' }] }),
    );
    expect(past.status).toBe(400);
    expect((await send(ho.token, body(pro.proId, { budget_band: 'rich' }))).status).toBe(400);
    const stranger = await k.homeowner('Stranger Person', 'homeowner');
    const nope = await send(stranger.token, body(pro.proId, { home_project_id: projectId }));
    expect(nope.status).toBe(404);
  });

  it('lets the professional accept a window or propose another, as plain messages', async () => {
    const [conv] = await h.db.sql<{ id: string }[]>`
      SELECT id FROM conversations WHERE professional_id = ${pro.proId}`;
    const respond = (token: string, b: object) =>
      request(k.server())
        .post(`${CONV}/${conv!.id}/consultation/respond`)
        .set(bearer(token))
        .send(b);
    // The homeowner cannot answer their own request.
    expect(
      (await respond(ho.token, { action: 'accept', window_index: 0 })).status,
    ).toBeGreaterThanOrEqual(400);
    expect((await respond(pro.token, { action: 'accept', window_index: 2 })).status).toBe(400);
    const done = ConsultationRequest.parse(
      (await respond(pro.token, { action: 'accept', window_index: 1 }).expect(200)).body,
    );
    expect(done.status).toBe('accepted');
    expect(done.accepted_window).toMatchObject({ part: 'evening' });
    const msgs = MessageList.parse(
      (
        await request(k.server())
          .get(`${CONV}/${conv!.id}/messages`)
          .set(bearer(ho.token))
          .expect(200)
      ).body,
    );
    expect(msgs.data.some((m) => m.body?.startsWith('I can do'))).toBe(true);
    // Answered once.
    expect(
      (
        await respond(pro.token, {
          action: 'propose',
          window: { date: dayFromNow(5), part: 'morning' },
        })
      ).status,
    ).toBe(400);
  });

  it('refuses the sixth new request in a day', async () => {
    await h.db.sql`DELETE FROM consultation_requests WHERE requested_by_user_id = ${ho.userId}`;
    const [conv] = await h.db.sql<{ id: string }[]>`
      SELECT id FROM conversations WHERE homeowner_user_id = ${ho.userId} LIMIT 1`;
    for (let i = 0; i < 5; i += 1) {
      const messageId = await k.insertMessage(conv!.id, ho.userId, `Earlier request ${i}`);
      await h.db.sql`INSERT INTO consultation_requests
          (conversation_id, message_id, requested_by_user_id, room_type, budget_band, timeline, mode)
        VALUES (${conv!.id}, ${messageId}, ${ho.userId}, 'kitchen', 'under_5l', 'exploring', 'message_first')`;
    }
    const res = await send(ho.token, body(pro2.proId));
    expect(res.status).toBe(429);
    expect(errorOf(res.body).code).toBe('RATE_LIMITED');
  });

  it('counts requests sent together: the limit holds when several arrive at once', async () => {
    await h.db.sql`DELETE FROM consultation_requests WHERE requested_by_user_id = ${ho.userId}`;
    const [conv] = await h.db.sql<{ id: string }[]>`
      SELECT id FROM conversations WHERE homeowner_user_id = ${ho.userId} LIMIT 1`;
    for (let i = 0; i < 4; i += 1) {
      const messageId = await k.insertMessage(conv!.id, ho.userId, `Earlier request ${i}`);
      await h.db.sql`INSERT INTO consultation_requests
          (conversation_id, message_id, requested_by_user_id, room_type, budget_band, timeline, mode)
        VALUES (${conv!.id}, ${messageId}, ${ho.userId}, 'kitchen', 'under_5l', 'exploring', 'message_first')`;
    }
    const all = await Promise.all([
      send(ho.token, body(pro.proId)),
      send(ho.token, body(pro2.proId)),
      send(ho.token, body(pro.proId)),
    ]);
    expect(all.map((r) => r.status).filter((s) => s === 429)).toHaveLength(2);
  });
});

/** The professional's answer, the decline and staff moderation. A fresh pair for each case. */
describe('answering a consultation request', () => {
  const fresh = async (over: object = {}) => {
    const member = await k.homeowner('Ira Sen', 'homeowner');
    const res = await send(member.token, body(pro.proId, over)).expect(201);
    const c = ConsultationCreated.parse(res.body);
    return { member, id: c.conversation.id, messageId: c.message.id };
  };
  const respond = (token: string, id: string, b: object) =>
    request(k.server()).post(`${CONV}/${id}/consultation/respond`).set(bearer(token)).send(b);
  const read = (token: string, id: string) =>
    request(k.server()).get(`${CONV}/${id}/consultation`).set(bearer(token));

  it('is 404 to everyone outside the conversation, for reading and for answering', async () => {
    const { id } = await fresh();
    const stranger = await k.homeowner('Stranger Two', 'homeowner');
    expect((await read(stranger.token, id)).status).toBe(404);
    expect((await read(pro2.token, id)).status).toBe(404);
    const other = await respond(pro2.token, id, { action: 'accept', window_index: 0 });
    expect(other.status).toBe(404);
  });

  it('answers once when Accept is tapped twice at the same moment', async () => {
    const { member, id } = await fresh();
    const [a, b] = await Promise.all([
      respond(pro.token, id, { action: 'accept', window_index: 0 }),
      respond(pro.token, id, { action: 'accept', window_index: 0 }),
    ]);
    expect([a.status, b.status].sort()).toEqual([200, 400]);
    const msgs = MessageList.parse(
      (
        await request(k.server())
          .get(`${CONV}/${id}/messages`)
          .set(bearer(member.token))
          .expect(200)
      ).body,
    );
    expect(msgs.data.filter((m) => m.body?.startsWith('I can do'))).toHaveLength(1);
  });

  it('refuses a day that has gone by, asked for or proposed, and posts nothing', async () => {
    const { id } = await fresh();
    const past = await respond(pro.token, id, {
      action: 'propose',
      window: { date: '2020-01-01', part: 'morning' },
    });
    expect(past.status).toBe(400);
    await h.db.sql`UPDATE consultation_requests
                      SET windows = '[{"date":"2020-01-01","part":"morning"}]'::jsonb
                    WHERE conversation_id = ${id}`;
    const stale = await respond(pro.token, id, { action: 'accept', window_index: 0 });
    expect(stale.status).toBe(400);
    const [n] = await h.db.sql<{ n: number }[]>`
      SELECT count(*)::int AS n FROM messages WHERE conversation_id = ${id}`;
    expect(n!.n).toBe(1);
  });

  it('marks the request declined when the professional declines the enquiry', async () => {
    const { member, id } = await fresh();
    await request(k.server())
      .post(`${CONV}/${id}/decline`)
      .set(bearer(pro.token))
      .send({ reason_code: 'fully_booked' })
      .expect(200);
    const seen = ConsultationRequest.parse((await read(member.token, id).expect(200)).body);
    expect(seen.status).toBe('declined');
  });

  it('does not repeat the words of a message staff have hidden', async () => {
    const { id, messageId } = await fresh();
    await h.db.sql`UPDATE messages SET moderation_hidden_at = now() WHERE id = ${messageId}`;
    const seen = ConsultationRequest.parse((await read(pro.token, id).expect(200)).body);
    expect(seen.message).toBeNull();
    expect(seen.room_type).toBe('kitchen');
  });

  it('shares nothing from the project unless it was ticked, and no contact detail', async () => {
    const own = await k.homeowner('Tara Iyer', 'homeowner');
    const project = await request(k.server())
      .post('/api/v1/home-projects')
      .set(bearer(own.token))
      .send({ name: 'Secret project name' })
      .expect(201);
    const c = ConsultationCreated.parse(
      (await send(own.token, body(pro.proId, { home_project_id: project.body.id })).expect(201))
        .body,
    );
    const [n] = await h.db.sql<{ n: number }[]>`
      SELECT count(*)::int AS n FROM enquiry_project_shares WHERE conversation_id = ${c.conversation.id}`;
    expect(n!.n).toBe(0);
    const facts = JSON.stringify((await read(pro.token, c.conversation.id).expect(200)).body);
    const thread = JSON.stringify(
      (
        await request(k.server())
          .get(`${CONV}/${c.conversation.id}/messages`)
          .set(bearer(pro.token))
          .expect(200)
      ).body,
    );
    const [u] = await h.db.sql<{ phone: string }[]>`
      SELECT phone FROM users WHERE id = ${own.userId}`;
    for (const seen of [facts, thread]) {
      expect(seen).not.toContain(project.body.id);
      expect(seen).not.toContain('Secret project name');
      expect(seen).not.toContain(u!.phone);
    }
  });
});
