import { ErrorEnvelope, OtpVerifyResult, RegistrationState } from '@tatva/contracts';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { DevLogSmsSender } from '../src/modules/auth/sms/dev-log.sender';
import { SMS_SENDER } from '../src/modules/auth/sms/sms-sender';
import { createHarness, type Harness } from './harness';
import { bearer, memberFactory } from './member';

/**
 * HZ-01: professional registration v2 (service areas by locality or pincode, travel limit, remote,
 * budget bands, languages, up to five styles). The routes answer 404 while the switch is off, write
 * only the caller's own profile, audit counts and never the pincodes, and share one write bucket.
 */
let h: Harness;
let member: ReturnType<typeof memberFactory>;
const server = () => h.app.getHttpServer();
const code = (body: unknown) => ErrorEnvelope.parse(body).error.code;
const setting = (key: string, value: unknown) =>
  h.db.sql`INSERT INTO settings (key, value, description)
           VALUES (${key}, ${JSON.stringify(value)}::jsonb, 'test')
           ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`;
const switchV2 = (enabled: boolean) => setting('features.mvx_pro_registration_v2', { enabled });

let localityIds: string[];
let styleIds: string[];
let categoryId: (slug: string) => Promise<string>;

beforeAll(async () => {
  h = await createHarness({ valkeyDb: 5 });
  member = memberFactory(h, '97641');
  localityIds = (
    await h.db.sql<{ id: string }[]>`SELECT id FROM localities WHERE active ORDER BY slug LIMIT 3`
  ).map((r) => r.id);
  styleIds = (
    await h.db.sql<{ id: string }[]>`
      UPDATE styles SET status = 'active'
      WHERE id IN (SELECT id FROM styles ORDER BY sort_order LIMIT 6) RETURNING id`
  ).map((r) => r.id);
  categoryId = async (slug) =>
    (await h.db.sql<{ id: string }[]>`SELECT id FROM categories WHERE slug = ${slug}`)[0]!.id;
});
afterAll(async () => {
  await h?.close();
});
beforeEach(async () => {
  await h.valkey.flushdb();
  await switchV2(true);
});

async function pro(name: string) {
  const m = await member(name);
  await request(server())
    .post('/api/v1/professionals/me')
    .set(bearer(m.token))
    .send({ primary_category_id: await categoryId('interior-designers') })
    .expect(201);
  return m;
}
const areas = (token: string, body: object) =>
  request(server()).put('/api/v1/professionals/me/areas').set(bearer(token)).send(body);
const prefs = (token: string, body: object) =>
  request(server()).put('/api/v1/professionals/me/preferences').set(bearer(token)).send(body);
const state = async (token: string) =>
  RegistrationState.parse(
    (
      await request(server())
        .get('/api/v1/professionals/me/registration')
        .set(bearer(token))
        .expect(200)
    ).body,
  );

describe('HZ-01 registration v2', () => {
  it('is hidden (404) on every route while the switch is off', async () => {
    const m = await pro('Off Switch');
    await switchV2(false);
    await request(server())
      .get('/api/v1/professionals/me/registration')
      .set(bearer(m.token))
      .expect(404);
    await areas(m.token, {
      locality_ids: [],
      pincodes: ['122002'],
      travel_limit_km: 10,
      remote_ok: false,
    }).expect(404);
    await prefs(m.token, { budget_bands: ['under_5l'], languages: ['en'], style_ids: [] }).expect(
      404,
    );
  });

  it('starts with areas as the next step and lists what is missing', async () => {
    const m = await pro('Fresh Draft');
    const s = await state(m.token);
    expect(s.status).toBe('draft');
    expect(s.next_step).toBe('areas');
    expect(s.missing).toEqual(['service_area', 'budget_bands', 'languages']);
    expect(s.registration_number_requested).toBe(false);
  });

  it('saves localities and pincodes with a travel limit, then moves to budget', async () => {
    const m = await pro('Area Saver');
    const res = await areas(m.token, {
      locality_ids: localityIds.slice(0, 2),
      pincodes: ['122002', '560001'],
      travel_limit_km: 25,
      remote_ok: true,
    }).expect(200);
    const s = RegistrationState.parse(res.body);
    expect(s.locality_ids.sort()).toEqual(localityIds.slice(0, 2).sort());
    expect(s.pincodes.sort()).toEqual(['122002', '560001']);
    expect(s.travel_limit_km).toBe(25);
    expect(s.remote_ok).toBe(true);
    expect(s.next_step).toBe('budget');
    expect(s.missing).not.toContain('service_area');
    // A second save replaces, never appends.
    const again = RegistrationState.parse(
      (
        await areas(m.token, {
          locality_ids: [],
          pincodes: ['400001'],
          travel_limit_km: null,
          remote_ok: false,
        }).expect(200)
      ).body,
    );
    expect(again.locality_ids).toEqual([]);
    expect(again.pincodes).toEqual(['400001']);
    expect(again.travel_limit_km).toBeNull();
  });

  it('refuses bad pincodes, duplicates, an empty list, more than 30 areas and an odd travel limit', async () => {
    const m = await pro('Bad Areas');
    const bad = async (body: object) => code((await areas(m.token, body).expect(400)).body);
    const base = { locality_ids: [], travel_limit_km: 10, remote_ok: false };
    expect(await bad({ ...base, pincodes: ['012345'] })).toBe('VALIDATION_FAILED');
    expect(await bad({ ...base, pincodes: ['12200'] })).toBe('VALIDATION_FAILED');
    expect(await bad({ ...base, pincodes: ['122002', '122002'] })).toBe('VALIDATION_FAILED');
    expect(await bad({ ...base, pincodes: [] })).toBe('VALIDATION_FAILED');
    const many = Array.from({ length: 31 }, (_, i) => String(110001 + i));
    expect(await bad({ ...base, pincodes: many })).toBe('VALIDATION_FAILED');
    expect(await bad({ ...base, pincodes: ['122002'], travel_limit_km: 7 })).toBe(
      'VALIDATION_FAILED',
    );
    expect(await bad({ ...base, pincodes: ['122002'], extra: 1 })).toBe('VALIDATION_FAILED');
  });

  it('refuses an inactive locality', async () => {
    const m = await pro('Closed Locality');
    const [closed] = await h.db.sql<{ id: string }[]>`
      INSERT INTO localities (slug, name, active) VALUES ('hz01-closed', 'HZ01 Closed', false) RETURNING id`;
    const res = await areas(m.token, {
      locality_ids: [closed!.id],
      pincodes: [],
      travel_limit_km: null,
      remote_ok: false,
    }).expect(422);
    expect(code(res.body)).toBe('CATEGORY_INACTIVE');
  });

  it('saves budget bands, languages and up to five styles, and completes the draft', async () => {
    const m = await pro('Pref Saver');
    await areas(m.token, {
      locality_ids: [],
      pincodes: ['122002'],
      travel_limit_km: 10,
      remote_ok: false,
    }).expect(200);
    const s = RegistrationState.parse(
      (
        await prefs(m.token, {
          budget_bands: ['5_to_15l', '15_to_40l', '5_to_15l'],
          languages: ['hi', 'en'],
          style_ids: styleIds.slice(0, 5),
        }).expect(200)
      ).body,
    );
    expect(s.budget_bands.sort()).toEqual(['15_to_40l', '5_to_15l']);
    expect(s.languages.sort()).toEqual(['en', 'hi']);
    expect(s.style_ids.sort()).toEqual(styleIds.slice(0, 5).sort());
    expect(s.missing).toEqual([]);
  });

  it('refuses six styles, an unknown band or language, and an inactive style', async () => {
    const m = await pro('Bad Prefs');
    const bad = async (body: object) => code((await prefs(m.token, body).expect(400)).body);
    const ok = { budget_bands: ['under_5l'], languages: ['en'], style_ids: [] as string[] };
    expect(await bad({ ...ok, style_ids: styleIds.slice(0, 6) })).toBe('VALIDATION_FAILED');
    expect(await bad({ ...ok, budget_bands: ['crore_plus'] })).toBe('VALIDATION_FAILED');
    expect(await bad({ ...ok, languages: ['fr'] })).toBe('VALIDATION_FAILED');
    expect(await bad({ ...ok, budget_bands: [] })).toBe('VALIDATION_FAILED');
    const [draft] = await h.db.sql<{ id: string }[]>`
      SELECT id FROM styles WHERE status <> 'active' LIMIT 1`;
    if (draft) expect(await bad({ ...ok, style_ids: [draft.id] })).toBe('VALIDATION_FAILED');
  });

  // AC-2: the phone and the website are two sessions of one account reading one draft.
  it.each([1, 2, 3, 4, 5])(
    'run %i: a draft saved on one surface resumes on the other',
    async (n) => {
      const phone = await pro(`Two Surfaces ${'ABCDE'[n - 1]}`);
      const [user] = await h.db.sql<{ phone: string }[]>`
      SELECT phone FROM users WHERE id = ${phone.userId}`;
      const number = user!.phone.slice(-10);
      // A second sign-in of the same number, past the resend cooldown.
      await h.valkey.flushdb();
      await request(server()).post('/api/v1/auth/otp/request').send({ phone: number }).expect(202);
      const sms = h.app.get<DevLogSmsSender>(SMS_SENDER);
      const web = OtpVerifyResult.parse(
        (
          await request(server())
            .post('/api/v1/auth/otp/verify')
            .send({ phone: number, code: sms.sent.at(-1)!.code })
            .expect(200)
        ).body,
      ).session.token;
      expect(web).not.toBe(phone.token);
      // Odd runs start on the phone, even runs on the website.
      const [first, second] = n % 2 ? [phone.token, web] : [web, phone.token];
      await areas(first, {
        locality_ids: [],
        pincodes: ['122002'],
        travel_limit_km: 10,
        remote_ok: true,
      }).expect(200);
      const resumed = await state(second);
      expect(resumed).toMatchObject({
        status: 'draft',
        next_step: 'budget',
        pincodes: ['122002'],
        travel_limit_km: 10,
        remote_ok: true,
      });
      await prefs(second, { budget_bands: ['under_5l'], languages: ['en'], style_ids: [] }).expect(
        200,
      );
      expect((await state(first)).missing).toEqual([]);
    },
  );

  // AC-7: what an app from before HZ-01 sends, with the switch on.
  it('takes an older app payload without the new fields, and keeps the new facts', async () => {
    const m = await pro('Older App');
    await areas(m.token, {
      locality_ids: [],
      pincodes: ['122002'],
      travel_limit_km: 5,
      remote_ok: false,
    }).expect(200);
    const patch = await request(server())
      .patch('/api/v1/professionals/me')
      .set(bearer(m.token))
      .send({ business_name: 'TEST Older App Studio' });
    expect(patch.status).toBe(200);
    await request(server())
      .put('/api/v1/professionals/me/localities')
      .set(bearer(m.token))
      .send({ all_gurugram: true })
      .expect(200);
    await request(server()).get('/api/v1/professionals/me').set(bearer(m.token)).expect(200);
    const kept = await state(m.token);
    expect(kept.pincodes).toEqual(['122002']);
    expect(kept.travel_limit_km).toBe(5);
  });

  it('flags a trade that needs a registration number (COA for architects)', async () => {
    const m = await member('Archi Tect');
    await request(server())
      .post('/api/v1/professionals/me')
      .set(bearer(m.token))
      .send({
        primary_category_id: await categoryId('architects'),
        coa_registration_no: 'CA/2016/54321',
      })
      .expect(201);
    expect((await state(m.token)).registration_number_requested).toBe(true);
  });

  it('refuses a malformed COA or GST number in 4 of 4 cases, and takes an older two-digit year', async () => {
    const m = await member('Archi Older');
    const primary_category_id = await categoryId('architects');
    const send = (extra: object) =>
      request(server())
        .post('/api/v1/professionals/me')
        .set(bearer(m.token))
        .send({ primary_category_id, coa_registration_no: 'CA/92/14865', ...extra });
    for (const extra of [
      { coa_registration_no: '12345' },
      { coa_registration_no: 'CA-2016-54321' },
      { gstin: '06ABCDE1234F1X5' },
      { gstin: '061234567890123' },
    ]) {
      const res = await send(extra);
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_FAILED');
    }
    await send({ gstin: '06ABCDE1234F1Z5' }).expect(201);
  });

  it('needs the professional role and a signed-in member', async () => {
    const home = await member('Home Owner', 'homeowner');
    await request(server())
      .get('/api/v1/professionals/me/registration')
      .set(bearer(home.token))
      .expect(403);
    await request(server()).get('/api/v1/professionals/me/registration').expect(401);
    await areas('not-a-token', {
      locality_ids: [],
      pincodes: ['122002'],
      travel_limit_km: 10,
      remote_ok: false,
    }).expect(401);
  });

  it('audits counts only, never the pincodes themselves', async () => {
    const m = await pro('Audit Check');
    await areas(m.token, {
      locality_ids: [],
      pincodes: ['560034'],
      travel_limit_km: 5,
      remote_ok: false,
    }).expect(200);
    const rows = await h.db.sql<{ action: string; after: unknown }[]>`
      SELECT action, after FROM audit_log
      WHERE actor_id = ${m.userId} AND action = 'professional.areas_update'`;
    expect(rows).toHaveLength(1);
    expect(rows[0]!.after).toMatchObject({ pincode_count: 1, locality_count: 0 });
    expect(JSON.stringify(rows)).not.toContain('560034');
  });

  it('limits registration writes to 30 a minute per member, across both routes', async () => {
    const m = await pro('Rate Limited');
    const body = { locality_ids: [], pincodes: ['122002'], travel_limit_km: 10, remote_ok: false };
    for (let i = 0; i < 20; i++) await areas(m.token, body).expect(200);
    for (let i = 0; i < 10; i++)
      await prefs(m.token, { budget_bands: ['under_5l'], languages: ['en'], style_ids: [] }).expect(
        200,
      );
    const res = await areas(m.token, body).expect(429);
    expect(code(res.body)).toBe('RATE_LIMITED');
    // Another member has a bucket of their own.
    const other = await pro('Other Member');
    await areas(other.token, body).expect(200);
  });
});
