import { InboxSummary } from '@tatva/contracts';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { conversationKit, CONV } from './conversations';
import { createHarness, type Harness } from './harness';
import { bearer } from './member';
import { setWebSignin, webGet, webSignIn, webWrite } from './web-member';

/**
 * UX-08: `GET /me/inbox-summary`, the one read behind the web header bell, and the cookie path of
 * the conversation and notification routes the web Inbox calls. Counts are the badge counts.
 */
let h: Harness;
let k: ReturnType<typeof conversationKit>;
const server = () => h.app.getHttpServer();
const PATH = '/api/v1/me/inbox-summary';

const shell = (on: boolean) =>
  h.db.sql`UPDATE settings SET value = ${JSON.stringify({ enabled: on })}::jsonb
           WHERE key = 'features.web_member_shell'`;

beforeAll(async () => {
  h = await createHarness({ valkeyDb: 11 });
  k = conversationKit(h, '96123');
  await setWebSignin(h, true);
  await shell(true);
});
afterAll(async () => {
  await h?.close();
});

describe('GET /me/inbox-summary', () => {
  it('counts the unread messages and notices of the signed-in member, for app and web', async () => {
    const owner = await k.homeowner('Ritu Sharma', 'homeowner');
    const pro = await k.verifiedPro('Meera Studio');
    await k.enquire(owner.token, pro.proId);
    const res = await request(server()).get(PATH).set(bearer(pro.token)).expect(200);
    const badges = await request(server())
      .get('/api/v1/me/badges')
      .set(bearer(pro.token))
      .expect(200);
    const body = InboxSummary.parse(res.body);
    expect(body).toEqual({
      unread_messages: badges.body.messages,
      unread_updates: badges.body.notifications,
    });
    expect(body.unread_messages).toBe(1);
    expect(res.headers['cache-control']).toBe('private, max-age=15');

    const web = await webSignIn(h, '9612900001');
    const mine = await webGet(h, web, PATH).expect(200);
    expect(mine.body).toEqual({ unread_messages: 0, unread_updates: 0 });
  });

  it('is 401 signed out and 404 while the web shell switch is off', async () => {
    await request(server()).get(PATH).expect(401);
    const web = await webSignIn(h, '9612900002');
    await shell(false);
    await webGet(h, web, PATH).expect(404);
    await shell(true);
  });
});

describe('the web Inbox routes with the member cookie', () => {
  it('reads a thread, replies with CSRF and marks it read; a stranger gets 404', async () => {
    const app = await k.homeowner('Asha Rao', 'homeowner');
    const pro = await k.verifiedPro('Kabir Homes');
    const started = await k.enquire(app.token, pro.proId);
    // The same person on a laptop: the factory's second homeowner number (prefix `961232`).
    await h.valkey.flushdb();
    const owner = await webSignIn(h, '9612320001');
    expect(owner.userId).toBe(app.userId);
    const id = started.conversation.id;

    await webGet(h, owner, `${CONV}/${id}`).expect(200);
    const list = await webGet(h, owner, `${CONV}/${id}/messages`).expect(200);
    const send = { body: 'Saturday works for us.', client_msg_id: crypto.randomUUID() };
    // No CSRF header: refused before anything is written.
    await request(server())
      .post(`${CONV}/${id}/messages`)
      .set('Cookie', owner.cookie)
      .send(send)
      .expect(403);
    await webWrite(h, owner, 'post', `${CONV}/${id}/messages`).send(send).expect(201);
    await webWrite(h, owner, 'post', `${CONV}/${id}/read`)
      .send({ last_read_message_id: list.body.data[0].id })
      .expect(204);
    await webGet(h, owner, '/api/v1/notifications?limit=5').expect(200);
    await request(server())
      .post('/api/v1/notifications/read')
      .set('Cookie', owner.cookie)
      .send({ all: true })
      .expect(403);
    await webWrite(h, owner, 'post', '/api/v1/notifications/read').send({ all: true }).expect(204);

    const stranger = await webSignIn(h, '9612900004');
    await webGet(h, stranger, `${CONV}/${id}`).expect(404);
    await webGet(h, stranger, `${CONV}/${id}/messages`).expect(404);
    await webWrite(h, stranger, 'post', `${CONV}/${id}/messages`)
      .send({ body: 'hello', client_msg_id: crypto.randomUUID() })
      .expect(404);
  });
});

describe('the web Account routes with the member cookie (FR-5)', () => {
  it('reads and changes notification choices with CSRF; email stays closed to the cookie', async () => {
    const PREFS = '/api/v1/me/notification-preferences';
    const web = await webSignIn(h, '9612900005');
    await webGet(h, web, `${PREFS}?channels=email,sms`).expect(200);
    const change = { groups: [{ group: 'messages', enabled: false }] };
    await request(server()).put(PREFS).set('Cookie', web.cookie).send(change).expect(403);
    const done = await webWrite(h, web, 'put', PREFS).send(change).expect(200);
    expect(done.body.groups).toContainEqual(
      expect.objectContaining({ group: 'messages', channel: 'push', enabled: false }),
    );
    await webWrite(h, web, 'put', '/api/v1/me/email').send({ email: 'a@example.com' }).expect(401);
  });
});

// Last, so its ten conversations are not in the lists the cases above read.
describe('GET /me/inbox-summary over ten samples', () => {
  // UX-08 AC-8: the number behind the bell against the badge counts, ten times.
  it('equals the badge counts in 10 of 10 samples as messages arrive', async () => {
    const pro = await k.verifiedPro('Sampled Studio');
    const seen: number[] = [];
    for (let i = 0; i < 10; i += 1) {
      await h.valkey.flushdb();
      const owner = await k.homeowner(`Sample Owner ${'ABCDEFGHIJ'[i]}`, 'homeowner');
      await k.enquire(owner.token, pro.proId);
      const body = InboxSummary.parse(
        (await request(server()).get(PATH).set(bearer(pro.token)).expect(200)).body,
      );
      const badges = await request(server())
        .get('/api/v1/me/badges')
        .set(bearer(pro.token))
        .expect(200);
      expect(body).toEqual({
        unread_messages: badges.body.messages,
        unread_updates: badges.body.notifications,
      });
      seen.push(body.unread_messages);
    }
    expect(seen).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  });
});
