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
    const owner = await k.homeowner();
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
    const owner = await webSignIn(h, '9612900003');
    const pro = await k.verifiedPro('Kabir Homes');
    await h.db.sql`UPDATE users SET active_role = 'homeowner' WHERE id = ${owner.userId}`;
    await h.db.sql`INSERT INTO homeowner_profiles (user_id) VALUES (${owner.userId})
                   ON CONFLICT (user_id) DO NOTHING`;
    await h.db.sql`UPDATE users SET name = 'Asha Rao' WHERE id = ${owner.userId}`;
    const started = await k.enquire(owner.token, pro.proId);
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
