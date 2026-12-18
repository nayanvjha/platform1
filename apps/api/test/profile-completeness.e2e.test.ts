import { ProfileCompleteness } from '@tatva/contracts';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHarness, type Harness } from './harness';
import { bearer, memberFactory } from './member';

/**
 * HZ-02: `GET /professionals/me/completeness` lists what the profile still needs before the
 * directory lists it, worked out from the stored profile (nothing written). 404 while
 * `mvx_pro_completeness` is off. TEST FIXTURES only.
 */
let h: Harness;
let token: string;
let proId: string;
const server = () => h.app.getHttpServer();
const setting = (key: string, value: unknown) =>
  h.db
    .sql`INSERT INTO settings (key, value, description) VALUES (${key}, ${JSON.stringify(value)}::jsonb, 'test')
           ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`;
const get = () => request(server()).get('/api/v1/professionals/me/completeness').set(bearer(token));

beforeAll(async () => {
  h = await createHarness({ valkeyDb: 9 });
  const pro = await memberFactory(h, '92310')('TEST Complete Pro');
  token = pro.token;
  const [cat] = await h.db.sql<
    { id: string }[]
  >`SELECT id FROM categories WHERE slug = 'carpenters'`;
  await request(server())
    .post('/api/v1/professionals/me')
    .set(bearer(token))
    .send({ primary_category_id: cat!.id })
    .expect(201);
  const [row] = await h.db.sql<{ id: string }[]>`
    SELECT p.id FROM professionals p WHERE p.user_id = ${pro.userId}`;
  proId = row!.id;
});

afterAll(async () => {
  if (h) await setting('features.mvx_pro_completeness', { enabled: false });
  await h?.close();
});

describe('HZ-02 profile completeness', () => {
  it('is 404 while the switch is off', async () => {
    await setting('features.mvx_pro_completeness', { enabled: false });
    await get().expect(404);
  });

  it('a new profile needs all seven items and is hidden', async () => {
    await setting('features.mvx_pro_completeness', { enabled: true });
    const body = ProfileCompleteness.parse((await get().expect(200)).body);
    expect(body.missing.map((m) => m.code)).toEqual([
      'headline',
      'bio',
      'service_area',
      'budget_band',
      'language',
      'cover',
      'project_photos',
    ]);
    expect(body.visible).toBe(false);
    expect(body.reason_if_hidden).toMatch(/^Hidden: add a headline/);
    expect(body.rule).toMatch(/No one pays to appear higher\.$/);
  });

  it('reads the stored profile: filled facts leave the list, nothing is written', async () => {
    await setting('features.mvx_pro_completeness', { enabled: true });
    const [loc] = await h.db.sql<
      { id: string }[]
    >`SELECT id FROM localities ORDER BY sort_order LIMIT 1`;
    await h.db.sql`
      UPDATE professionals
         SET headline = 'TEST Carpentry for Gurugram homes',
             bio = ${'TEST bio. '.repeat(10)},
             budget_bands = '{under_5l}', languages = '{en}'
       WHERE id = ${proId}`;
    await h.db.sql`INSERT INTO professional_localities (professional_id, locality_id)
                   VALUES (${proId}, ${loc!.id}) ON CONFLICT DO NOTHING`;
    const [before] = await h.db.sql<{ items: string[] }[]>`
      SELECT profile_missing_items AS items FROM professionals WHERE id = ${proId}`;
    const body = ProfileCompleteness.parse((await get().expect(200)).body);
    expect(body.missing.map((m) => m.code)).toEqual(['cover', 'project_photos']);
    expect(body.reason_if_hidden).toBe('Hidden: add a logo or a cover picture.');
    const [after] = await h.db.sql<{ items: string[] }[]>`
      SELECT profile_missing_items AS items FROM professionals WHERE id = ${proId}`;
    expect(after!.items).toEqual(before!.items);
  });
});
