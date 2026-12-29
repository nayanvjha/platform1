import { AppPageAddress, CSRF_HEADER, MemberSessionList } from '@tatva/contracts';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHarness, type Harness } from './harness';
import { bearer, memberFactory } from './member';
import { cookiesFrom, setCookieList, setWebSignin, WEB_ORIGIN, webGet } from './web-member';

/** The website's pages inside the phone app, signed in with the session the app already holds. */
let h: Harness;
let member: Awaited<ReturnType<ReturnType<typeof memberFactory>>>;
const server = () => h.app.getHttpServer();
const setFlag = (key: string, enabled: boolean) =>
  h.db.sql`UPDATE settings SET value = ${JSON.stringify({ enabled })}::jsonb WHERE key = ${key}`;
const PAGE = '/studio/room/send?room=00000000-0000-4000-8000-0000000e1001';
const ask = (page: string) =>
  request(server()).post('/api/v1/auth/app-page').set(bearer(member.token)).send({ page });
const open = (page: string) =>
  request(server()).get('/api/v1/auth/app-page').query({ page }).set(bearer(member.token));

beforeAll(async () => {
  h = await createHarness({ valkeyDb: 7 });
  await setWebSignin(h, true);
  for (const key of [
    'plan_studio',
    'lab_room_page',
    'lab_room_save',
    'mvx_consultation',
    'mvx_directory_v2',
    'lab_send_room',
  ])
    await setFlag(`features.${key}`, true);
  member = await memberFactory(h, '97210')('Asha');
});
afterAll(async () => {
  await h?.close();
});

describe('a web page inside the phone app', () => {
  it('says where the page is, without the session in the address', async () => {
    const { url } = AppPageAddress.parse((await ask(PAGE).expect(200)).body);
    const at = new URL(url);
    expect(at.origin).toBe(WEB_ORIGIN);
    expect(at.pathname).toBe('/api/v1/auth/app-page');
    expect(at.searchParams.get('page')).toBe(PAGE);
    expect(url).not.toContain(member.token);
  });

  it('opens signed in with the same session, and signing out of the app ends it there', async () => {
    const sessions = async () =>
      MemberSessionList.parse(
        (await request(server()).get('/api/v1/auth/sessions').set(bearer(member.token)).expect(200))
          .body,
      ).items.length;
    const before = await sessions();
    const res = await open(PAGE).expect(303);
    expect(await sessions()).toBe(before);
    expect(res.headers.location).toBe(PAGE);
    expect(res.headers['cache-control']).toBe('no-store');
    const lines = setCookieList(res.headers);
    for (const line of lines) {
      expect(line).toContain('Secure');
      expect(line).not.toMatch(/Max-Age|Expires/i);
    }
    const jar = cookiesFrom(lines);
    const cookie = Object.entries(jar)
      .map(([k, v]) => `${k}=${v}`)
      .join('; ');
    const web = { cookie } as Parameters<typeof webGet>[1];
    const me = await webGet(h, web, '/api/v1/me').expect(200);
    expect(me.body.id).toBe(member.userId);
    // A write from the page passes the same cross-site check as on the website.
    await request(server())
      .post('/api/v1/auth/web/logout')
      .set('Cookie', cookie)
      .set('Origin', 'https://other.test')
      .set(CSRF_HEADER, jar['__Host-tatva_csrf']!)
      .expect(403);
    const other = await memberFactory(h, '97211')('Bela');
    const theirs = await request(server())
      .get('/api/v1/auth/app-page')
      .query({ page: PAGE })
      .set(bearer(other.token))
      .expect(303);
    const kept = {
      cookie: setCookieList(theirs.headers)
        .map((c) => c.split(';')[0])
        .join('; '),
    };
    await request(server()).post('/api/v1/auth/logout').set(bearer(other.token)).expect(204);
    await webGet(h, kept as typeof web, '/api/v1/me').expect(401);
  });

  it('signs nobody in without the app’s own session', async () => {
    const none = await request(server())
      .get('/api/v1/auth/app-page')
      .query({ page: PAGE })
      .expect(401);
    expect(setCookieList(none.headers)).toHaveLength(0);
    const cookie = setCookieList((await open(PAGE).expect(303)).headers)
      .map((c) => c.split(';')[0])
      .join('; ');
    await request(server())
      .get('/api/v1/auth/app-page')
      .query({ page: PAGE })
      .set('Cookie', cookie)
      .expect(401);
  });

  it('opens nothing else, and nothing that is switched off', async () => {
    for (const page of ['/account', '//other.test/firm', 'https://other.test/firm', '/firm/../x']) {
      await ask(page).expect(400);
      const res = await open(page).expect(404);
      expect(setCookieList(res.headers)).toHaveLength(0);
    }
    await ask('/firm').expect(404);
    await open('/firm').expect(404);
    await setWebSignin(h, false);
    await ask(PAGE).expect(404);
    await open(PAGE).expect(404);
    await setWebSignin(h, true);
  });
});
