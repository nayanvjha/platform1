import { randomUUID } from 'node:crypto';
import { ConsultationCreated, ConsultationRequest, MessageList } from '@tatva/contracts';
import { applyPlanCommand, createBlankPlan, DEFAULT_BRIEF } from '@tatva/design';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CONV, conversationKit, errorOf } from './conversations';
import { createHarness, type Harness } from './harness';
import { bearer } from './member';
import { phonesIn } from './phones-in';
import { setWebSignin, WEB_ORIGIN, webGet, webSignIn, webWrite } from './web-member';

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
const latestId = async (conversationId: string) =>
  (
    await h.db.sql<{ id: string }[]>`
      SELECT id FROM consultation_requests WHERE conversation_id = ${conversationId}
       ORDER BY created_at DESC, id DESC LIMIT 1`
  )[0]!.id;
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

  it('leaves one notification for the professional as it is sent, and one back when answered', async () => {
    const own = await k.homeowner('Notice Client', 'homeowner');
    const notes = (userId: string, conversationId: string) =>
      h.db.sql<{ event_code: string }[]>`
        SELECT event_code FROM notifications
         WHERE user_id = ${userId} AND entity_id = ${conversationId} ORDER BY created_at, id`;
    const key = randomUUID();
    const b = body(pro.proId);
    const c = ConsultationCreated.parse((await send(own.token, b, key).expect(201)).body);
    await send(own.token, b, key).expect(201);
    const id = c.conversation.id;
    expect((await notes(pro.userId, id)).map((n) => n.event_code)).toEqual(['NTF-16']);
    await request(k.server())
      .post(`${CONV}/${id}/consultation/respond`)
      .set(bearer(pro.token))
      .send({ action: 'accept', request_id: c.consultation.id, window_index: 0 })
      .expect(200);
    expect((await notes(own.userId, id)).map((n) => n.event_code)).toEqual(['NTF-17']);
  });

  it('names the listed area in the message and keeps it on the request', async () => {
    const own = await k.homeowner('Area Client', 'homeowner');
    const [area] = await h.db.sql<{ id: string; name: string }[]>`
      SELECT id, name FROM localities WHERE active ORDER BY sort_order, id LIMIT 1`;
    const c = ConsultationCreated.parse(
      (await send(own.token, body(pro.proId, { locality_id: area!.id })).expect(201)).body,
    );
    expect(c.consultation.locality_id).toBe(area!.id);
    expect(c.message.body).toContain(`Area: ${area!.name}. Pincode: 122011.`);
    const bad = body(pro2.proId, { locality_id: randomUUID() });
    expect((await send(own.token, bad)).status).toBe(400);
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

  it('makes one request from two sends at the same moment, in 5 of 5 tries (HZ-09 AC-4)', async () => {
    for (let i = 0; i < 5; i++) {
      const own = await k.homeowner('Double Tap', 'homeowner');
      const key = randomUUID();
      // Built once: a second tap carries the same message id as the first.
      const b = body(pro.proId);
      const both = await Promise.all([send(own.token, b, key), send(own.token, b, key)]);
      // Both taps are answered with the one request, not one with an error.
      expect(
        both.map((r) => r.status),
        `try ${i}`,
      ).toEqual([201, 201]);
      const ids = both.map((r) => ConsultationCreated.parse(r.body).consultation.id);
      expect(ids[0], `try ${i}`).toBe(ids[1]);
      const [n] = await h.db.sql<{ requests: number; messages: number }[]>`
        SELECT (SELECT count(*)::int FROM consultation_requests
                 WHERE requested_by_user_id = ${own.userId}) AS requests,
               (SELECT count(*)::int FROM messages
                 WHERE sender_user_id = ${own.userId}) AS messages`;
      expect(n, `try ${i}`).toEqual({ requests: 1, messages: 1 });
    }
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
    const request_id = await latestId(conv!.id);
    const respond = (token: string, b: object) =>
      request(k.server())
        .post(`${CONV}/${conv!.id}/consultation/respond`)
        .set(bearer(token))
        .send({ request_id, ...b });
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
  /** Answers the latest request, unless the body names another. */
  const respond = async (token: string, id: string, b: object) =>
    request(k.server())
      .post(`${CONV}/${id}/consultation/respond`)
      .set(bearer(token))
      .send({ request_id: await latestId(id), ...b });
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

  const texts = async (id: string) =>
    (
      await h.db.sql<{ n: number }[]>`
        SELECT count(*)::int AS n FROM messages WHERE conversation_id = ${id}`
    )[0]!.n;

  it('answers the request on the screen: 409 when the homeowner has sent a newer one', async () => {
    const { member, id } = await fresh();
    const first = await latestId(id);
    await send(member.token, body(pro.proId, { room_type: 'study' })).expect(200);
    const newer = await latestId(id);
    expect(newer).not.toBe(first);
    const before = await texts(id);
    for (const b of [
      { action: 'accept', window_index: 0 },
      { action: 'propose', window: { date: dayFromNow(5), part: 'morning' } },
    ]) {
      const res = await respond(pro.token, id, { ...b, request_id: first });
      expect(res.status).toBe(409);
      expect(errorOf(res.body)).toMatchObject({
        code: 'INVALID_STATE',
        message: 'They have sent a newer request. Open it and answer that one.',
        details: { reason: 'newer_request' },
      });
    }
    expect(await texts(id)).toBe(before);
    const seen = ConsultationRequest.parse((await read(pro.token, id).expect(200)).body);
    expect(seen).toMatchObject({ id: newer, status: 'requested' });
    const done = await respond(pro.token, id, {
      action: 'accept',
      window_index: 0,
      request_id: newer,
    });
    expect(done.status).toBe(200);
  });

  it('posts one message for the same proposal sent again, and another for a different one', async () => {
    const { id } = await fresh();
    const propose = (part: string) =>
      respond(pro.token, id, { action: 'propose', window: { date: dayFromNow(5), part } });
    const answers = await Promise.all([propose('morning'), propose('morning')]);
    answers.push(await propose('morning'));
    for (const a of answers) {
      expect(a.status).toBe(200);
      expect(ConsultationRequest.parse(a.body).status).toBe('proposed');
    }
    expect(await texts(id)).toBe(2);
    expect((await propose('evening')).status).toBe(200);
    expect(await texts(id)).toBe(3);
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

describe('what the professional can read after a request', () => {
  it('gives no phone number of the homeowner in any read (HZ-09 AC-9)', async () => {
    for (const flag of ['project_spine', 'enquiry_project_share', 'mvx_pro_pipeline'])
      await setFlag(`features.${flag}`, true);
    await setFlag('features.mvx_look_search', true);
    const own = await k.homeowner('Quiet Client', 'homeowner');
    const project = (
      await request(k.server())
        .post('/api/v1/home-projects')
        .set(bearer(own.token))
        .send({ name: 'Quiet flat' })
        .expect(201)
    ).body as { id: string };
    await h.db.sql`UPDATE home_projects SET brief = ${JSON.stringify(DEFAULT_BRIEF)}::jsonb
                    WHERE id = ${project.id}`;
    const image = (await k.kit.published(pro.token, 1, 'Calm kitchen')).images[0]!.id;
    const c = ConsultationCreated.parse(
      (
        await send(
          own.token,
          body(pro.proId, {
            home_project_id: project.id,
            project_share: { project_id: project.id, brief: true, board_ids: [], plan_ids: [] },
            look: { source: 'idea', portfolio_image_id: image },
          }),
        ).expect(201)
      ).body,
    );
    const id = c.conversation.id;
    const [share] = await h.db.sql<{ id: string }[]>`
      SELECT id FROM enquiry_project_shares WHERE conversation_id = ${id}`;
    const [u] = await h.db.sql<{ phone: string }[]>`
      SELECT phone FROM users WHERE id = ${own.userId}`;
    // Each mark is in the answer only when it is about this request, so an empty one cannot pass.
    const reads: [string, string][] = [
      [CONV, id],
      [`${CONV}/${id}`, id],
      [`${CONV}/${id}/consultation`, c.consultation.id],
      [`${CONV}/${id}/messages`, c.message.id],
      [`${CONV}/${id}/project-shares/${share!.id}`, 'Quiet flat'],
      [`${CONV}/${id}/look`, '"source":"idea"'],
      ['/api/v1/professionals/me/pipeline', id],
      ['/api/v1/notifications', id],
    ];
    const scanAllReads = async (when: string) => {
      for (const [path, mark] of reads) {
        const res = await request(k.server()).get(path).set(bearer(pro.token)).expect(200);
        expect(JSON.stringify(res.body), `${when} ${path}`).toContain(mark);
        expect(phonesIn(res.body, [u!.phone]), `${when} ${path}`).toEqual([]);
      }
    };
    await scanAllReads('before the answer');
    const accepted = await request(k.server())
      .post(`${CONV}/${id}/consultation/respond`)
      .set(bearer(pro.token))
      .send({ action: 'accept', request_id: c.consultation.id, window_index: 0 })
      .expect(200);
    expect(ConsultationRequest.parse(accepted.body).status).toBe('accepted');
    expect(phonesIn(accepted.body, [u!.phone]), 'the answer to the accept').toEqual([]);
    await scanAllReads('after the accept');
  });
});

/** FR-2 and FR-3: what the member ticked for their project, and nothing else. */
describe('the project behind the request', () => {
  const setting = (key: string, value: object) =>
    h.db
      .sql`INSERT INTO settings (key, value, description) VALUES (${key}, ${JSON.stringify(value)}::jsonb, 'test')
             ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`;
  const member = async (name: string) => {
    const own = await k.homeowner(name, 'homeowner');
    const project = await request(k.server())
      .post('/api/v1/home-projects')
      .set(bearer(own.token))
      .send({ name: 'Our flat' })
      .expect(201);
    return { ...own, project: (project.body as { id: string }).id };
  };
  const file = async (owner: string, purpose: 'ai_input' | 'ai_output', status: string) => {
    const key = `files/${randomUUID()}`;
    const variants = { original: `${key}/o.jpg`, display: `${key}/d.jpg`, thumb: `${key}/t.jpg` };
    const [row] = await h.db.sql<{ id: string }[]>`
      INSERT INTO files (owner_user_id, purpose, visibility, storage_key, mime, size_bytes, scan_status,
                         exif_stripped, moderation_status, variants, source_kind)
      VALUES (${owner}, ${purpose}, 'private', ${key}, 'image/jpeg', 10, 'clean', true,
              ${status}::moderation_status, ${JSON.stringify(variants)}::jsonb,
              ${purpose === 'ai_output' ? 'ai_output' : 'user_upload'})
      RETURNING id`;
    return row!.id;
  };
  /** A room design with the photo (v1) and a Tatva AI version (v2), both on the home project. */
  const concept = async (userId: string, project: string, title: string, status = 'approved') => {
    const [p] = await h.db.sql<{ id: string }[]>`
      INSERT INTO design_projects (owner_user_id, title, room_type)
      VALUES (${userId}, ${title}, 'study') RETURNING id`;
    const photo = await file(userId, 'ai_input', 'pending');
    const made = await file(userId, 'ai_output', status);
    const version = async (number: number, ai: boolean) => {
      const [v] = await h.db.sql<{ id: string }[]>`
        INSERT INTO redesign_versions (project_id, user_id, number, kind, file_id, original_file_id, made_with_ai)
        VALUES (${p!.id}, ${userId}, ${number}, ${ai ? 'ai_redesign' : 'original'}, ${ai ? made : photo},
                ${photo}, ${ai}) RETURNING id`;
      await h.db.sql`
        INSERT INTO project_assets (project_id, kind, redesign_version_id, title, source_kind, made_with_ai, added_by)
        VALUES (${project}, 'redesign_version', ${v!.id}, ${title}, 'studio', ${ai}, ${userId})`;
      return v!.id;
    };
    return { photo: await version(1, false), made: await version(2, true) };
  };
  const brief = async (project: string) => {
    const [row] = await h.db.sql<{ request_brief: unknown }[]>`
      SELECT request_brief FROM home_projects WHERE id = ${project}`;
    return row!.request_brief;
  };

  beforeAll(async () => {
    // Sharing from a project needs the project spine.
    await setFlag('features.project_spine', true);
    await setFlag('features.enquiry_project_share', true);
    await setting('features.ai', { enabled: true });
    await setting('features.flags', { overrides: {} });
    await setting('ai.capabilities', {
      room_analysis: true,
      design_brief: false,
      room_redesign: true,
      moodboard: false,
    });
  });

  it('changes the project only with "Update my project too", and keeps what was left empty', async () => {
    const m = await member('Anil Mehta');
    await send(m.token, body(pro.proId, { home_project_id: m.project })).expect(201);
    expect(await brief(m.project)).toBeNull();
    const update = { home_project_id: m.project, update_project: true };
    await send(m.token, body(pro.proId, update)).expect(200);
    expect(await brief(m.project)).toEqual({
      room_focus: 'kitchen',
      budget_band: '5_to_15l',
      timeline: 'within_1_month',
      area_sqft: 120,
      pincode: '122011',
    });
    await send(
      m.token,
      body(pro.proId, {
        ...update,
        budget_band: '15_to_40l',
        area_sqft: undefined,
        pincode: undefined,
      }),
    ).expect(200);
    expect(await brief(m.project)).toMatchObject({ budget_band: '15_to_40l', area_sqft: 120 });
    // The project read keeps its shape: installed apps parse it strictly.
    const read = await request(k.server())
      .get(`/api/v1/home-projects/${m.project}`)
      .set(bearer(m.token))
      .expect(200);
    expect(read.body).not.toHaveProperty('request_brief');
  });

  it('keeps every other key of the project request brief', async () => {
    const m = await member('Leela Bose');
    await h.db
      .sql`UPDATE home_projects SET request_brief = '{"intent":"renovate","pincode":"560001"}'::jsonb
                    WHERE id = ${m.project}`;
    await send(
      m.token,
      body(pro.proId, { home_project_id: m.project, update_project: true }),
    ).expect(201);
    expect(await brief(m.project)).toMatchObject({
      intent: 'renovate',
      room_focus: 'kitchen',
      pincode: '122011',
    });
  });

  it('lets a viewer of the project link it but not change it, and a stranger neither', async () => {
    const m = await member('Bina Shah');
    const viewer = await k.homeowner('Chetan Shah', 'homeowner');
    await h.db.sql`INSERT INTO project_members (project_id, user_id, role, status, invited_by)
                   VALUES (${m.project}, ${viewer.userId}, 'viewer', 'active', ${m.userId})`;
    const update = { home_project_id: m.project, update_project: true };
    expect((await send(viewer.token, body(pro.proId, update))).status).toBe(404);
    await send(viewer.token, body(pro.proId, { home_project_id: m.project })).expect(201);
    const stranger = await k.homeowner('Dev Nair', 'homeowner');
    expect((await send(stranger.token, body(pro.proId, update))).status).toBe(404);
    expect(await brief(m.project)).toBeNull();
  });

  it('does not let a project member in the professional role change the project', async () => {
    const m = await member('Farah Ali');
    const helper = await k.homeowner('Gopal Das', 'homeowner');
    await h.db.sql`INSERT INTO project_members (project_id, user_id, role, status, invited_by)
                   VALUES (${m.project}, ${helper.userId}, 'professional', 'active', ${m.userId})`;
    const update = { home_project_id: m.project, update_project: true };
    expect((await send(helper.token, body(pro.proId, update))).status).toBe(404);
    expect(await brief(m.project)).toBeNull();
  });

  it('lets an editor change the project, but not share a concept from it, even their own', async () => {
    const m = await member('Hari Menon');
    const editor = await k.homeowner('Indu Menon', 'homeowner');
    await h.db.sql`INSERT INTO project_members (project_id, user_id, role, status, invited_by)
                   VALUES (${m.project}, ${editor.userId}, 'editor', 'active', ${m.userId})`;
    const own = await concept(editor.userId, m.project, 'By the editor');
    const link = { home_project_id: m.project };
    const share = await send(
      editor.token,
      body(pro.proId, { ...link, concept_version_ids: [own.made] }),
    );
    expect(share.status).toBe(404);
    const [n] = await h.db.sql<{ n: number }[]>`
      SELECT count(*)::int AS n FROM redesign_shares WHERE version_id = ${own.made}`;
    expect(n!.n).toBe(0);
    await send(editor.token, body(pro.proId, { ...link, update_project: true })).expect(201);
    expect(await brief(m.project)).toMatchObject({ room_focus: 'kitchen' });
  });

  it('shares the ticked concept only, and the professional opens that one version', async () => {
    const m = await member('Esha Rao');
    const a = await concept(m.userId, m.project, 'Warm study');
    const b = await concept(m.userId, m.project, 'Secret study');
    const c = ConsultationCreated.parse(
      (
        await send(
          m.token,
          body(pro.proId, { home_project_id: m.project, concept_version_ids: [a.made] }),
        ).expect(201)
      ).body,
    );
    const shares = await h.db.sql<{ id: string; version_id: string }[]>`
      SELECT id, version_id FROM redesign_shares WHERE conversation_id = ${c.conversation.id}`;
    expect(shares.map((s) => s.version_id)).toEqual([a.made]);
    const thread = MessageList.parse(
      (
        await request(k.server())
          .get(`${CONV}/${c.conversation.id}/messages`)
          .set(bearer(pro.token))
          .expect(200)
      ).body,
    );
    // Older apps read both as plain text.
    expect(thread.data.map((x) => x.kind)).toEqual(['text', 'text']);
    expect(thread.data[1]!.body).toContain('sent a room design: Warm study, version 1');
    expect(JSON.stringify(thread)).not.toContain('Secret study');
    const open = (token: string) =>
      request(k.server())
        .get(`/api/v1/rooms/received/${c.conversation.id}/${shares[0]!.id}`)
        .set(bearer(token));
    expect((await open(pro.token)).status).toBe(200);
    expect((await open(pro2.token)).status).toBe(404);
    expect(b.made).not.toBe(a.made);
  });

  it('shares only the ticked boards, plans, brief and concept of a request (HZ-09 AC-5)', async () => {
    await setFlag('features.boards', true);
    const m = await member('Kiran Bedi');
    await h.db.sql`UPDATE home_projects SET brief = ${JSON.stringify(DEFAULT_BRIEF)}::jsonb
                    WHERE id = ${m.project}`;
    const post = (path: string, b: object) =>
      request(k.server())
        .post(`/api/v1${path}`)
        .set(bearer(m.token))
        .set('Idempotency-Key', randomUUID())
        .send(b)
        .expect(201);
    const board = async (name: string) => {
      const id = ((await post('/boards', { name })).body as { id: string }).id;
      await post(`/home-projects/${m.project}/assets`, { kind: 'board', board_id: id });
      return id;
    };
    const plan = async (name: string) => {
      const scene = applyPlanCommand(createBlankPlan(name), {
        type: 'add_rect_room',
        x_mm: 0,
        y_mm: 0,
        w_mm: 3_000,
        h_mm: 3_000,
        name: 'Room 1',
        room_type: 'bedroom',
      });
      return ((await post('/plans', { scene, project_id: m.project })).body as { id: string }).id;
    };
    const [boardA, boardB] = [await board('Ticked board'), await board('Kept board')];
    const [planA, planB] = [await plan('Ticked plan'), await plan('Kept plan')];
    const ticked = await concept(m.userId, m.project, 'Ticked study');
    await concept(m.userId, m.project, 'Kept study');

    const ask = async (proId: string, over: object) =>
      ConsultationCreated.parse(
        (await send(m.token, body(proId, { home_project_id: m.project, ...over })).expect(201))
          .body,
      ).conversation.id;
    /** Every grant and listed item a conversation holds. */
    const grants = async (id: string) => ({
      boards: (
        await h.db.sql<{ x: string }[]>`
          SELECT board_id AS x FROM board_shares WHERE conversation_id = ${id}`
      ).map((r) => r.x),
      plans: (
        await h.db.sql<{ x: string }[]>`
          SELECT plan_id AS x FROM plan_shares WHERE conversation_id = ${id}`
      ).map((r) => r.x),
      concepts: (
        await h.db.sql<{ x: string }[]>`
          SELECT version_id AS x FROM redesign_shares WHERE conversation_id = ${id}`
      ).map((r) => r.x),
      items: (
        await h.db.sql<{ x: string }[]>`
          SELECT i.kind::text AS x FROM enquiry_project_share_items i
            JOIN enquiry_project_shares s ON s.id = i.share_id
           WHERE s.conversation_id = ${id} ORDER BY i.position`
      ).map((r) => r.x),
      brief: (
        await h.db.sql<{ x: boolean }[]>`
          SELECT brief IS NOT NULL AS x FROM enquiry_project_shares WHERE conversation_id = ${id}`
      ).map((r) => r.x),
    });
    const opens = async (token: string, path: string) =>
      (await request(k.server()).get(`/api/v1${path}`).set(bearer(token))).status;

    // Nothing ticked: the project is linked and nothing of it is granted.
    const third = await k.verifiedPro('Third Studio');
    expect(await grants(await ask(third.proId, {}))).toEqual({
      boards: [],
      plans: [],
      concepts: [],
      items: [],
      brief: [],
    });

    const share = (brief: boolean, board_ids: string[], plan_ids: string[]) => ({
      project_share: { project_id: m.project, brief, board_ids, plan_ids },
    });
    // The brief, one board and one concept.
    const one = await ask(pro.proId, {
      ...share(true, [boardA], []),
      concept_version_ids: [ticked.made],
    });
    expect(await grants(one)).toEqual({
      boards: [boardA],
      plans: [],
      concepts: [ticked.made],
      items: ['board'],
      brief: [true],
    });
    expect(await opens(pro.token, `/shared-boards/by-conversation/${one}/${boardA}`)).toBe(200);
    expect(await opens(pro.token, `/shared-boards/by-conversation/${one}/${boardB}`)).toBe(404);
    expect(await opens(pro.token, `/plans/by-conversation/${one}/${planA}`)).toBe(404);

    // One plan, without the brief.
    const two = await ask(pro2.proId, share(false, [], [planA]));
    expect(await grants(two)).toEqual({
      boards: [],
      plans: [planA],
      concepts: [],
      items: ['plan'],
      brief: [false],
    });
    expect(await opens(pro2.token, `/plans/by-conversation/${two}/${planA}`)).toBe(200);
    expect(await opens(pro2.token, `/plans/by-conversation/${two}/${planB}`)).toBe(404);
    expect(await opens(pro2.token, `/shared-boards/by-conversation/${two}/${boardA}`)).toBe(404);
  });

  it('neither offers nor sends a concept whose choice was taken back, in 5 of 5 tries', async () => {
    const m = await member('Jaya Nair');
    const kept = await concept(m.userId, m.project, 'Kept');
    const offered = async () =>
      (
        (
          await request(k.server())
            .get(
              `/api/v1/home-projects/${m.project}/assets?kind=redesign_version&made_with_ai=true`,
            )
            .set(bearer(m.token))
            .expect(200)
        ).body as { data: { ref_id: string }[] }
      ).data.map((x) => x.ref_id);
    for (let i = 0; i < 5; i++) {
      const c = await concept(m.userId, m.project, `Chosen ${i}`);
      const [asset] = await h.db.sql<{ id: string }[]>`
        SELECT id FROM project_assets WHERE redesign_version_id = ${c.made}`;
      const [sel] = await h.db.sql<{ id: string }[]>`
        INSERT INTO project_ai_selections (home_project_id, asset_id, role, room_name, label_key, created_by)
        VALUES (${m.project}, ${asset!.id}, 'concept', 'Living room', 'ai_concept', ${m.userId}) RETURNING id`;
      expect(await offered()).toContain(c.made);
      await h.db.sql`UPDATE project_ai_selections SET removed_at = now() WHERE id = ${sel!.id}`;
      expect(await offered()).not.toContain(c.made);
      const res = await send(
        m.token,
        body(pro.proId, { home_project_id: m.project, concept_version_ids: [c.made] }),
      );
      expect(res.status).toBe(400);
    }
    // One saved on its own, never chosen, is still offered.
    expect(await offered()).toContain(kept.made);
  });

  it('refuses a photo, another member concept, one under review, and all of it with sharing off', async () => {
    const m = await member('Farah Khan');
    const other = await member('Gita Das');
    const mine = await concept(m.userId, m.project, 'Mine');
    const checking = await concept(m.userId, m.project, 'Checking', 'pending');
    // Someone else's design, even when it sits on this member's project.
    const theirs = await concept(other.userId, m.project, 'Theirs');
    const ask = (id: string) =>
      send(m.token, body(pro.proId, { home_project_id: m.project, concept_version_ids: [id] }));
    expect((await ask(mine.photo)).status).toBe(400);
    expect((await ask(theirs.made)).status).toBe(400);
    const held = await ask(checking.made);
    expect(held.status).toBe(409);
    expect(errorOf(held.body).code).toBe('AI_OUTPUT_UNDER_REVIEW');
    await setFlag('features.enquiry_project_share', false);
    expect((await ask(mine.made)).status).toBe(404);
    await setFlag('features.enquiry_project_share', true);
    // A refusal leaves nothing behind: no conversation, no request, no share.
    const [n] = await h.db.sql<{ n: number }[]>`
      SELECT count(*)::int AS n FROM conversations WHERE homeowner_user_id = ${m.userId}`;
    expect(n!.n).toBe(0);
  });
});

describe('the web session cookie', () => {
  it('works on every route the web calls; a write needs the CSRF header; signed out is 401', async () => {
    await setWebSignin(h, true);
    const phoneOf = async (userId: string) =>
      (await h.db.sql<{ phone: string }[]>`SELECT phone FROM users WHERE id = ${userId}`)[0]!.phone;
    const member = await k.homeowner('Web Asha', 'homeowner');
    const ask = await webSignIn(h, (await phoneOf(member.userId)).slice(3));
    const answer = await webSignIn(h, (await phoneOf(pro.userId)).slice(3));

    const sent = await webWrite(h, ask, 'post', `${CONV}/consultation`)
      .set('Idempotency-Key', randomUUID())
      .send(body(pro.proId));
    expect(sent.status).toBe(201);
    const created = ConsultationCreated.parse(sent.body);
    const base = `${CONV}/${created.conversation.id}`;
    const accept = {
      action: 'accept',
      request_id: created.consultation.id,
      window_index: 0,
    };
    const other = ConsultationCreated.parse(
      (await send((await k.homeowner('Web Decline', 'homeowner')).token, body(pro.proId))).body,
    );
    const reads = [base, `${base}/messages`, `${base}/consultation`];
    const writes: [typeof ask, string, object, number][] = [
      [ask, `${CONV}/consultation`, body(pro2.proId), 201],
      [ask, `${base}/messages`, { body: 'Thank you.', client_msg_id: randomUUID() }, 201],
      [ask, `${base}/read`, { last_read_message_id: created.message.id }, 204],
      [answer, `${base}/consultation/respond`, accept, 200],
      [answer, `${CONV}/${other.conversation.id}/decline`, { reason_code: 'fully_booked' }, 200],
    ];
    for (const path of reads) {
      for (const who of [ask, answer]) expect((await webGet(h, who, path)).status, path).toBe(200);
      expect((await request(k.server()).get(path)).status, path).toBe(401);
    }
    for (const [who, path, b, ok] of writes) {
      const plain = () =>
        request(k.server())
          .post(path)
          .set('Origin', WEB_ORIGIN)
          .set('Idempotency-Key', randomUUID())
          .send(b);
      expect((await plain()).status, path).toBe(401);
      const refused = await plain().set('Cookie', who.cookie);
      expect(refused.status, path).toBe(403);
      const done = await webWrite(h, who, 'post', path)
        .set('Idempotency-Key', randomUUID())
        .send(b);
      expect(done.status, path).toBe(ok);
    }
  });
});
