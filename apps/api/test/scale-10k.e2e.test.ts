import { CanvasFeedList, DirectoryList, Pipeline } from '@tatva/contracts';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { conversationKit } from './conversations';
import { createHarness, type Harness } from './harness';
import { bearer } from './member';

/**
 * Speed at 10,000 professionals and 10,000 ideas, through the real routes: HZ-06 AC-2 (directory),
 * PT-02 AC-4 (personalised feed) and PT-06 AC-1 (search suggestions); and the lead
 * list with 100 conversations (the server's part of HZ-10 AC-5). One professional with one
 * published photo is made through the app; the rest are copies of those rows with varied facts.
 * TEST FIXTURES only.
 */
const N = 10_000;
let h: Harness;
let k: ReturnType<typeof conversationKit>;
let member: { token: string; userId: string };
let proToken: string;
const server = () => h.app.getHttpServer();
const flag = (key: string) =>
  h.db.sql`INSERT INTO settings (key, value, description)
           VALUES (${key}, '{"enabled":true}'::jsonb, 'test')
           ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`;

/** `n` copies of one row; `change` is SQL for the columns that differ, with `g` from 1 to `n`. */
async function copies(table: string, id: string, change: string, n = N) {
  const cols = await h.db.sql<{ c: string }[]>`
    SELECT quote_ident(column_name) AS c FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = ${table} AND is_generated = 'NEVER'
     ORDER BY ordinal_position`;
  const list = cols.map((x) => x.c).join(', ');
  await h.db.sql.unsafe(
    `INSERT INTO ${table} (${list})
     SELECT ${cols.map((x) => `r.${x.c}`).join(', ')}
       FROM ${table} o CROSS JOIN generate_series(1, ${n}) g
      CROSS JOIN LATERAL jsonb_populate_record(NULL::${table},
                   to_jsonb(o) || jsonb_build_object(${change})) r
      WHERE o.id = '${id}'`,
  );
}
/** A steady version 4 id for copy `g`, as the contracts check the form. */
const uid = (kind: string) =>
  `overlay(overlay(md5('${kind}' || g) placing '4' from 13) placing '8' from 17)::uuid`;

/** The time under which 95 of 100 calls finish, in ms; the first few warm the caches. */
async function p95(call: (i: number) => request.Test, limit: number) {
  const times: number[] = [];
  for (let i = -5; i < 100; i += 1) {
    if (i % 20 === 0) await h.valkey.flushdb();
    const at = performance.now();
    const res = await call(i);
    if (i >= 0) times.push(performance.now() - at);
    expect(res.status, JSON.stringify(res.body).slice(0, 300)).toBe(200);
  }
  times.sort((a, b) => a - b);
  expect(times[94]!, `p95 of ${times[94]!.toFixed(0)} ms`).toBeLessThanOrEqual(limit);
}

beforeAll(async () => {
  h = await createHarness({ valkeyDb: 14 });
  k = conversationKit(h, '9239');
  for (const f of ['canvas', 'studio', 'mvx_taste_onboarding', 'mvx_feed_personalise'])
    await flag(`features.${f}`);
  await flag('features.mvx_directory_v2');
  const pro = await k.verifiedPro('Scale Studio');
  const work = await k.kit.published(pro.token, 1, 'Scale work');
  const image = work.images[0]!.id;
  const [src] = await h.db.sql<{ file_id: string }[]>`
    SELECT file_id FROM portfolio_images WHERE id = ${image}`;
  await copies(
    'users',
    pro.userId,
    `'id', ${uid('user')}, 'phone', '+9170' || lpad(g::text, 8, '0'), 'name', 'Scale ' || g`,
  );
  await copies(
    'professionals',
    pro.proId,
    `'id', ${uid('pro')}, 'user_id', ${uid('user')}, 'slug', 'scale-' || g,
     'display_name', 'Scale Studio ' || g, 'years_experience', g % 30,
     'budget_bands', to_jsonb(ARRAY[(ARRAY['under_5l','5_to_15l','15_to_40l','40l_plus'])[g % 4 + 1]]),
     'languages', to_jsonb(ARRAY['en', (ARRAY['hi','ta','mr'])[g % 3 + 1]])`,
  );
  await copies(
    'portfolio_projects',
    work.id,
    `'id', ${uid('work')}, 'professional_id', ${uid('pro')}, 'title', 'Scale home ' || g,
     'cover_image_id', NULL, 'published_at', now() - g * interval '1 minute'`,
  );
  await copies(
    'files',
    src!.file_id,
    `'id', ${uid('file')}, 'owner_user_id', ${uid('user')}, 'storage_key', 'files/scale/' || g`,
  );
  await copies(
    'portfolio_images',
    image,
    `'id', ${uid('image')}, 'project_id', ${uid('work')}, 'file_id', ${uid('file')},
     'room_type', (ARRAY['living','bedroom','kitchen','dining'])[g % 4 + 1]`,
  );
  await h.db.sql.unsafe(`
    INSERT INTO portfolio_project_styles (project_id, style_id)
    SELECT ${uid('work')}, s.id
      FROM generate_series(1, ${N}) g
      JOIN (SELECT id, row_number() OVER (ORDER BY slug) - 1 AS n, count(*) OVER () AS c
              FROM styles WHERE status = 'active') s ON s.n = g % s.c`);
  member = await k.homeowner('Scale Member', 'homeowner');
  proToken = pro.token;
  await flag('features.mvx_pro_pipeline');
  const chat = (await k.enquire(member.token, pro.proId)).conversation.id;
  await copies(
    'conversations',
    chat,
    `'id', ${uid('chat')}, 'homeowner_user_id', ${uid('user')},
     'created_at', now() - g * interval '1 hour'`,
    99,
  );
  await h.db.sql.unsafe('ANALYZE');
  await h.db.sql`
    INSERT INTO user_interests (user_id, axis, key, weight, source)
    SELECT ${member.userId}, 'style', slug, 1, 'chosen' FROM styles WHERE status = 'active'
     ORDER BY slug LIMIT 2`;
  await h.db.sql`INSERT INTO user_interests (user_id, axis, key, weight, source)
                 VALUES (${member.userId}, 'room', 'living', 1, 'chosen')`;
}, 180_000);
afterAll(async () => {
  await h?.close();
});

describe('with ten thousand of each', () => {
  it('is really that many public professionals and ideas', async () => {
    const res = await request(server())
      .post('/api/v1/professionals/directory')
      .send({ category: 'carpenters' })
      .expect(200);
    expect(DirectoryList.parse(res.body).data.length).toBeGreaterThan(0);
    const [n] = await h.db.sql<{ pros: number; ideas: number }[]>`
      SELECT (SELECT count(*)::int FROM professionals WHERE verification_status = 'verified') AS pros,
             (SELECT count(*)::int FROM portfolio_images) AS ideas`;
    expect(n!.pros).toBeGreaterThan(N);
    expect(n!.ideas).toBeGreaterThan(N);
  });

  it('answers the directory within 400 ms, 95 times in 100 (HZ-06 AC-2)', async () => {
    const bodies = [
      { category: 'carpenters' },
      { category: 'carpenters', budget_band: '5_to_15l' },
      { category: 'carpenters', languages: ['hi'] },
      { q: 'Scale Studio 77' },
    ];
    await p95(
      (i) =>
        request(server())
          .post('/api/v1/professionals/directory')
          .send(bodies[Math.abs(i) % bodies.length]),
      400,
    );
  }, 90_000);

  it('answers the personalised feed within 400 ms, 95 times in 100 (PT-02 AC-4)', async () => {
    const first = CanvasFeedList.parse(
      (
        await request(server())
          .get('/api/v1/canvas/feed?limit=20')
          .set(bearer(member.token))
          .expect(200)
      ).body,
    );
    expect(first.data).toHaveLength(20);
    const next = encodeURIComponent(first.next_cursor!);
    await p95(
      (i) =>
        request(server())
          .get(`/api/v1/canvas/feed?limit=20${i % 2 ? `&cursor=${next}` : ''}`)
          .set(bearer(member.token)),
      400,
    );
  }, 90_000);

  it('answers search suggestions within 150 ms, 95 times in 100 (PT-06 AC-1)', async () => {
    const typed = ['ki', 'kit', 'liv', 'sca', 'scale st', 'bed', 'gur', 'min'];
    await p95(
      (i) =>
        request(server()).get(
          `/api/v1/studio/search/suggest?q=${encodeURIComponent(typed[Math.abs(i) % typed.length]!)}`,
        ),
      150,
    );
  }, 90_000);

  it('answers the lead list with 100 conversations well inside 1.5 s (HZ-10 AC-5)', async () => {
    const leads = () =>
      request(server()).get('/api/v1/professionals/me/pipeline').set(bearer(proToken));
    expect(Pipeline.parse((await leads().expect(200)).body).leads).toHaveLength(100);
    // Half the target: the phone still has to fetch and draw it.
    await p95(leads, 750);
  }, 90_000);
});
