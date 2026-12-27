import { randomUUID } from 'node:crypto';
import { AdminLookRequest, AdminLookRequestList, LookRequestCreated } from '@tatva/contracts';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createHarness, type Harness } from './harness';
import { bearer, memberFactory } from './member';
import { ADMIN_ORIGIN, staffSession } from './staff-session';
import { setWebSignin, webSignIn, webWrite } from './web-member';

/**
 * INT-03 FR-8 "Tell us what you need": a homeowner's request reaches staff once, with no contact
 * details in it, and no professional hears of it. TEST FIXTURES only.
 */
let h: Harness;
let homeowner: { token: string; userId: string };
let pro: { token: string; userId: string };
let style: { id: string; name: string };
const staff = {} as Record<'ops' | 'support', string>;
const PATH = '/api/v1/discovery/look-requests';
const server = () => h.app.getHttpServer();
const flag = (enabled: boolean) => h.db.sql`
  INSERT INTO settings (key, value, description)
  VALUES ('features.mvx_look_search', ${JSON.stringify({ enabled })}::jsonb, 'test')
  ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`;
const send = (body: object, token = homeowner.token, key: string = randomUUID()) =>
  request(server()).post(PATH).set(bearer(token)).set('Idempotency-Key', key).send(body);
const mine = () =>
  h.db.sql<Record<string, unknown>[]>`
    SELECT * FROM look_requests WHERE user_id = ${homeowner.userId} ORDER BY created_at`;
const code = (res: { body: unknown }) => (res.body as { error: { code: string } }).error.code;

beforeAll(async () => {
  h = await createHarness({ valkeyDb: 14 });
  const member = memberFactory(h, '92362');
  homeowner = await member('TEST Request Homeowner', 'homeowner');
  pro = await member('TEST Request Pro', 'professional');
  [style] = (await h.db.sql<{ id: string; name: string }[]>`
    SELECT id, name FROM styles ORDER BY slug LIMIT 1`) as unknown as [typeof style];
  for (const role of ['ops', 'support'] as const)
    staff[role] = await staffSession(h, `look-${role}@tatva.test`, role);
});
afterAll(async () => {
  if (h) await flag(false);
  await h?.close();
});
beforeEach(async () => {
  await h.valkey.flushdb();
  await h.db.sql`DELETE FROM look_requests`;
  await flag(true);
});

describe('POST /discovery/look-requests', () => {
  it('keeps the looks, budget, city and note once, and tells no professional', async () => {
    const [before] = await h.db.sql<{ n: number }[]>`
      SELECT ((SELECT count(*) FROM notifications) + (SELECT count(*) FROM messages)
              + (SELECT count(*) FROM conversations))::int AS n`;
    const key = randomUUID();
    const body = {
      style_ids: [style.id],
      trade: 'carpenters',
      budget_band: '5_to_15l',
      city: 'gurugram',
      note: '  A calm bedroom for my parents  ',
    };
    const first = LookRequestCreated.parse((await send(body, undefined, key).expect(201)).body);
    const again = await send(body, undefined, key).expect(201);
    expect(again.body).toEqual(first);
    expect(again.headers['idempotent-replayed']).toBe('true');
    expect(await mine()).toEqual([
      expect.objectContaining({
        id: first.id,
        style_ids: [style.id],
        trade: 'carpenters',
        budget_band: '5_to_15l',
        city: 'gurugram',
        note: 'A calm bedroom for my parents',
        status: 'new',
        handled_by: null,
      }),
    ]);
    const [after] = await h.db.sql<{ n: number }[]>`
      SELECT ((SELECT count(*) FROM notifications) + (SELECT count(*) FROM messages)
              + (SELECT count(*) FROM conversations))::int AS n`;
    expect(after!.n).toBe(before!.n);
  });

  it('is 404 while the switch is off, and stores nothing', async () => {
    await flag(false);
    await send({ city: 'gurugram' }).expect(404);
    expect(await mine()).toHaveLength(0);
  });

  it('refuses contact details in the note without repeating them', async () => {
    for (const note of ['Call me on 98100 12345', 'See https://x.example/a', 'asha@example.com']) {
      const res = await send({ note }).expect(422);
      expect(code(res)).toBe('BLOCKED_TEXT');
      expect(JSON.stringify(res.body)).not.toContain(note);
    }
    expect(await mine()).toHaveLength(0);
  });

  it('takes a signed-in homeowner only, a known style, and something to say', async () => {
    await request(server()).post(PATH).send({ city: 'gurugram' }).expect(401);
    expect(code(await send({ city: 'gurugram' }, pro.token).expect(403))).toBe('ROLE_REQUIRED');
    await send({ style_ids: [randomUUID()] }).expect(400);
    await send({ city: 'gurugram', trade: 'no-such-trade' }).expect(400);
    await send({}).expect(400);
    await request(server())
      .post(PATH)
      .set(bearer(homeowner.token))
      .send({ city: 'gurugram' })
      .expect(400);
    expect(await mine()).toHaveLength(0);
  });

  it('takes 10 a day from one member', async () => {
    for (let i = 0; i < 10; i += 1) await send({ city: 'gurugram' }).expect(201);
    expect(code(await send({ city: 'gurugram' }).expect(429))).toBe('RATE_LIMITED');
    expect(await mine()).toHaveLength(10);
  });

  it('works from the website with its cookie, and needs the CSRF header', async () => {
    await setWebSignin(h, true);
    try {
      const web = await webSignIn(h, '+919236290001');
      await h.db.sql`UPDATE users SET active_role = 'homeowner' WHERE id = ${web.userId}`;
      const ok = await webWrite(h, web, 'post', PATH)
        .set('Idempotency-Key', randomUUID())
        .send({ city: 'gurugram' });
      expect(ok.status, JSON.stringify(ok.body)).toBe(201);
      const bare = await request(server())
        .post(PATH)
        .set('Cookie', web.cookie)
        .set('Idempotency-Key', randomUUID())
        .send({ city: 'gurugram' });
      expect(bare.status).toBe(403);
    } finally {
      await setWebSignin(h, false);
    }
  });
});

describe('the staff side', () => {
  const list = async (status = 'new', role: 'ops' | 'support' = 'support') =>
    AdminLookRequestList.parse(
      (
        await request(server())
          .get(`/api/v1/admin/look-requests?status=${status}`)
          .set('Cookie', staff[role])
          .expect(200)
      ).body,
    );
  const patch = (id: string, status: string, reason?: string) => {
    const req = request(server())
      .patch(`/api/v1/admin/look-requests/${id}`)
      .set('Cookie', staff.support)
      .set('Origin', ADMIN_ORIGIN);
    if (reason) req.set('X-Action-Reason', encodeURIComponent(reason));
    return req.send({ status });
  };

  it('lists the longest waiting first with who asked, never a phone number, even switched off', async () => {
    await send({ style_ids: [style.id], trade: 'carpenters', city: 'gurugram' }).expect(201);
    await send({ note: 'A second one' }).expect(201);
    await flag(false);
    const res = await list();
    expect(res.counts).toEqual({ new: 2, contacted: 0, closed: 0 });
    expect(res.data[0]).toMatchObject({
      member: { id: homeowner.userId, name: 'TEST Request Homeowner' },
      trade: 'Carpenter',
      styles: [style.name],
      city: 'gurugram',
      note: null,
      handled_by: null,
    });
    expect(res.data[1]!.note).toBe('A second one');
    expect(JSON.stringify(res)).not.toMatch(/\+91|phone/);
  });

  it('moves a request on with a reason, audited once, without the words of the member', async () => {
    const { id } = LookRequestCreated.parse(
      (await send({ note: 'A calm bedroom' }).expect(201)).body,
    );
    await patch(id, 'contacted').expect(400);
    const reason = 'Rang the member';
    const moved = AdminLookRequest.parse((await patch(id, 'contacted', reason).expect(200)).body);
    expect(moved).toMatchObject({ status: 'contacted', handled_by: 'Staff Person' });
    await patch(id, 'contacted', reason).expect(200);
    expect((await list('contacted')).data.map((r) => r.id)).toEqual([id]);
    const audits = await h.db.sql`
      SELECT action, reason, before, after FROM audit_log WHERE entity_id = ${id}`;
    expect([...audits]).toEqual([
      {
        action: 'look_request.update',
        reason,
        before: { status: 'new' },
        after: { status: 'contacted' },
      },
    ]);
    const reopened = AdminLookRequest.parse(
      (await patch(id, 'new', 'Opened again').expect(200)).body,
    );
    expect(reopened).toMatchObject({ status: 'new', handled_by: null, handled_at: null });
    await patch(randomUUID(), 'closed', reason).expect(404);
  });
});

describe('the database roles', () => {
  it('lets the app only add, the console only move, and the worker only erase', async () => {
    const may = async (role: string) =>
      (
        await h.db.sql<Record<string, boolean>[]>`
          SELECT has_table_privilege(${role}, 'look_requests', 'INSERT') AS ins,
                 has_column_privilege(${role}, 'look_requests', 'status', 'UPDATE') AS move,
                 has_column_privilege(${role}, 'look_requests', 'note', 'UPDATE') AS note,
                 has_table_privilege(${role}, 'look_requests', 'DELETE') AS del`
      )[0];
    expect(await may('tatva_app')).toEqual({ ins: true, move: false, note: false, del: false });
    expect(await may('tatva_admin')).toEqual({ ins: false, move: true, note: false, del: false });
    expect(await may('tatva_worker')).toEqual({ ins: false, move: false, note: false, del: true });
  });
});
