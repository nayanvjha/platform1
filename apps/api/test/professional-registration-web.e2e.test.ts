import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHarness, type Harness } from './harness';
import {
  setWebSignin,
  webGet,
  webSignIn,
  webWrite,
  WEB_ORIGIN,
  type WebMember,
} from './web-member';

/**
 * HZ-01 (FR-9): the web registration route (`/professionals/register`) signs in with the web
 * session cookie, so the five registration routes it calls accept that cookie (`@WebSession`), with
 * the CSRF check on every write. Found on the staging web walk (18 Dec 2026): `/me` answered 200
 * and `/professionals/me/registration` 401 for the same cookie.
 */
let h: Harness;
let m: WebMember;
const setting = (key: string, value: unknown) =>
  h.db
    .sql`INSERT INTO settings (key, value, description) VALUES (${key}, ${JSON.stringify(value)}::jsonb, 'test')
           ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`;

beforeAll(async () => {
  h = await createHarness({ valkeyDb: 10 });
  await setWebSignin(h, true);
  await setting('features.mvx_pro_registration_v2', { enabled: true });
  m = await webSignIn(h, '9782100001');
  // Registration is for a professional: the account gains the role, as the web flow does first.
  await h.db
    .sql`INSERT INTO user_roles (user_id, role) VALUES (${m.userId}, 'professional') ON CONFLICT DO NOTHING`;
  await h.db.sql`UPDATE users SET active_role = 'professional' WHERE id = ${m.userId}`;
});

afterAll(async () => {
  if (h) await setting('features.mvx_pro_registration_v2', { enabled: false });
  await h?.close();
});

describe('HZ-01 registration with the web cookie', () => {
  it('reads the registration with the cookie (not 401)', async () => {
    const res = await webGet(h, m, '/api/v1/professionals/me/registration');
    expect(res.status).not.toBe(401);
    expect([200, 404]).toContain(res.status);
  });

  it('reads the logo and prices with the cookie, for the business details page (INT-05)', async () => {
    const res = await webGet(h, m, '/api/v1/professionals/me/extras');
    expect([401, 403]).not.toContain(res.status);
  });

  it('creates the professional record with the cookie, then reads the draft', async () => {
    const made = await webWrite(h, m, 'post', '/api/v1/professionals/me')
      .set('Idempotency-Key', randomUUID())
      .send({});
    // The cookie is accepted: whatever the body says, the answer is never 401 or 403.
    expect([401, 403]).not.toContain(made.status);
    const res = await webGet(h, m, '/api/v1/professionals/me/registration');
    expect(res.status).not.toBe(401);
  });

  it('a homeowner adds the professional side with the cookie, moves to it, and can register', async () => {
    const a = await webSignIn(h, '9782100003');
    await h.db.sql`UPDATE users SET name = 'TEST Both' WHERE id = ${a.userId}`;
    await h.db
      .sql`INSERT INTO user_roles (user_id, role) VALUES (${a.userId}, 'homeowner') ON CONFLICT DO NOTHING`;
    await h.db.sql`UPDATE users SET active_role = 'homeowner' WHERE id = ${a.userId}`;
    const refused = await webWrite(h, a, 'patch', '/api/v1/me/active-role').send({
      role: 'professional',
    });
    expect((refused.body as { error: { code: string } }).error.code).toBe('ROLE_NOT_HELD');
    await h.db.sql`INSERT INTO user_roles (user_id, role) VALUES (${a.userId}, 'professional')`;
    expect((await webGet(h, a, '/api/v1/professionals/me/registration')).status).toBe(403);
    const moved = await webWrite(h, a, 'patch', '/api/v1/me/active-role').send({
      role: 'professional',
    });
    expect(moved.status).toBe(200);
    expect((moved.body as { active_role: string }).active_role).toBe('professional');
    expect((await webGet(h, a, '/api/v1/professionals/me/registration')).status).toBe(404);
  });

  it('registers an architect with the cookie, and gives back the number they typed (FR-9)', async () => {
    const a = await webSignIn(h, '9782100002');
    await h.db
      .sql`INSERT INTO user_roles (user_id, role) VALUES (${a.userId}, 'professional') ON CONFLICT DO NOTHING`;
    await h.db.sql`UPDATE users SET active_role = 'professional', name = 'TEST Architect'
                    WHERE id = ${a.userId}`;
    const [architects] = await h.db.sql<
      { id: string }[]
    >`SELECT id FROM categories WHERE slug = 'architects'`;
    const make = (body: object) =>
      webWrite(h, a, 'post', '/api/v1/professionals/me')
        .set('Idempotency-Key', randomUUID())
        .send({ primary_category_id: architects!.id, ...body });
    const refused = await make({});
    expect((refused.body as { error: { code: string } }).error.code).toBe('COA_REQUIRED');
    expect((await make({ coa_registration_no: 'CA/2019/12345' })).status).toBe(201);
    const mine = await webGet(h, a, '/api/v1/professionals/me');
    expect(mine.status).toBe(200);
    expect(mine.body).toMatchObject({ coa_registration_no: 'CA/2019/12345', business_name: null });
  });

  it('refuses a cookie write without the CSRF token (403), never 401', async () => {
    const res = await request(h.app.getHttpServer())
      .put('/api/v1/professionals/me/areas')
      .set('Cookie', m.cookie)
      .set('Origin', WEB_ORIGIN)
      .set('Idempotency-Key', randomUUID())
      .send({ locality_ids: [], pincodes: [], travel_limit_km: null, remote_ok: false });
    expect(res.status).toBe(403);
  });

  it('a route without the marker still ignores the cookie (401)', async () => {
    const res = await webGet(h, m, '/api/v1/verification/requirements');
    expect(res.status).toBe(401);
  });
});
