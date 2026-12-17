import {
  AdminChallenge,
  AdminEnrolment,
  AdminMe,
  AdminPasswordResult,
  AdminSignedIn,
} from '@tatva/contracts';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { inviteStaff } from '../src/cli/staff';
import { base32Decode, hotp, stepAt } from '../src/common/totp';
import { ENV, type Env } from '../src/config/env';
import { createHarness, type Harness } from './harness';
import { portfolioKit } from './portfolio';
import { staffSession, STAFF_PASSWORD } from './staff-session';

/**
 * D-PM-12, temporary and for testing only: with STAFF_TWO_STEP_OFF the password alone signs in a
 * staff member who has no authenticator. Production refusing the setting is in env.test.ts.
 */
const ORIGIN = 'http://admin.localhost:3000';
let h: Harness;
let env: Env;
const server = () => h.app.getHttpServer();
const post = (path: string, body: object, cookie?: string) => {
  const r = request(server()).post(`/api/v1/admin${path}`).set('Origin', ORIGIN);
  return (cookie ? r.set('Cookie', cookie) : r).send(body);
};
const cookies = (res: request.Response) => ([] as string[]).concat(res.headers['set-cookie'] ?? []);
const cookie = (res: request.Response) =>
  cookies(res)
    .find((c) => c.startsWith('__Host-tatva_admin='))
    ?.split(';')[0] ?? '';
const me = (c: string) => request(server()).get('/api/v1/admin/me').set('Cookie', c);
const login = (email: string, password = STAFF_PASSWORD) =>
  post('/auth/login', { email, password });
const queue = (c: string) =>
  request(server()).get('/api/v1/admin/professionals/summary').set('Cookie', c);

async function invited(email: string, role: 'ops' | 'support' = 'ops'): Promise<string> {
  const r = await inviteStaff(h.db.db, { email, name: 'Ops Person', role });
  return 'inviteToken' in r ? r.inviteToken! : '';
}
/** A staff member half way: a password, no authenticator, still `invited`. */
async function halfWay(email: string, role: 'ops' | 'support' = 'ops') {
  env.STAFF_TWO_STEP_OFF = false;
  await post('/auth/password/set', {
    token: await invited(email, role),
    password: STAFF_PASSWORD,
  }).expect(200);
  env.STAFF_TWO_STEP_OFF = true;
}
const row = async (email: string) =>
  (
    await h.db.sql<{ id: string; status: string; enrolled: boolean; secret: boolean }[]>`
      SELECT id, status, totp_enrolled_at IS NOT NULL AS enrolled,
             totp_secret_encrypted IS NOT NULL AS secret FROM staff WHERE email = ${email}`
  )[0]!;

beforeAll(async () => {
  h = await createHarness({ valkeyDb: 15 });
  env = h.app.get<Env>(ENV);
});
afterAll(async () => {
  await h?.close();
});
beforeEach(async () => {
  await h.valkey.flushdb();
  env.STAFF_TWO_STEP_OFF = true;
});
afterEach(() => {
  env.STAFF_TWO_STEP_OFF = false;
});

describe('staff sign-in with STAFF_TWO_STEP_OFF', () => {
  it('a finished invite signs in with the same cookie and expiry, and marks nobody as enrolled', async () => {
    const res = await post('/auth/password/set', {
      token: await invited('skip1@tatva.test'),
      password: STAFF_PASSWORD,
    }).expect(200);
    const body = AdminSignedIn.parse(res.body);
    expect(body.me).toMatchObject({ role: 'ops', status: 'invited', totp_enrolled: false });
    const hours = (Date.parse(body.me.session_expires_at) - Date.now()) / 3_600_000;
    expect(hours).toBeGreaterThan(7.9);
    expect(hours).toBeLessThanOrEqual(8);
    expect(cookies(res)[0]).toMatch(/HttpOnly/i);
    expect(cookies(res)[0]).toMatch(/Secure/i);
    expect(cookies(res)[0]).toMatch(/SameSite=Strict/i);
    AdminMe.parse((await me(cookie(res)).expect(200)).body);
    await queue(cookie(res)).expect(200);
    expect(await row('skip1@tatva.test')).toMatchObject({
      status: 'invited',
      enrolled: false,
      secret: false,
    });
  });

  it('a person half way (password, no authenticator) signs in with the password; audited as skipped', async () => {
    await halfWay('skip2@tatva.test');
    const res = await login('skip2@tatva.test').expect(200);
    expect(AdminPasswordResult.parse(res.body).needs_2fa).toBe(false);
    await queue(cookie(res)).expect(200);
    const { id } = await row('skip2@tatva.test');
    const audit = await h.db.sql<{ action: string; reason: string; after: object }[]>`
      SELECT action, reason, after FROM audit_log WHERE entity_id = ${id}
       ORDER BY created_at DESC, id DESC`;
    const skipped = audit.find((a) => a.action === 'staff.login_2fa_skipped');
    expect(skipped?.reason).toBe('second step skipped by STAFF_TWO_STEP_OFF');
    expect(skipped?.after).toMatchObject({ second_step: 'skipped' });
    expect(
      audit.some((a) => a.action === 'staff.login_2fa' || a.action === 'staff.2fa_enrolled'),
    ).toBe(false);
  });

  it('without the setting the same person needs the second step, and an open session ends at once', async () => {
    await halfWay('skip3@tatva.test');
    const open = cookie(await login('skip3@tatva.test').expect(200));
    await me(open).expect(200);
    env.STAFF_TWO_STEP_OFF = false;
    expect((await me(open).expect(401)).body.error.code).toBe('SESSION_EXPIRED');
    env.STAFF_TWO_STEP_OFF = true;
    await me(open).expect(401); // turning the setting on again does not bring it back
    env.STAFF_TWO_STEP_OFF = false;
    const res = await login('skip3@tatva.test').expect(200);
    expect(AdminChallenge.parse(res.body).enrolment_required).toBe(true);
    expect(cookies(res)).toHaveLength(0);
  });

  it('a person who has an authenticator is still asked for the code', async () => {
    env.STAFF_TWO_STEP_OFF = false;
    await staffSession(h, 'enrolled2@tatva.test', 'ops');
    env.STAFF_TWO_STEP_OFF = true;
    const res = await login('enrolled2@tatva.test').expect(200);
    expect(AdminChallenge.parse(res.body)).toMatchObject({ enrolment_required: false });
    expect(cookies(res)).toHaveLength(0);
  });

  it('setting up an authenticator ends a session that the password alone had opened', async () => {
    await halfWay('skip8@tatva.test');
    const early = cookie(await login('skip8@tatva.test').expect(200));
    env.STAFF_TWO_STEP_OFF = false;
    const ch = AdminChallenge.parse((await login('skip8@tatva.test').expect(200)).body);
    const en = AdminEnrolment.parse(
      (await post('/auth/2fa/enrol', { challenge_id: ch.challenge_id }).expect(200)).body,
    );
    const done = await post('/auth/2fa/enrol/confirm', {
      challenge_id: ch.challenge_id,
      code: hotp(base32Decode(en.secret_base32), stepAt(Date.now() / 1000)),
    }).expect(200);
    await me(cookie(done)).expect(200);
    await me(early).expect(401);
  });

  it('who suspends still cannot reinstate; a colleague can', async () => {
    await halfWay('skip9@tatva.test');
    await halfWay('skip10@tatva.test');
    const first = cookie(await login('skip9@tatva.test').expect(200));
    const second = cookie(await login('skip10@tatva.test').expect(200));
    const pro = await portfolioKit(h, '97791').professional('Two Step Test');
    await h.db.sql`UPDATE professionals SET verification_status = 'verified', verified_at = now()
      WHERE id = ${pro.proId}`;
    const path = `/professionals/${pro.proId}/verification-status`;
    const standing = (c: string, body: object) =>
      post(path, body, c).set('X-Action-Reason', encodeURIComponent('Staging check of the rule'));
    await standing(first, { action: 'revoke', reason_code: 'fraud_suspected' }).expect(200);
    expect((await standing(first, { action: 'reinstate' })).status).toBeGreaterThanOrEqual(400);
    await standing(second, { action: 'reinstate' }).expect(200);
  });

  it('a wrong password is refused and the fifth locks the account, even for the right one', async () => {
    await halfWay('skip4@tatva.test');
    for (let i = 0; i < 4; i += 1)
      expect(
        cookies(await login('skip4@tatva.test', 'wrong-wrong-wrong').expect(401)),
      ).toHaveLength(0);
    await login('skip4@tatva.test', 'wrong-wrong-wrong').expect(423);
    const right = await login('skip4@tatva.test').expect(423);
    expect(right.body.error.code).toBe('STAFF_LOCKED');
    expect(cookies(right)).toHaveLength(0);
  });

  it('an expired invite, a person with no password and a disabled account get nothing', async () => {
    const token = await invited('skip5@tatva.test');
    await login('skip5@tatva.test').expect(401);
    await h.db.sql`UPDATE staff SET invite_expires_at = now() - interval '1 minute'
      WHERE email = 'skip5@tatva.test'`;
    const late = await post('/auth/password/set', { token, password: STAFF_PASSWORD });
    expect(late.body.error.code).toBe('INVITE_INVALID');
    expect(cookies(late)).toHaveLength(0);
    await halfWay('skip6@tatva.test');
    const open = cookie(await login('skip6@tatva.test').expect(200));
    await h.db.sql`UPDATE staff SET status = 'disabled', disabled_at = now()
      WHERE email = 'skip6@tatva.test'`;
    await me(open).expect(401);
    await login('skip6@tatva.test').expect(401);
  });

  it('roles hold: support cannot open professionals', async () => {
    await halfWay('skip7@tatva.test', 'support');
    const c = cookie(await login('skip7@tatva.test').expect(200));
    expect((await queue(c).expect(403)).body.error.code).toBe('STAFF_ROLE_REQUIRED');
  });
});
