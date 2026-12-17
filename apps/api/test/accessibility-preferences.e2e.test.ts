import { AccessibilityPrefs, CSRF_HEADER, DEFAULT_ACCESSIBILITY_PREFS } from '@tatva/contracts';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { conversationKit, errorOf } from './conversations';
import { createHarness, type Harness } from './harness';
import { bearer } from './member';
import { setWebSignin, webSignIn, WEB_ORIGIN } from './web-member';

/** SMC-29: accessibility choices, one row per account, against the real database. */

const PATH = '/api/v1/me/accessibility-preferences';
const CHOICE: AccessibilityPrefs = {
  text_step: 2,
  motion: 'reduce',
  contrast: 'high',
  haptics: false,
  autoplay: false,
};

let h: Harness;
let k: ReturnType<typeof conversationKit>;
let asha: { token: string; userId: string };
let bina: { token: string; userId: string };
let pro: { token: string; userId: string };

const flag = (enabled: boolean) =>
  h.db.sql`UPDATE settings SET value = ${JSON.stringify({ enabled })}::jsonb
            WHERE key = 'features.smc_accessibility_settings'`;
const read = (token: string) => request(k.server()).get(PATH).set(bearer(token));
const save = (token: string, body: object) =>
  request(k.server()).put(PATH).set(bearer(token)).send(body);

beforeAll(async () => {
  h = await createHarness({ valkeyDb: 12 });
  k = conversationKit(h, '9879');
  asha = await k.homeowner('Asha Access', 'homeowner');
  bina = await k.homeowner('Bina Access', 'homeowner');
  pro = await k.verifiedPro('Pro Access');
}, 180_000);
afterAll(async () => {
  await h?.close();
});

describe('SMC-29 /me/accessibility-preferences', () => {
  it('answers 404 while the switch is off, and keeps what was saved', async () => {
    await flag(true);
    await save(asha.token, CHOICE).expect(200);
    await flag(false);
    await read(asha.token).expect(404);
    await save(asha.token, { ...CHOICE, text_step: 0 }).expect(404);
    await flag(true);
    expect((await read(asha.token).expect(200)).body).toEqual(CHOICE);
  });

  it('gives an account that never saved anything the values that follow the device', async () => {
    const res = await read(bina.token).expect(200);
    expect(AccessibilityPrefs.parse(res.body)).toEqual(DEFAULT_ACCESSIBILITY_PREFS);
  });

  it('works for a professional as well, and a second save replaces the first', async () => {
    await save(pro.token, CHOICE).expect(200);
    const next = { ...CHOICE, motion: 'full', text_step: 1 };
    expect((await save(pro.token, next).expect(200)).body).toEqual(next);
    expect((await read(pro.token).expect(200)).body).toEqual(next);
    const rows = await h.db
      .sql`SELECT 1 FROM accessibility_preferences WHERE user_id = ${pro.userId}`;
    expect(rows).toHaveLength(1);
  });

  it("never touches another member's record, whatever id is sent", async () => {
    await save(asha.token, CHOICE).expect(200);
    await save(bina.token, { ...CHOICE, text_step: 1, user_id: asha.userId }).expect(400);
    await request(k.server())
      .put(`${PATH}?user_id=${asha.userId}`)
      .set(bearer(bina.token))
      .send({ ...CHOICE, text_step: 1 });
    await request(k.server())
      .put(`${PATH}/${asha.userId}`)
      .set(bearer(bina.token))
      .send({ ...CHOICE, text_step: 1 })
      .expect(404);
    expect((await read(asha.token).expect(200)).body).toEqual(CHOICE);
  });

  it('answers 401 signed out, and 400 for a value outside the list', async () => {
    await request(k.server()).get(PATH).expect(401);
    await request(k.server()).put(PATH).send(CHOICE).expect(401);
    for (const bad of [{ ...CHOICE, text_step: 3 }, { ...CHOICE, motion: 'never' }, {}]) {
      const res = await save(asha.token, bad).expect(400);
      expect(errorOf(res.body).code).toBe('VALIDATION_FAILED');
    }
  });

  it("works with the web page's cookie, and refuses a write another site could forge", async () => {
    await setWebSignin(h, true);
    const web = await webSignIn(h, '+919879000099', { consent: true });
    const put = () => request(k.server()).put(PATH).set('Cookie', web.cookie).send(CHOICE);
    await put().expect(403);
    await put().set('Origin', 'https://elsewhere.example').set(CSRF_HEADER, web.csrf).expect(403);
    await put().set('Origin', WEB_ORIGIN).set(CSRF_HEADER, web.csrf).expect(200);
    const read = await request(k.server()).get(PATH).set('Cookie', web.cookie).expect(200);
    expect(read.body).toEqual(CHOICE);
  });

  it('lets a suspended member read but not change', async () => {
    await h.db.sql`UPDATE users SET status = 'suspended', suspended_at = now(),
                           suspension_reason_code = 'other' WHERE id = ${bina.userId}`;
    await read(bina.token).expect(200);
    await save(bina.token, CHOICE).expect(403);
    await h.db.sql`UPDATE users SET status = 'active', suspended_at = NULL,
                           suspension_reason_code = NULL WHERE id = ${bina.userId}`;
  });
});
