import {
  ProfessionalExtras,
  ProfessionalPage,
  ProfessionalPreview,
  ProfessionalPreviewFacts,
  ProfessionalProfile,
} from '@tatva/contracts';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHarness, type Harness } from './harness';
import { bearer, memberFactory } from './member';

/**
 * HZ-02 part 2 (FR-4, AC-3, AC-6): `GET /professionals/me/preview` builds the owner's profile with
 * the same code as the public route, listed or not, under the preview banner. TEST FIXTURES only.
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
const preview = (token: string) =>
  request(server()).get('/api/v1/professionals/me/preview').set(bearer(token));

beforeAll(async () => {
  h = await createHarness({ valkeyDb: 7 });
  const member = memberFactory(h, '92330');
  pro = await member('TEST Preview Pro');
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
});

afterAll(async () => {
  if (h) await setting('features.mvx_pro_completeness', { enabled: false });
  await h?.close();
});

describe('HZ-02 profile preview', () => {
  it('is 404 while the switch is off', async () => {
    await setting('features.mvx_pro_completeness', { enabled: false });
    await preview(pro.token).expect(404);
  });

  it('shows the owner an unlisted profile that the public route still hides', async () => {
    await setting('features.mvx_pro_completeness', { enabled: true });
    await request(server()).get(`/api/v1/professionals/${slug}`).expect(404);
    const body = ProfessionalPreview.parse((await preview(pro.token).expect(200)).body);
    expect(body).toMatchObject({ preview_of: 'draft', banner: 'Only you can see this preview' });
    expect(body.profile.slug).toBe(slug);
  });

  it('FR-4: gives the owner the facts of the page clients see, listed or not', async () => {
    const facts = (token: string) =>
      request(server()).get('/api/v1/professionals/me/preview/facts').set(bearer(token));
    await setting('features.mvx_profile_v2', { enabled: true });
    await h.db.sql`UPDATE professionals SET budget_bands = '{5_to_15l}', languages = '{en}'
                    WHERE id = ${proId}`;
    await h.db.sql`
      INSERT INTO professional_rates (professional_id, basis, amount_min_paise, sort_order)
      VALUES (${proId}, 'per_day', 250000, 0)`;
    await request(server()).get(`/api/v1/professionals/${slug}/page`).expect(404);
    const mine = ProfessionalPreviewFacts.parse((await facts(pro.token).expect(200)).body);
    expect(mine.page).toMatchObject({ budget_bands: ['5_to_15l'], languages: ['en'] });
    expect(mine.extras.rates).toMatchObject([{ basis: 'per_day', amount_min_paise: 250000 }]);

    // Page v2 off: the page is left out, as it is for clients.
    await setting('features.mvx_profile_v2', { enabled: false });
    expect(
      ProfessionalPreviewFacts.parse((await facts(pro.token).expect(200)).body).page,
    ).toBeNull();
    await setting('features.mvx_profile_v2', { enabled: true });
    await setting('features.mvx_pro_completeness', { enabled: false });
    await facts(pro.token).expect(404);
    await setting('features.mvx_pro_completeness', { enabled: true });
  });

  it('once listed, the preview equals the public profile field for field (AC-3) and holds no private field (AC-6)', async () => {
    await setting('features.mvx_pro_completeness', { enabled: true });
    await h.db.sql`UPDATE professionals SET verification_status = 'verified', verified_at = now()
                    WHERE id = ${proId}`;
    const pub = ProfessionalProfile.parse(
      (
        await request(server())
          .get(`/api/v1/professionals/${slug}`)
          .set(bearer(pro.token))
          .expect(200)
      ).body,
    );
    const prev = ProfessionalPreview.parse((await preview(pro.token).expect(200)).body);
    expect(prev.profile).toEqual(pub);
    // Strict parse: the profile carries exactly the public fields, nothing private.
    expect(Object.keys(prev).sort()).toEqual(['banner', 'preview_of', 'profile']);
  });

  it('a professional account with no profile yet gets 404 not_started', async () => {
    await setting('features.mvx_pro_completeness', { enabled: true });
    const bare = await memberFactory(h, '92331')('TEST No Profile');
    const res = await preview(bare.token).expect(404);
    expect(JSON.stringify(res.body)).toContain('not_started');
  });

  it('answers 30 previews a minute, then 429 for that person only (section 11)', async () => {
    await setting('features.mvx_pro_completeness', { enabled: true });
    const keen = await memberFactory(h, '92332')('TEST Keen Previewer');
    const seen: number[] = [];
    for (let i = 0; i < 31; i++) seen.push((await preview(keen.token)).status);
    expect(seen.slice(0, 30)).not.toContain(429);
    expect(seen[30]).toBe(429);
    expect((await preview(pro.token)).status).toBe(200);
  });
});
