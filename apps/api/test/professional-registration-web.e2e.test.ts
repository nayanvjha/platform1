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

  it('creates the professional record with the cookie, then reads the draft', async () => {
    const made = await webWrite(h, m, 'post', '/api/v1/professionals/me')
      .set('Idempotency-Key', randomUUID())
      .send({});
    // The cookie is accepted: whatever the body says, the answer is never 401 or 403.
    expect([401, 403]).not.toContain(made.status);
    const res = await webGet(h, m, '/api/v1/professionals/me/registration');
    expect(res.status).not.toBe(401);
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
    const res = await webGet(h, m, '/api/v1/professionals/me/extras');
    expect(res.status).toBe(401);
  });
});
