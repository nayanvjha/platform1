import { professionalCompleteSql } from '@tatva/db';
import { ProfessionalList, ProfileCompleteness } from '@tatva/contracts';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHarness, type Harness } from './harness';
import { bearer, memberFactory } from './member';

/**
 * HZ-02 part 3 (FR-3, AC-1): while `mvx_pro_gate` is on, the directory, the counts and a profile's
 * public page list only verified professionals who meet the published minimum. The SQL rule
 * (`professionalCompleteSql`) and the checklist (`profileMinimum`, through
 * `GET /professionals/me/completeness`) agree on every fixture. TEST FIXTURES only.
 */
let h: Harness;
let token: string;
let userId: string;
let proId: string;
let slug: string;
let categoryId: string;
const server = () => h.app.getHttpServer();
const setting = (key: string, value: unknown) =>
  h.db
    .sql`INSERT INTO settings (key, value, description) VALUES (${key}, ${JSON.stringify(value)}::jsonb, 'test')
           ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`;

const sqlComplete = async () => {
  const [r] = await h.db.sql<{ ok: boolean }[]>`
    SELECT ${h.db.sql.unsafe(professionalCompleteSql('pr'))} AS ok FROM professionals pr
     WHERE pr.id = ${proId}`;
  return r!.ok;
};
const checklist = async () =>
  ProfileCompleteness.parse(
    (
      await request(server())
        .get('/api/v1/professionals/me/completeness')
        .set(bearer(token))
        .expect(200)
    ).body,
  );
/** Every page of the carpenters list, so the answer does not depend on where the profile sorts. */
const listed = async () => {
  let cursor: string | null = null;
  do {
    const q: string = cursor ? `&cursor=${encodeURIComponent(cursor)}` : '';
    const body = ProfessionalList.parse(
      (
        await request(server())
          .get(`/api/v1/professionals?category=carpenters&limit=50${q}`)
          .expect(200)
      ).body,
    );
    if (body.data.some((c) => c.slug === slug)) return true;
    cursor = body.next_cursor;
  } while (cursor);
  return false;
};
const count = async () =>
  (
    await request(server())
      .get('/api/v1/professionals?category=carpenters&count_only=true')
      .expect(200)
  ).body.count as number;

async function file(purpose: 'cover' | 'portfolio', key: string): Promise<string> {
  const [f] = await h.db.sql<{ id: string }[]>`
    INSERT INTO files (owner_user_id, purpose, storage_key, mime, size_bytes, scan_status,
                       moderation_status, exif_stripped, width, height, variants)
    VALUES (${userId}, ${purpose}::file_purpose, ${key}, 'image/jpeg', 300, 'clean', 'approved',
            true, 800, 600, ${JSON.stringify({ display: `${key}-display` })}::jsonb)
    RETURNING id`;
  return f!.id;
}

beforeAll(async () => {
  h = await createHarness({ valkeyDb: 10 });
  const pro = await memberFactory(h, '92340')('TEST Gate Pro');
  token = pro.token;
  userId = pro.userId;
  const [cat] = await h.db.sql<
    { id: string }[]
  >`SELECT id FROM categories WHERE slug = 'carpenters'`;
  categoryId = cat!.id;
  await request(server())
    .post('/api/v1/professionals/me')
    .set(bearer(token))
    .send({ primary_category_id: categoryId })
    .expect(201);
  const [row] = await h.db.sql<{ id: string; slug: string }[]>`
    SELECT id, slug FROM professionals WHERE user_id = ${userId}`;
  proId = row!.id;
  slug = row!.slug;
  await h.db.sql`UPDATE professionals SET verification_status = 'verified', verified_at = now()
                  WHERE id = ${proId}`;
  await setting('features.mvx_pro_completeness', { enabled: true });
});

afterAll(async () => {
  if (h) {
    await setting('features.mvx_pro_gate', { enabled: false });
    await setting('features.mvx_pro_completeness', { enabled: false });
  }
  await h?.close();
});

describe('HZ-02 directory gate', () => {
  it('with the switch off, a verified but incomplete profile stays listed (old behaviour)', async () => {
    await setting('features.mvx_pro_gate', { enabled: false });
    expect((await checklist()).missing.length).toBe(7);
    expect(await listed()).toBe(true);
    await request(server()).get(`/api/v1/professionals/${slug}`).expect(200);
  });

  it('with the switch on, the incomplete profile leaves the list, the count and its page (404)', async () => {
    await setting('features.mvx_pro_gate', { enabled: false });
    const before = await count();
    await setting('features.mvx_pro_gate', { enabled: true });
    expect(await listed()).toBe(false);
    expect(await count()).toBe(before - 1);
    await request(server()).get(`/api/v1/professionals/${slug}`).expect(404);
    await request(server()).get(`/api/v1/professionals/${slug}/extras`).expect(404);
  });

  it('the SQL rule and the checklist agree item by item, and completing the last item lists the profile', async () => {
    await setting('features.mvx_pro_gate', { enabled: true });
    const agree = async (expectComplete: boolean) => {
      const c = await checklist();
      expect(await sqlComplete()).toBe(c.missing.length === 0);
      expect(c.missing.length === 0).toBe(expectComplete);
    };
    await agree(false);

    const [loc] = await h.db.sql<
      { id: string }[]
    >`SELECT id FROM localities ORDER BY sort_order LIMIT 1`;
    await h.db.sql`
      UPDATE professionals
         SET headline = ${'H'.repeat(10)}, bio = ${'b'.repeat(80)},
             budget_bands = '{under_5l}', languages = '{en}',
             cover_file_id = ${await file('cover', 'k-gate-cover')}
       WHERE id = ${proId}`;
    await h.db.sql`INSERT INTO professional_localities (professional_id, locality_id)
                   VALUES (${proId}, ${loc!.id}) ON CONFLICT DO NOTHING`;
    const [project] = await h.db.sql<{ id: string }[]>`
      INSERT INTO portfolio_projects (professional_id, title, category_id, status,
                                      rights_confirmed_at, published_at)
      VALUES (${proId}, 'TEST Gate project', ${categoryId}, 'published', now(), now())
      RETURNING id`;
    for (const k of [1, 2]) {
      await h.db.sql`INSERT INTO portfolio_images (project_id, file_id, sort_order)
                     VALUES (${project!.id}, ${await file('portfolio', `k-gate-${k}`)}, ${k})`;
    }
    // Two ready photos: only project_photos is missing.
    expect((await checklist()).missing.map((m) => m.code)).toEqual(['project_photos']);
    await agree(false);
    expect(await listed()).toBe(false);

    await h.db.sql`INSERT INTO portfolio_images (project_id, file_id, sort_order)
                   VALUES (${project!.id}, ${await file('portfolio', 'k-gate-3')}, 3)`;
    await agree(true);
    expect(await listed()).toBe(true);
    await request(server()).get(`/api/v1/professionals/${slug}`).expect(200);
  });

  it('length boundaries match profileMinimum (headline 9/10, 80/81; about 79/80 and 400, the database refuses 401; spaces trimmed)', async () => {
    await setting('features.mvx_pro_gate', { enabled: true });
    const cases: [string, string, boolean][] = [
      ['H'.repeat(9), 'b'.repeat(80), false],
      ['H'.repeat(80), 'b'.repeat(80), true],
      ['H'.repeat(81), 'b'.repeat(80), false],
      ['H'.repeat(10), 'b'.repeat(79), false],
      ['H'.repeat(10), 'b'.repeat(400), true],
      [`  ${'H'.repeat(9)}  `, 'b'.repeat(80), false],
      ['H'.repeat(10), `\n${'b'.repeat(79)} `, false],
    ];
    for (const [headline, bio, ok] of cases) {
      await h.db
        .sql`UPDATE professionals SET headline = ${headline}, bio = ${bio} WHERE id = ${proId}`;
      const c = await checklist();
      expect({ headline: headline.length, bio: bio.length, ok: c.missing.length === 0 }).toEqual({
        headline: headline.length,
        bio: bio.length,
        ok,
      });
      expect(await sqlComplete()).toBe(ok);
    }
    // Back to complete; turning the switch off brings an incomplete profile straight back (rollback).
    await h.db.sql`UPDATE professionals SET headline = ${'H'.repeat(9)} WHERE id = ${proId}`;
    expect(await listed()).toBe(false);
    await setting('features.mvx_pro_gate', { enabled: false });
    expect(await listed()).toBe(true);
  });
});
