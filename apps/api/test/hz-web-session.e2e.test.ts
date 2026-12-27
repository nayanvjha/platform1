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
 * HZ-02, HZ-04, HZ-05 and PT-09: the checklist, portfolio import, portfolio requests, review and
 * community pages, and the PT-04 and PT-05 board sections, on the web sign in with the web session cookie, so each route they call accepts it (`@WebSession`), with
 * the CSRF check on every write. A stubbed page test cannot see a missing marker; this one can.
 */
let h: Harness;
let m: WebMember;
const id = randomUUID();
const API = '/api/v1';

const READS = [
  '/professionals/me/preview',
  '/professionals/me/preview/facts',
  '/professionals/me/photo-checks',
  '/professionals/me/importable-jobs',
  `/professionals/me/importable-jobs/${id}/photos`,
  '/professionals/me/portfolio-projects',
  `/professionals/me/portfolio-projects/${id}/job-facts`,
  '/me/portfolio-consents',
  `/me/portfolio-consents/${id}`,
  `/projects/${id}/review`,
  `/review-requests/${'a'.repeat(43)}`,
  '/community/following',
  '/me/questions',
  '/professionals/me/questions',
  // PT-04 and PT-05: the web save sheet and board page read and file into sections.
  `/boards/${id}/sections`,
  `/boards/${id}/sections/suggest?room_type=kitchen`,
];
const WRITES: ['post' | 'put' | 'patch', string][] = [
  ['patch', '/professionals/me'],
  ['put', '/professionals/me/photo-checks/profile_photo'],
  ['post', '/professionals/me/portfolio-projects/import'],
  ['patch', `/professionals/me/portfolio-projects/${id}/job-facts`],
  ['patch', `/professionals/me/portfolio-projects/${id}`],
  ['post', `/professionals/me/portfolio-projects/${id}/consent-requests`],
  ['post', `/me/portfolio-consents/${id}/decision`],
  ['post', `/projects/${id}/review`],
  ['patch', `/reviews/${id}`],
  ['put', `/follows/professional/${id}`],
  ['post', `/photos/${id}/questions`],
  ['post', `/questions/${id}/answer`],
  ['post', `/questions/${id}/decline`],
  ['post', '/reports'],
  ['post', '/blocks'],
  ['post', `/boards/${id}/sections`],
  ['patch', `/boards/${id}/sections/${id}`],
  ['post', `/boards/${id}/sections/file-item`],
  ['post', `/boards/${id}/items/move`],
];

beforeAll(async () => {
  h = await createHarness({ valkeyDb: 10 });
  await setWebSignin(h, true);
  m = await webSignIn(h, '9782100002');
  await h.db
    .sql`INSERT INTO user_roles (user_id, role) VALUES (${m.userId}, 'professional') ON CONFLICT DO NOTHING`;
  await h.db.sql`UPDATE users SET active_role = 'professional' WHERE id = ${m.userId}`;
});

afterAll(async () => {
  await h?.close();
});

describe('the web pages of HZ-02, HZ-04, HZ-05 and PT-09 with the web cookie', () => {
  it.each(READS)('GET %s accepts the cookie', async (path) => {
    const res = await webGet(h, m, `${API}${path}`);
    expect(res.status, JSON.stringify(res.body)).not.toBe(401);
    expect(res.status).toBeLessThan(500);
  });

  it.each(WRITES)('%s %s accepts the cookie with its CSRF token', async (method, path) => {
    const res = await webWrite(h, m, method, `${API}${path}`)
      .set('Idempotency-Key', randomUUID())
      .send({});
    expect(res.status, JSON.stringify(res.body)).not.toBe(401);
    expect(res.status).toBeLessThan(500);
  });

  it.each(WRITES)('%s %s refuses the cookie without a CSRF token', async (method, path) => {
    const agent = request(h.app.getHttpServer());
    const res = await agent[method](`${API}${path}`)
      .set('Cookie', m.cookie)
      .set('Origin', WEB_ORIGIN)
      .set('Idempotency-Key', randomUUID())
      .send({});
    expect(res.status).toBe(403);
  });
});
