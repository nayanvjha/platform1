import { randomUUID } from 'node:crypto';
import { CSRF_COOKIE, DeletionRequest, MEMBER_SESSION_COOKIE, Me } from '@tatva/contracts';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { GOOGLE_TOKEN_URL } from '../src/modules/auth/google-oauth';
import { createHarness, type Harness } from './harness';
import {
  cookiesFrom,
  setCookieList,
  setWebSignin,
  webConsent,
  webGet,
  webSignIn,
  webWrite,
  type WebMember,
} from './web-member';

/** Continue with Google (D-GS-01). Google itself is a stand-in: only its token address is answered. */
const CLIENT = 'test-client.apps.googleusercontent.com';
const ORIGIN = 'http://public.localhost:3000';
const ATTEMPT = '__Host-tatva_google';
let h: Harness;
const server = () => h.app.getHttpServer();
const realFetch = globalThis.fetch;

const setGoogle = (enabled: boolean) =>
  h.db
    .sql`UPDATE settings SET value = ${JSON.stringify({ enabled })}::jsonb WHERE key = 'features.google_signin'`;

beforeAll(async () => {
  process.env.GOOGLE_SIGNIN_CLIENT_ID = CLIENT;
  process.env.GOOGLE_SIGNIN_CLIENT_SECRET = 'test-only-google-secret';
  h = await createHarness({ valkeyDb: 7 });
  await setWebSignin(h, true);
  await setGoogle(true);
});
afterEach(() => {
  vi.restoreAllMocks();
});
afterAll(async () => {
  delete process.env.GOOGLE_SIGNIN_CLIENT_ID;
  delete process.env.GOOGLE_SIGNIN_CLIENT_SECRET;
  await h?.close();
});

/** Presses the button: the attempt cookie and what Google was asked. */
async function begin(next = '/projects') {
  await h.valkey.flushdb();
  const res = await request(server())
    .get('/api/v1/auth/google/start')
    .query({ next })
    .redirects(0)
    .expect(302);
  const cookie = `${ATTEMPT}=${cookiesFrom(setCookieList(res.headers))[ATTEMPT]}`;
  const asked = new URL(res.headers.location!).searchParams;
  return { cookie, asked, state: asked.get('state')!, nonce: asked.get('nonce')! };
}

/** Google's token endpoint answers with these claims over the right ones. */
function googleSays(claims: Record<string, unknown>, status = 200) {
  const calls: URLSearchParams[] = [];
  vi.spyOn(globalThis, 'fetch').mockImplementation((url, init) => {
    if (url !== GOOGLE_TOKEN_URL) return realFetch(url, init);
    calls.push(init!.body as URLSearchParams);
    const part = (v: unknown) => Buffer.from(JSON.stringify(v)).toString('base64url');
    const token = `${part({ alg: 'RS256' })}.${part({
      iss: 'https://accounts.google.com',
      aud: CLIENT,
      exp: Math.floor(Date.now() / 1000) + 3600,
      ...claims,
    })}.signature`;
    return Promise.resolve(
      new Response(
        JSON.stringify(status === 200 ? { id_token: token } : { error: 'invalid_grant' }),
        {
          status,
        },
      ),
    );
  });
  return calls;
}

const comeBack = (cookie: string, query: Record<string, string>) =>
  request(server())
    .get('/api/v1/auth/google/callback')
    .set('Cookie', cookie)
    .query(query)
    .redirects(0)
    .expect(302);

async function signIn(sub: string, existingCookie = ''): Promise<WebMember> {
  const a = await begin();
  googleSays({ sub, nonce: a.nonce });
  const res = await comeBack(`${a.cookie}; ${existingCookie}`, {
    state: a.state,
    code: 'one-time',
  });
  expect(res.headers.location).toBe(`${ORIGIN}/sign-in?google=done&next=%2Fprojects`);
  const setCookies = setCookieList(res.headers);
  const jar = cookiesFrom(setCookies);
  const token = jar[MEMBER_SESSION_COOKIE]!;
  const csrf = jar[CSRF_COOKIE]!;
  const m: WebMember = {
    cookie: `${MEMBER_SESSION_COOKIE}=${token}; ${CSRF_COOKIE}=${csrf}`,
    csrf,
    token,
    userId: '',
    setCookies,
  };
  m.userId = ((await webGet(h, m, '/api/v1/me').expect(200)).body as { id: string }).id;
  return m;
}

const users = async () =>
  (await h.db.sql<{ n: number }[]>`SELECT count(*)::int AS n FROM users`)[0]!.n;

describe('Continue with Google', () => {
  it('asks Google for the person only: no email, name or picture', async () => {
    const { asked, cookie } = await begin();
    expect(asked.get('scope')).toBe('openid');
    expect(asked.get('client_id')).toBe(CLIENT);
    expect(asked.get('redirect_uri')).toBe(`${ORIGIN}/api/v1/auth/google/callback`);
    expect(asked.get('code_challenge_method')).toBe('S256');
    expect(cookie).not.toContain('test-only-google-secret');
  });

  it('opens an account that waits for consent, then is a full member; the same person comes back to it', async () => {
    const m = await signIn('100000000000000000001');
    const me = Me.parse((await webGet(h, m, '/api/v1/me').expect(200)).body);
    expect(me.status).toBe('pending_consent');
    expect(me.phone_last2).toBeNull();
    expect(me.email).toBeNull();
    await webGet(h, m, '/api/v1/me/consents').expect(403);
    await webConsent(h, m);
    await webGet(h, m, '/api/v1/me/consents').expect(200);
    const before = await users();
    expect((await signIn('100000000000000000001')).userId).toBe(m.userId);
    expect(await users()).toBe(before);
    expect((await signIn('100000000000000000002')).userId).not.toBe(m.userId);
  });

  it('sends the code with the secret and the PKCE verifier, and ends a session the browser held', async () => {
    const old = await webSignIn(h, '9710200001');
    const m = await signIn('100000000000000000003', old.cookie);
    expect(m.userId).not.toBe(old.userId);
    await webGet(h, old, '/api/v1/me').expect(401);
    const a = await begin();
    const calls = googleSays({ sub: '100000000000000000003', nonce: a.nonce });
    await comeBack(a.cookie, { state: a.state, code: 'one-time' });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.get('client_secret')).toBe('test-only-google-secret');
    expect(calls[0]!.get('code_verifier')!.length).toBeGreaterThanOrEqual(43);
  });

  it.each([
    ['another site’s token', { aud: 'someone-else' }],
    ['another issuer', { iss: 'https://evil.example' }],
    ['an old token', { exp: 1_700_000_000 }],
    ['a replayed token', { nonce: 'n'.repeat(43) }],
    ['no person', { sub: '' }],
  ])('refuses %s', async (_name, wrong) => {
    const before = await users();
    const a = await begin();
    googleSays({ sub: '100000000000000000009', nonce: a.nonce, ...wrong });
    const res = await comeBack(a.cookie, { state: a.state, code: 'one-time' });
    expect(res.headers.location).toContain('google=failed');
    expect(setCookieList(res.headers).join()).not.toContain(MEMBER_SESSION_COOKIE);
    expect(await users()).toBe(before);
  });

  it('refuses an answer this browser did not ask for, without asking Google', async () => {
    const a = await begin();
    const calls = googleSays({ sub: '100000000000000000009', nonce: a.nonce });
    for (const [cookie, state] of [
      [a.cookie, 'x'.repeat(43)],
      ['other=1', a.state],
      [`${ATTEMPT}=not-an-attempt`, a.state],
    ] as const) {
      const res = await comeBack(cookie, { state, code: 'one-time' });
      expect(res.headers.location).toContain('google=failed');
    }
    expect(calls).toHaveLength(0);
  });

  it('says so when the person stops, and when Google refuses the code', async () => {
    const a = await begin();
    const stopped = await comeBack(a.cookie, { state: a.state, error: 'access_denied' });
    expect(stopped.headers.location).toBe(`${ORIGIN}/sign-in?google=cancelled&next=%2Fprojects`);
    googleSays({}, 400);
    const refused = await comeBack(a.cookie, { state: a.state, code: 'used' });
    expect(refused.headers.location).toContain('google=failed');
  });

  it('only ever comes back to this site', async () => {
    for (const next of ['https://evil.example', '//evil.example', '/\\evil.example']) {
      const a = await begin(next);
      const res = await comeBack(a.cookie, { state: a.state, error: 'access_denied' });
      expect(res.headers.location).toBe(`${ORIGIN}/sign-in?google=cancelled&next=%2F`);
    }
  });

  it('is not there while its switch or web sign-in is off', async () => {
    const status = () => request(server()).get('/api/v1/auth/google/status').expect(200);
    expect((await status()).body).toEqual({ enabled: true });
    await setGoogle(false);
    expect((await status()).body).toEqual({ enabled: false });
    await request(server()).get('/api/v1/auth/google/start').expect(404);
    await request(server()).get('/api/v1/auth/google/callback').expect(404);
    await setGoogle(true);
    await setWebSignin(h, false);
    expect((await status()).body).toEqual({ enabled: false });
    await setWebSignin(h, true);
  });
});

describe('a Google member deletes their account on the website', () => {
  const ask = (m: WebMember, body: object = { confirmed_with: 'google' }) =>
    webWrite(h, m, 'post', '/api/v1/me/deletion-request')
      .set('Idempotency-Key', randomUUID())
      .send(body);
  const code = (res: request.Response) => (res.body as { error: { code: string } }).error.code;
  const status = async (m: WebMember) =>
    (await h.db.sql<{ status: string }[]>`SELECT status FROM users WHERE id = ${m.userId}`)[0]!
      .status;

  it('right after coming back from Google: signed out everywhere, and told so on the next sign-in', async () => {
    const m = await signIn('100000000000000000021');
    await webConsent(h, m);
    await webGet(h, m, '/api/v1/me/deletion-preview').expect(200);
    const res = await ask(m).expect(201);
    const { execute_after } = DeletionRequest.parse(res.body);
    expect(cookiesFrom(setCookieList(res.headers))[MEMBER_SESSION_COOKIE]).toBe('');
    expect(await status(m)).toBe('deletion_pending');
    await webGet(h, m, '/api/v1/me').expect(401);
    const back = await signIn('100000000000000000021');
    const me = Me.parse((await webGet(h, back, '/api/v1/me').expect(200)).body);
    expect(me.id).toBe(m.userId);
    expect(me.deletion?.execute_after).toBe(execute_after);
  });

  it('not once the return from Google is old', async () => {
    const m = await signIn('100000000000000000022');
    await webConsent(h, m);
    const [key] = await h.valkey.keys('google-proof:*');
    expect(await h.valkey.ttl(key!)).toBeLessThanOrEqual(600);
    await h.valkey.del(key!);
    expect(code(await ask(m).expect(403))).toBe('STEP_UP_REQUIRED');
    expect(await status(m)).toBe('active');
  });

  it('not on a session that a phone code began, whatever the request says', async () => {
    const m = await webSignIn(h, '9710200021');
    await webConsent(h, m);
    expect(code(await ask(m).expect(403))).toBe('STEP_UP_REQUIRED');
    await ask(m, { confirmed_with: 'google', otp_code: '123456' }).expect(400);
    await ask(m, {}).expect(400);
    expect(await status(m)).toBe('active');
  });

  it('not from another site, and the refusal leaves the proof unused', async () => {
    const m = await signIn('100000000000000000023');
    await webConsent(h, m);
    await request(server())
      .post('/api/v1/me/deletion-request')
      .set('Cookie', m.cookie)
      .set('Idempotency-Key', randomUUID())
      .send({ confirmed_with: 'google' })
      .expect(403);
    expect(await status(m)).toBe('active');
    await ask(m).expect(201);
  });
});
