import { DirectoryList, ProfessionalList } from '@tatva/contracts';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHarness, type Harness } from './harness';
import { bearer, memberFactory } from './member';

/**
 * HZ-06 directory v2: `POST /professionals/directory` adds hard filters (budget band, languages,
 * styles, reply time, pincode) that exclude and never rank, and each card says why it is shown.
 * The older list keeps its exact shape. TEST FIXTURES only.
 */
let h: Harness;
let categoryId: string;
const pros: Record<'a' | 'b' | 'c', { id: string; slug: string }> = {} as never;
const server = () => h.app.getHttpServer();
const setting = (key: string, value: unknown) =>
  h.db
    .sql`INSERT INTO settings (key, value, description) VALUES (${key}, ${JSON.stringify(value)}::jsonb, 'test')
           ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`;
const dir = (body: object) => request(server()).post('/api/v1/professionals/directory').send(body);
const slugs = (body: unknown) =>
  DirectoryList.parse(body)
    .data.map((c) => c.slug)
    .filter((s) => Object.values(pros).some((p) => p.slug === s))
    .sort();

beforeAll(async () => {
  h = await createHarness({ valkeyDb: 12 });
  const member = memberFactory(h, '92360');
  const [cat] = await h.db.sql<
    { id: string }[]
  >`SELECT id FROM categories WHERE slug = 'carpenters'`;
  categoryId = cat!.id;
  const [style] = await h.db.sql<{ id: string }[]>`SELECT id FROM styles ORDER BY slug LIMIT 1`;
  for (const k of ['a', 'b', 'c'] as const) {
    const m = await member(`TEST Directory Pro ${k.toUpperCase()}`);
    await request(server())
      .post('/api/v1/professionals/me')
      .set(bearer(m.token))
      .send({ primary_category_id: categoryId })
      .expect(201);
    const [row] = await h.db.sql<{ id: string; slug: string }[]>`
      SELECT id, slug FROM professionals WHERE user_id = ${m.userId}`;
    pros[k] = row!;
  }
  // a: 5 to 15 lakh, Hindi and English, replies fast (12 measured), pincode 560034, the style.
  // b: under 5 lakh, English only, 3 replies (too few to measure; the database keeps no median).
  // c: 5 to 15 lakh, Tamil, no replies measured.
  await h.db.sql`UPDATE professionals SET verification_status = 'verified', verified_at = now()
                  WHERE id = ANY(${Object.values(pros).map((p) => p.id)}::uuid[])`;
  await h.db.sql`UPDATE professionals SET budget_bands = '{5_to_15l}', languages = '{hi,en}',
                   first_reply_median_s = 3600 * 5, first_reply_sample_size = 12 WHERE id = ${pros.a.id}`;
  await h.db.sql`UPDATE professionals SET budget_bands = '{under_5l}', languages = '{en}',
                   first_reply_median_s = NULL, first_reply_sample_size = 3 WHERE id = ${pros.b.id}`;
  await h.db.sql`UPDATE professionals SET budget_bands = '{5_to_15l}', languages = '{ta}'
                  WHERE id = ${pros.c.id}`;
  await h.db
    .sql`INSERT INTO professional_pincodes (professional_id, pincode) VALUES (${pros.a.id}, '560034')`;
  if (style)
    await h.db
      .sql`INSERT INTO professional_styles (professional_id, style_id) VALUES (${pros.a.id}, ${style.id})`;
  await h.db.sql`INSERT INTO professional_rates (professional_id, basis, amount_min_paise)
                 VALUES (${pros.a.id}, 'per_sqft', 150000), (${pros.a.id}, 'per_project', 9000000)`;
});

afterAll(async () => {
  if (h) await setting('features.mvx_directory_v2', { enabled: false });
  await h?.close();
});

describe('HZ-06 directory v2', () => {
  it('is 404 while the switch is off, and the older list keeps its exact card shape', async () => {
    await setting('features.mvx_directory_v2', { enabled: false });
    await dir({ category: 'carpenters' }).expect(404);
    const old = await request(server())
      .get('/api/v1/professionals?category=carpenters')
      .expect(200);
    // Strict parse: no v2 field leaks into the old response.
    ProfessionalList.parse(old.body);
    expect(Object.keys(old.body.data[0] ?? {})).not.toContain('why');
  });

  it('hard filters exclude: budget, language, reply time (10 or more replies), pincode', async () => {
    await setting('features.mvx_directory_v2', { enabled: true });
    const base = { category: 'carpenters', limit: 50 };
    expect(slugs((await dir(base).expect(200)).body)).toEqual(
      [pros.a.slug, pros.b.slug, pros.c.slug].sort(),
    );
    expect(slugs((await dir({ ...base, budget_band: '5_to_15l' }).expect(200)).body)).toEqual(
      [pros.a.slug, pros.c.slug].sort(),
    );
    expect(slugs((await dir({ ...base, languages: ['hi', 'ta'] }).expect(200)).body)).toEqual(
      [pros.a.slug, pros.c.slug].sort(),
    );
    // b has 3 replies only: not measured, so it does not qualify.
    expect(slugs((await dir({ ...base, responds_within: 24 }).expect(200)).body)).toEqual([
      pros.a.slug,
    ]);
    expect(slugs((await dir({ ...base, pincode: '560034' }).expect(200)).body)).toEqual([
      pros.a.slug,
    ]);
    const count = await dir({ ...base, budget_band: '5_to_15l', count_only: true }).expect(200);
    expect(count.body.count).toBeGreaterThanOrEqual(2);
  });

  it('each card says why it is shown, with price, reply time and the filter lines', async () => {
    await setting('features.mvx_directory_v2', { enabled: true });
    const res = await dir({
      category: 'carpenters',
      budget_band: '5_to_15l',
      languages: ['hi'],
      pincode: '560034',
      limit: 50,
    }).expect(200);
    const body = DirectoryList.parse(res.body);
    const a = body.data.find((c) => c.slug === pros.a.slug)!;
    expect(a.why.length).toBeGreaterThan(0);
    expect(a.why.length).toBeLessThanOrEqual(3);
    expect(a.why).toEqual([
      'Serves 560034',
      'Carpenter is their main trade',
      'Takes 5 to 15 lakh rupees projects',
    ]);
    expect(a.price_from_paise).toBe(150000);
    expect(a.price_basis).toBe('per_sqft');
    expect(a.reply_hours).toBe(5);
    expect(body.meta!.ordering_explained).toMatch(/No one pays to appear higher\.$/);
    expect(body.meta!.filter_lines).toEqual(
      expect.arrayContaining([
        'Budget: 5 to 15 lakh rupees',
        'Speaks: Hindi',
        'Serves pincode 560034',
      ]),
    );
    for (const c of body.data) expect(c.why.length).toBeGreaterThan(0);
  });

  it('refuses a bad pincode or an unknown key (400)', async () => {
    await setting('features.mvx_directory_v2', { enabled: true });
    await dir({ pincode: '012345' }).expect(400);
    await dir({ years_min: 4 }).expect(400);
    await dir({ rating_min: 4 }).expect(400);
  });
});
