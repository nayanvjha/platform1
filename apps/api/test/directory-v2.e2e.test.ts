import { DirectoryList, ProfessionalList } from '@tatva/contracts';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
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

// The searches of this file share one address: one test's never use up another's limit.
beforeEach(async () => {
  await h.valkey.flushdb();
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

  it('INT-01: a city keeps only who works there, says so, and counts what it hides', async () => {
    await setting('features.mvx_directory_v2', { enabled: true });
    const [far] = await h.db.sql<{ id: string }[]>`
      INSERT INTO localities (slug, name, city_slug, sort_order)
      VALUES ('test-directory-far', 'TEST Far Area', 'test-indore', 900) RETURNING id`;
    await h.db.sql`INSERT INTO professional_localities (professional_id, locality_id)
                   VALUES (${pros.b.id}, ${far!.id})`;
    const all = { category: 'carpenters', limit: 50 };
    const res = (await dir({ ...all, city: 'test-indore' }).expect(200)).body;
    expect(slugs(res)).toEqual([pros.b.slug]);
    const list = DirectoryList.parse(res);
    expect(list.data[0]!.why).toContain('Works in Test Indore');
    expect(list.meta!.filter_lines).toContain('City: Test Indore');
    expect(list.meta!.relax.find((r) => r.filter === 'city')!.count).toBeGreaterThan(1);
    const count = await dir({ ...all, city: 'test-indore', count_only: true }).expect(200);
    expect(count.body.count).toBe(1);
    // A cursor belongs to the city it was made with.
    const first = (await dir({ category: 'carpenters', limit: 1 }).expect(200)).body as {
      next_cursor: string;
    };
    await dir({
      category: 'carpenters',
      limit: 1,
      city: 'test-indore',
      cursor: first.next_cursor,
    }).expect(400);
    // An older app never sends a city, and is never answered with that filter.
    const old = DirectoryList.parse((await dir(all).expect(200)).body);
    expect(old.meta!.relax.map((r) => r.filter)).not.toContain('city');
    await dir({ ...all, city: 'Not A Slug' }).expect(400);
    await h.db.sql`DELETE FROM professional_localities WHERE locality_id = ${far!.id}`;
    await h.db.sql`DELETE FROM localities WHERE id = ${far!.id}`;
  });

  it('a city typed in the search is a place to work, when somebody works there', async () => {
    await setting('features.mvx_directory_v2', { enabled: true });
    const [area] = await h.db.sql<{ id: string }[]>`
      INSERT INTO localities (slug, name, city_slug, sort_order)
      VALUES ('test-directory-ranchi', 'TEST Ranchi Area', 'ranchi', 901) RETURNING id`;
    await h.db.sql`INSERT INTO professional_localities (professional_id, locality_id)
                   VALUES (${pros.b.id}, ${area!.id})`;
    const found = DirectoryList.parse(
      (await dir({ q: 'carpenter in Ranchi', limit: 50 }).expect(200)).body,
    );
    expect(found.data.map((c) => c.slug)).toEqual([pros.b.slug]);
    expect(found.meta!.filter_lines).toContain('City: Ranchi');
    expect(found.meta!.relax.map((r) => r.filter)).not.toContain('city');
    const count = await dir({ q: 'carpenter in Ranchi', count_only: true }).expect(200);
    expect(count.body.count).toBe(1);
    // Nobody works there: the trade is still answered, and no city is claimed.
    const none = DirectoryList.parse(
      (await dir({ q: 'carpenter in Bhopal', limit: 50 }).expect(200)).body,
    );
    expect(none.data.length).toBeGreaterThan(1);
    expect(none.meta!.filter_lines).toEqual([
      'Nobody here lists Bhopal as a place they work, so these are from other places.',
    ]);
    // The phone sends the trade as a filter and leaves only the city in the words.
    const split = DirectoryList.parse(
      (await dir({ q: 'bhopal', category: 'carpenters', limit: 50 }).expect(200)).body,
    );
    expect(split.data.length).toBeGreaterThan(1);
    expect(split.meta!.filter_lines[0]).toBe(
      'Nobody here lists Bhopal as a place they work, so these are from other places.',
    );
    expect(split.meta!.result_count).toBe(split.data.length);
    // A person's or firm's name beside the city is still found.
    await h.db
      .sql`UPDATE professionals SET business_name = 'Rawat Interiors' WHERE id = ${pros.c.id}`;
    const named = DirectoryList.parse((await dir({ q: 'rawat bhopal' }).expect(200)).body);
    expect(named.data.map((c) => c.slug)).toEqual([pros.c.slug]);
    expect(named.meta!.filter_lines[0]).toMatch(/^Nobody here lists Bhopal/);
    await h.db.sql`UPDATE professionals SET business_name = NULL WHERE id = ${pros.c.id}`;
    // With no trade there is nothing to answer from elsewhere.
    expect((await dir({ q: 'bhopal' }).expect(200)).body.data).toEqual([]);
    // The city alone.
    expect(slugs((await dir({ q: 'ranchi' }).expect(200)).body)).toEqual([pros.b.slug]);
    // A business named after the city, working elsewhere, is still found by its name.
    await h.db
      .sql`UPDATE professionals SET business_name = 'Ranchi Woodcraft' WHERE id = ${pros.c.id}`;
    expect(slugs((await dir({ q: 'Ranchi Woodcraft' }).expect(200)).body)).toContain(pros.c.slug);
    await h.db.sql`UPDATE professionals SET business_name = NULL WHERE id = ${pros.c.id}`;
    await h.db.sql`DELETE FROM professional_localities WHERE locality_id = ${area!.id}`;
    await h.db.sql`DELETE FROM localities WHERE id = ${area!.id}`;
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

  it('counts what each filter hides while something still matches, on the first page only', async () => {
    const all = DirectoryList.parse((await dir(base).expect(200)).body).meta!.result_count;
    const some = DirectoryList.parse(
      (await dir({ ...base, pincode: '560034' }).expect(200)).body,
    ).meta!;
    expect(some.result_count).toBeGreaterThan(0);
    expect(some.result_count).toBeLessThan(all);
    // The count is everyone shown without that filter, so always more than are shown now.
    expect(some.relax).toContainEqual({ filter: 'pincode', count: all });
    expect(some.relax.every((r) => r.count > some.result_count)).toBe(true);
    // A filter that hides no one is not offered.
    await h.db.sql`UPDATE professionals SET years_experience = 12`;
    const loose = DirectoryList.parse((await dir({ ...base, years_min: 10 }).expect(200)).body);
    expect(loose.meta).toMatchObject({ result_count: all, relax: [] });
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

/**
 * HZ-06 AC-1 (MK-4): twenty scripted queries over a fixture of 24 carpenters in Gurugram. What a
 * result must satisfy is read from the fixture below, not from the API's own filter. TEST FIXTURES.
 */
describe('HZ-06 AC-1: twenty scripted queries', () => {
  interface Fact {
    bands: string[];
    languages: string[];
    pincode: boolean;
    style: boolean;
    fast: boolean;
    years: number;
  }
  const BANDS = ['under_5l', '5_to_15l', '15_to_40l', '40l_plus'];
  const facts = new Map<string, Fact>();
  let styleId: string;
  let locality: string;

  beforeAll(async () => {
    await setting('features.mvx_directory_v2', { enabled: true });
    const member = memberFactory(h, '97793');
    const [style] = await h.db.sql<{ id: string }[]>`
      UPDATE styles SET status = 'active'
       WHERE id = (SELECT id FROM styles ORDER BY slug LIMIT 1) RETURNING id`;
    styleId = style!.id;
    locality = (
      await h.db.sql<{ slug: string }[]>`
        SELECT slug FROM localities WHERE active ORDER BY slug LIMIT 1`
    )[0]!.slug;
    for (let i = 0; i < 24; i += 1) {
      if (i % 4 === 0) await h.valkey.flushdb();
      const m = await member(`TEST Query Pro ${String.fromCharCode(65 + i)}`);
      await request(server())
        .post('/api/v1/professionals/me')
        .set(bearer(m.token))
        .send({ primary_category_id: categoryId })
        .expect(201);
      await request(server())
        .put('/api/v1/professionals/me/localities')
        .set(bearer(m.token))
        .send({ all_gurugram: true })
        .expect(200);
      const fact: Fact = {
        bands: BANDS.filter((_b, n) => n !== i % 4),
        languages: ['en', ...(i % 4 === 0 ? [] : ['hi']), ...(i % 3 === 0 ? [] : ['ta'])],
        pincode: i % 4 !== 1,
        style: i % 5 !== 0,
        fast: i % 4 !== 2,
        years: (i % 10) + 1,
      };
      const [row] = await h.db.sql<{ id: string; slug: string }[]>`
        UPDATE professionals
           SET verification_status = 'verified', verified_at = now(),
               budget_bands = ${`{${fact.bands.join(',')}}`}::text[],
               languages = ${`{${fact.languages.join(',')}}`}::text[],
               years_experience = ${fact.years},
               first_reply_median_s = ${fact.fast ? 7200 : null},
               first_reply_sample_size = ${fact.fast ? 12 : 3}
         WHERE user_id = ${m.userId} RETURNING id, slug`;
      if (fact.pincode)
        await h.db.sql`INSERT INTO professional_pincodes (professional_id, pincode)
                       VALUES (${row!.id}, '122002')`;
      if (fact.style)
        await h.db.sql`INSERT INTO professional_styles (professional_id, style_id)
                       VALUES (${row!.id}, ${styleId})`;
      facts.set(row!.slug, fact);
    }
  }, 180_000);

  const QUERIES: [string, () => object, (f: Fact) => boolean][] = [
    ['city and trade only', () => ({}), () => true],
    ['under 5 lakh', () => ({ budget_band: 'under_5l' }), (f) => f.bands.includes('under_5l')],
    ['5 to 15 lakh', () => ({ budget_band: '5_to_15l' }), (f) => f.bands.includes('5_to_15l')],
    ['15 to 40 lakh', () => ({ budget_band: '15_to_40l' }), (f) => f.bands.includes('15_to_40l')],
    ['40 lakh and up', () => ({ budget_band: '40l_plus' }), (f) => f.bands.includes('40l_plus')],
    ['Hindi', () => ({ languages: ['hi'] }), (f) => f.languages.includes('hi')],
    ['Tamil', () => ({ languages: ['ta'] }), (f) => f.languages.includes('ta')],
    ['English', () => ({ languages: ['en'] }), (f) => f.languages.includes('en')],
    ['pincode', () => ({ pincode: '122002' }), (f) => f.pincode],
    ['style', () => ({ style_ids: [styleId] }), (f) => f.style],
    ['replies within 24 hours', () => ({ responds_within: 24 }), (f) => f.fast],
    ['replies within 48 hours', () => ({ responds_within: 48 }), (f) => f.fast],
    ['3 years or more', () => ({ years_min: 3 }), (f) => f.years >= 3],
    [
      'budget and Hindi',
      () => ({ budget_band: '5_to_15l', languages: ['hi'] }),
      (f) => f.bands.includes('5_to_15l') && f.languages.includes('hi'),
    ],
    [
      'budget and pincode',
      () => ({ budget_band: '15_to_40l', pincode: '122002' }),
      (f) => f.bands.includes('15_to_40l') && f.pincode,
    ],
    [
      'Hindi and style',
      () => ({ languages: ['hi'], style_ids: [styleId] }),
      (f) => f.languages.includes('hi') && f.style,
    ],
    [
      'pincode and fast reply',
      () => ({ pincode: '122002', responds_within: 24 }),
      (f) => f.pincode && f.fast,
    ],
    [
      'Tamil and 3 years',
      () => ({ languages: ['ta'], years_min: 3 }),
      (f) => f.languages.includes('ta') && f.years >= 3,
    ],
    [
      'budget and style',
      () => ({ budget_band: 'under_5l', style_ids: [styleId] }),
      (f) => f.bands.includes('under_5l') && f.style,
    ],
    [
      'fast reply and 3 years',
      () => ({ responds_within: 48, years_min: 3 }),
      (f) => f.fast && f.years >= 3,
    ],
  ];

  it('has twenty queries, each with at least ten true matches in the fixture', () => {
    expect(QUERIES).toHaveLength(20);
    for (const [name, , match] of QUERIES)
      expect([name, [...facts.values()].filter(match).length >= 10]).toEqual([name, true]);
  });

  it.each(QUERIES)(
    '%s: the top ten match the filters, city and trade',
    async (_n, query, match) => {
      await h.valkey.flushdb();
      const res = await dir({
        category: 'carpenters',
        locality: [locality],
        ...query(),
        limit: 10,
      }).expect(200);
      const top = DirectoryList.parse(res.body).data;
      expect(top).toHaveLength(10);
      // City and trade, 10 of 10: every card is one of the Gurugram carpenters of this fixture.
      expect(top.filter((c) => facts.has(c.slug))).toHaveLength(10);
      // Hard filters, at least 8 of 10.
      expect(top.filter((c) => match(facts.get(c.slug)!)).length).toBeGreaterThanOrEqual(8);
    },
  );
});
