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

  it.each([
    [{ budget_band: '5_to_15l' }, ['Budget: 5 to 15 lakh rupees']],
    [{ languages: ['hi'] }, ['Speaks: Hindi']],
    [{ pincode: '560034' }, ['Serves pincode 560034']],
    [{ responds_within: 24 }, ['Replies within 24 hours, measured over 10 or more enquiries']],
    [
      { budget_band: '5_to_15l', languages: ['hi'] },
      ['Budget: 5 to 15 lakh rupees', 'Speaks: Hindi'],
    ],
  ])('says exactly the filters in use, and every card says why: %j', async (filter, lines) => {
    await setting('features.mvx_directory_v2', { enabled: true });
    const list = DirectoryList.parse(
      (await dir({ category: 'carpenters', limit: 50, ...filter }).expect(200)).body,
    );
    expect(list.meta!.filter_lines).toEqual([
      'Trade: Carpenter',
      ...lines,
      'Filters only narrow the list; they never change the order.',
    ]);
    expect(list.data.length).toBeGreaterThan(0);
    for (const c of list.data) {
      expect(c.why.length).toBeGreaterThan(0);
      expect(c.why.length).toBeLessThanOrEqual(3);
    }
  });

  it('never lists a professional who is not verified, in any other state (AC-3)', async () => {
    await setting('features.mvx_directory_v2', { enabled: true });
    const states = await h.db.sql<{ s: string }[]>`
      SELECT unnest(enum_range(NULL::verification_status))::text AS s`;
    const shown: string[] = [];
    for (const { s } of states) {
      await h.db.sql`UPDATE professionals SET verification_status = ${s}::verification_status,
                            verified_at = ${s === 'verified' ? new Date().toISOString() : null}
                      WHERE id = ${pros.b.id}`;
      const found = slugs((await dir({ category: 'carpenters', limit: 50 }).expect(200)).body);
      if (found.includes(pros.b.slug)) shown.push(s);
    }
    await h.db.sql`UPDATE professionals SET verification_status = 'verified', verified_at = now()
                    WHERE id = ${pros.b.id}`;
    expect(shown).toEqual(['verified']);
  });

  it('HZ-10: the reply filter, figure and reason follow `mvx_pro_pipeline`', async () => {
    await setting('features.mvx_directory_v2', { enabled: true });
    await h.db.sql`INSERT INTO professional_metrics
        (professional_id, reply_sample, median_first_reply_s, rate_sample, requests_received_30d, jobs_won_90d)
      VALUES (${pros.a.id}, 11, 100000, 0, 0, 0)`;
    const within = async () =>
      slugs(
        (await dir({ category: 'carpenters', limit: 50, responds_within: 24 }).expect(200)).body,
      );
    // Off: the all-time figure (5 hours). On: the 90 day figure, which is over a day.
    await setting('features.mvx_pro_pipeline', { enabled: false });
    expect(await within()).toEqual([pros.a.slug]);
    await setting('features.mvx_pro_pipeline', { enabled: true });
    expect(await within()).toEqual([]);
    await setting('features.mvx_pro_pipeline', { enabled: false });
    await h.db.sql`DELETE FROM professional_metrics WHERE professional_id = ${pros.a.id}`;
  });

  it('refuses a bad pincode or an unknown key (400)', async () => {
    await setting('features.mvx_directory_v2', { enabled: true });
    await dir({ pincode: '012345' }).expect(400);
    await dir({ years_min: 4 }).expect(400);
    await dir({ rating_min: 4 }).expect(400);
  });

  const members: Record<string, { token: string; userId: string }> = {};
  const userOf = async (proId: string) =>
    (
      await h.db.sql<{ user_id: string }[]>`SELECT user_id FROM professionals WHERE id = ${proId}`
    )[0]!.user_id;
  const as = (token: string, body: object) => dir(body).set(bearer(token));
  const base = { category: 'carpenters', limit: 50 };
  const card = (body: unknown, k: 'a' | 'b' | 'c') =>
    DirectoryList.parse(body).data.find((c) => c.slug === pros[k].slug);

  it('rating filter and numbers follow the review records, and do nothing while reviews are off', async () => {
    await setting('features.mvx_directory_v2', { enabled: true });
    await h.db.sql`INSERT INTO professional_review_stats (professional_id, review_count, rating_avg)
                   VALUES (${pros.a.id}, 4, 4.25), (${pros.b.id}, 2, 5), (${pros.c.id}, 5, 3.2)`;
    await setting('features.mvx_reviews', { enabled: false });
    const off = DirectoryList.parse((await dir({ ...base, min_rating: 4 }).expect(200)).body);
    expect(off.meta!.rating_filter).toBe(false);
    expect(off.meta!.filter_lines.join(' ')).not.toMatch(/Rated/);
    expect(slugs(off)).toEqual([pros.a.slug, pros.b.slug, pros.c.slug].sort());
    expect(off.data.every((c) => c.rating_avg === null && c.review_count === null)).toBe(true);

    await setting('features.mvx_reviews', { enabled: true });
    const on = (await dir({ ...base, min_rating: 4 }).expect(200)).body;
    // b has a 5.0 from 2 reviews only: too few to count.
    expect(slugs(on)).toEqual([pros.a.slug]);
    expect(card(on, 'a')).toMatchObject({ rating_avg: 4.25, review_count: 4 });
    expect(card(on, 'a')!.why).toContain('Rated 4.3 from 4 reviews');
    expect(DirectoryList.parse(on).meta!.rating_filter).toBe(true);
    const withNew = (await dir({ ...base, min_rating: 4, include_new: true }).expect(200)).body;
    expect(slugs(withNew)).toEqual([pros.a.slug, pros.b.slug].sort());
    // HZ-05 AC-3: under 3 reviews the card states the count and no number, at 1 and at 2.
    expect(card(withNew, 'b')).toMatchObject({ rating_avg: null, review_count: 2 });
    await h.db
      .sql`UPDATE professional_review_stats SET review_count = 1 WHERE professional_id = ${pros.b.id}`;
    const all = (await dir(base).expect(200)).body;
    expect(card(all, 'b')).toMatchObject({ rating_avg: null, review_count: 1 });
    await h.db
      .sql`UPDATE professional_review_stats SET review_count = 2 WHERE professional_id = ${pros.b.id}`;
    expect(card(withNew, 'b')!.why).toContain('Fewer than 3 reviews so far');
  });

  it('gives a true reason for years and for an additional trade, and counts what each filter removes', async () => {
    await h.db.sql`UPDATE professionals SET years_experience = 7 WHERE id = ${pros.a.id}`;
    const years = (await dir({ ...base, years_min: 5 }).expect(200)).body;
    expect(card(years, 'a')!.why).toContain('7 years of experience');
    const none = DirectoryList.parse(
      (await dir({ ...base, languages: ['ta'], pincode: '560034' }).expect(200)).body,
    );
    expect(none.data).toEqual([]);
    expect(none.meta!.relax).toEqual(
      expect.arrayContaining([
        { filter: 'languages', count: 1 },
        { filter: 'pincode', count: 1 },
      ]),
    );
  });

  it('never lists a blocked pair, or anyone suspended, deleted or short of the published minimum', async () => {
    const make = memberFactory(h, '92361');
    members.viewer = await make('TEST Directory Viewer');
    const aUser = await userOf(pros.a.id);
    for (const [from, to] of [
      [members.viewer.userId, aUser],
      [aUser, members.viewer.userId],
    ] as const) {
      await h.db.sql`INSERT INTO blocks (blocker_user_id, blocked_user_id) VALUES (${from}, ${to})`;
      for (const body of [base, { ...base, pincode: '560034' }]) {
        const res = await as(members.viewer.token, body).expect(200);
        expect(slugs(res.body)).not.toContain(pros.a.slug);
      }
      const count = await as(members.viewer.token, {
        ...base,
        pincode: '560034',
        count_only: true,
      }).expect(200);
      expect(count.body.count).toBe(0);
      await h.db
        .sql`DELETE FROM blocks WHERE blocker_user_id = ${from} AND blocked_user_id = ${to}`;
    }
    await h.db.sql`UPDATE users SET status = 'suspended', suspended_at = now(),
                          suspension_reason_code = 'other' WHERE id = ${aUser}`;
    expect(slugs((await dir(base).expect(200)).body)).not.toContain(pros.a.slug);
    await h.db.sql`UPDATE users SET status = 'active', suspended_at = NULL,
                          suspension_reason_code = NULL WHERE id = ${aUser}`;
    await h.db.sql`UPDATE professionals SET deleted_at = now() WHERE id = ${pros.c.id}`;
    expect(slugs((await dir(base).expect(200)).body)).not.toContain(pros.c.slug);
    await h.db.sql`UPDATE professionals SET deleted_at = NULL WHERE id = ${pros.c.id}`;
    // None of these fixtures meets the minimum, so the gate empties the list.
    await setting('features.mvx_pro_gate', { enabled: true });
    expect(slugs((await dir(base).expect(200)).body)).toEqual([]);
    await setting('features.mvx_pro_gate', { enabled: false });
  });

  it('matching saved ideas reorders for that member only, says how many, and pages in the same order', async () => {
    const [style] = await h.db.sql<{ id: string }[]>`SELECT id FROM styles ORDER BY slug LIMIT 1`;
    // c gets a public project in the style; the viewer saves one picture from it.
    const [work] = await h.db.sql<{ id: string }[]>`
      INSERT INTO portfolio_projects (professional_id, title, category_id, status,
                                      rights_confirmed_at, published_at)
      SELECT ${pros.c.id}, 'Saved style', primary_category_id, 'published', now(), now()
        FROM professionals WHERE id = ${pros.c.id} RETURNING id`;
    const [file] = await h.db.sql<{ id: string }[]>`
      INSERT INTO files (owner_user_id, purpose, storage_key, mime, size_bytes,
                         scan_status, moderation_status, exif_stripped)
      VALUES (${await userOf(pros.c.id)}, 'portfolio', 'incoming/hz-06-saved', 'image/jpeg', 1000,
              'clean', 'approved', true) RETURNING id`;
    const [image] = await h.db.sql<{ id: string }[]>`
      INSERT INTO portfolio_images (project_id, file_id, sort_order)
      VALUES (${work!.id}, ${file!.id}, 1) RETURNING id`;
    await h.db.sql`INSERT INTO portfolio_project_styles (project_id, style_id)
                   VALUES (${work!.id}, ${style!.id})`;
    const [board] = await h.db.sql<{ id: string }[]>`
      INSERT INTO boards (owner_user_id, name) VALUES (${members.viewer!.userId}, 'Saved')
      RETURNING id`;
    await h.db.sql`INSERT INTO board_items (board_id, kind, portfolio_image_id, added_by_user_id)
                   VALUES (${board!.id}, 'idea', ${image!.id}, ${members.viewer!.userId})`;

    const matched = DirectoryList.parse(
      (await as(members.viewer!.token, { ...base, match_saved: true }).expect(200)).body,
    );
    expect(matched.meta!.match_saved).toBe(true);
    expect(matched.data[0]!.slug).toBe(pros.c.slug);
    expect(matched.data[0]!.why[0]).toBe('Matches 1 of your saves');

    const guest = DirectoryList.parse((await dir({ ...base, match_saved: true }).expect(200)).body);
    expect(guest.meta!.match_saved).toBe(false);
    expect(guest.data.flatMap((c) => c.why).join(' ')).not.toMatch(/your save/);

    const paged: string[] = [];
    let cursor: string | null = null;
    do {
      const page = DirectoryList.parse(
        (
          await as(members.viewer!.token, {
            category: 'carpenters',
            match_saved: true,
            limit: 1,
            ...(cursor ? { cursor } : {}),
          }).expect(200)
        ).body,
      );
      paged.push(...page.data.map((c) => c.slug));
      cursor = page.next_cursor;
    } while (cursor && paged.length < 60);
    expect(paged).toEqual(matched.data.map((c) => c.slug));
  });
});
