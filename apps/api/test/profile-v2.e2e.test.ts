import { CanonicalSlug, ProfessionalPage, ProfessionalProfile } from '@tatva/contracts';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHarness, type Harness } from './harness';
import { bearer, memberFactory } from './member';

/**
 * HZ-07 part 1: `GET /professionals/{slug}/page` returns the self-declared facts the profile page
 * v2 shows, public exactly when the profile is (one 404 body for every hidden cause, 301 from a
 * previous slug), 404 while `mvx_profile_v2` is off, never a private field, and the strict profile
 * unchanged. TEST FIXTURES only.
 */
let h: Harness;
let pro: { token: string; userId: string };
let slug: string;
let proId: string;
const server = () => h.app.getHttpServer();
const setting = (key: string, value: unknown) =>
  h.db
    .sql`INSERT INTO settings (key, value, description) VALUES (${key}, ${JSON.stringify(value)}::jsonb, 'test')
           ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`;
const page = (s = slug) => request(server()).get(`/api/v1/professionals/${s}/page`);
const PRIVATE = ['phone', 'email', 'address', 'gstin', 'coa_number', 'user_id', 'pan'];

beforeAll(async () => {
  h = await createHarness({ valkeyDb: 12 });
  const member = memberFactory(h, '92371');
  pro = await member('TEST Profile Page Pro');
  const [cat] = await h.db.sql<
    { id: string }[]
  >`SELECT id FROM categories WHERE slug = 'carpenters'`;
  await request(server())
    .post('/api/v1/professionals/me')
    .set(bearer(pro.token))
    .send({ primary_category_id: cat!.id })
    .expect(201);
  const [row] = await h.db.sql<{ id: string; slug: string }[]>`
    SELECT id, slug FROM professionals WHERE user_id = ${pro.userId}`;
  proId = row!.id;
  slug = row!.slug;
  // Ticked in another order than the page reads them, to prove the fixed order.
  await h.db.sql`UPDATE professionals
                    SET budget_bands = '{15_to_40l,under_5l}', languages = '{hi,en}',
                        travel_limit_km = 25, remote_ok = true, previous_slugs = '{page-old}'
                  WHERE id = ${proId}`;
  await h.db.sql`INSERT INTO professional_pincodes (professional_id, pincode)
                 VALUES (${proId}, '560038'), (${proId}, '110001')`;
  await h.db.sql`INSERT INTO professional_styles (professional_id, style_id)
                 SELECT ${proId}, id FROM styles WHERE status = 'active' ORDER BY slug LIMIT 2`;
});

afterAll(async () => {
  if (h) await setting('features.mvx_profile_v2', { enabled: false });
  await h?.close();
});

/** One 404 body for every hidden cause; only the per-request id differs. */
const same404 = (body: { error: Record<string, unknown> }) => ({
  ...body,
  error: { ...body.error, request_id: expect.any(String) as unknown },
});

describe('HZ-07 profile page facts', () => {
  it('is the same 404 while the profile is not public (unverified)', async () => {
    await setting('features.mvx_profile_v2', { enabled: true });
    const res = await page().expect(404);
    expect(res.body).toEqual(same404((await page('no-such-professional-xyz').expect(404)).body));
  });

  it('is 404 while the switch is off, even for a public profile', async () => {
    await h.db.sql`UPDATE professionals SET verification_status = 'verified', verified_at = now()
                    WHERE id = ${proId}`;
    await setting('features.mvx_profile_v2', { enabled: false });
    await page().expect(404);
    // The old page still works: the strict profile is unchanged and needs no switch.
    ProfessionalProfile.parse(
      (await request(server()).get(`/api/v1/professionals/${slug}`).expect(200)).body,
    );
  });

  it('returns the self-declared facts in a fixed order, cached for a minute, with no private field', async () => {
    await setting('features.mvx_profile_v2', { enabled: true });
    const res = await page().expect(200);
    expect(res.headers['cache-control']).toBe('public, max-age=60');
    const body = ProfessionalPage.parse(res.body);
    expect(body.budget_bands).toEqual(['under_5l', '15_to_40l']);
    expect(body.languages).toEqual(['en', 'hi']);
    expect(body.pincodes).toEqual(['110001', '560038']);
    expect(body.travel_limit_km).toBe(25);
    expect(body.remote_ok).toBe(true);
    const [styles] = await h.db.sql<{ n: number }[]>`
      SELECT least(count(*), 2)::int AS n FROM styles WHERE status = 'active'`;
    expect(body.styles.length).toBe(styles!.n);
    const text = JSON.stringify(res.body).toLowerCase();
    for (const k of PRIVATE) expect(text).not.toContain(`"${k}"`);
  });

  it('answers 301 from a previous slug', async () => {
    const res = await page('page-old').expect(301);
    expect(res.headers.location).toBe(`/api/v1/professionals/${slug}/page`);
    expect(CanonicalSlug.parse(res.body)).toEqual({ canonical_slug: slug });
  });

  it('answers the same 404 body for every hidden cause (AC-6)', async () => {
    const unknown = (await page('no-such-professional-xyz').expect(404)).body;
    await h.db
      .sql`UPDATE users SET status = 'suspended', suspended_at = now(), suspension_reason_code = 'other'
                   WHERE id = ${pro.userId}`;
    expect((await page().expect(404)).body).toEqual(same404(unknown));
    await h.db
      .sql`UPDATE users SET status = 'active', suspended_at = NULL, suspension_reason_code = NULL
                   WHERE id = ${pro.userId}`;
    await h.db.sql`UPDATE professionals SET verification_status = 'pending', verified_at = NULL
                    WHERE id = ${proId}`;
    expect((await page().expect(404)).body).toEqual(same404(unknown));
    await h.db.sql`UPDATE professionals SET verification_status = 'verified', verified_at = now()
                    WHERE id = ${proId}`;
    await page().expect(200);
    // Below the published minimum (this fixture has no published work), and hidden by Tatva staff.
    await setting('features.mvx_pro_gate', { enabled: true });
    expect((await page().expect(404)).body).toEqual(same404(unknown));
    await setting('features.mvx_pro_gate', { enabled: false });
    await page().expect(200);
    const [staff] = await h.db.sql<{ id: string }[]>`
      INSERT INTO staff (email, name, role) VALUES ('profile-v2@example.test', 'Ops', 'ops')
      RETURNING id`;
    await h.db.sql`UPDATE professionals
                      SET listing_hidden_at = now(), listing_hidden_by_staff_id = ${staff!.id}
                    WHERE id = ${proId}`;
    expect((await page().expect(404)).body).toEqual(same404(unknown));
    await h.db
      .sql`UPDATE professionals SET listing_hidden_at = NULL, listing_hidden_by_staff_id = NULL
                    WHERE id = ${proId}`;
    await page().expect(200);
  });
});
