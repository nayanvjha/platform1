import {
  CLIENT_FEATURE,
  ErrorEnvelope,
  HEADER,
  HomeProjectDetail,
  ProjectMember,
  ShortlistCompare,
  ShortlistFaces,
  ShortlistList,
  SpineProjectList,
} from '@tatva/contracts';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHarness, type Harness } from './harness';
import { bearer, memberFactory } from './member';
import { portfolioKit } from './portfolio';

/**
 * HZ-08: the shortlist and the facts-only compare. Any member reads, edit rights write, a stranger
 * gets 404; at most 10 entries; compare takes 2 or 3 ids; a hidden professional shows as not
 * available with the note kept; no score or winner; nothing for a professional to read. TEST
 * FIXTURES only.
 */
let h: Harness;
const PREFIX = '97530';
const server = () => h.app.getHttpServer();
type Who = { token: string; userId: string };
let owner: Who;
let viewer: Who;
let stranger: Who;
let projectId: string;
const pros: { token: string; userId: string; proId: string }[] = [];
const codeOf = (body: unknown) => ErrorEnvelope.parse(body).error.code;
const setFlag = (key: string, enabled: boolean) =>
  h.db
    .sql`INSERT INTO settings (key, value, description) VALUES (${key}, ${JSON.stringify({ enabled })}::jsonb, 'test')
             ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`;
const as = (t: string) => ({
  get: (p: string) => request(server()).get(`/api/v1${p}`).set(bearer(t)),
  put: (p: string, b: object = {}) => request(server()).put(`/api/v1${p}`).set(bearer(t)).send(b),
  post: (p: string, b: object = {}) => request(server()).post(`/api/v1${p}`).set(bearer(t)).send(b),
  del: (p: string) => request(server()).delete(`/api/v1${p}`).set(bearer(t)),
});
const list = (t: string) => as(t).get(`/home-projects/${projectId}/shortlist`);
const add = (t: string, i: number, body: object = {}) =>
  as(t).put(`/home-projects/${projectId}/shortlist/${pros[i]!.proId}`, body);
const compare = (t: string, idx: number[]) =>
  as(t).get(
    `/home-projects/${projectId}/shortlist/compare?ids=${idx.map((i) => pros[i]!.proId).join(',')}`,
  );

beforeAll(async () => {
  h = await createHarness({ valkeyDb: 9 });
  const make = memberFactory(h, PREFIX);
  const kit = portfolioKit(h, '97531');
  owner = await make('Asha Rao', 'homeowner'); // seq 0
  viewer = await make('Kabir Das', 'homeowner'); // seq 1
  stranger = await make('Stranger Person', 'homeowner'); // seq 2
  await h.valkey.flushdb();
  // Home projects are behind `features.plan_studio` (seed 031 has it off); do not rely on another file.
  await setFlag('features.plan_studio', true);
  await setFlag('features.project_spine', true);
  await setFlag('features.mvx_shortlist', true);
  for (let i = 0; i < 12; i += 1) {
    if (i % 4 === 3) await h.valkey.flushdb();
    const p = await kit.professional(`TEST Shortlist Pro ${String.fromCharCode(65 + i)}`);
    await h.db.sql`UPDATE professionals SET verification_status = 'verified', verified_at = now(),
                          languages = ARRAY['hi','en'], budget_bands = ARRAY['5_to_15l'], years_experience = ${i + 1}
                    WHERE id = ${p.proId}`;
    pros.push(p);
  }
  projectId = HomeProjectDetail.parse(
    (await as(owner.token).post('/home-projects', { name: 'Our flat' }).expect(201)).body,
  ).id;
  const invited = ProjectMember.parse(
    (
      await as(owner.token)
        .post(`/home-projects/${projectId}/members`, { phone: `${PREFIX}00001`, role: 'viewer' })
        .expect(201)
    ).body,
  );
  expect(invited.role).toBe('viewer');
  const mine = SpineProjectList.parse(
    (await as(viewer.token).get('/me/projects').expect(200)).body,
  );
  const row = mine.data.find((p) => p.id === projectId)!;
  await as(viewer.token).post(`/me/project-invites/${row.invite_id}/accept`).expect(200);
});
afterAll(async () => {
  await h?.close();
});

describe('shortlist', () => {
  it('is 404 while the switch is off', async () => {
    await setFlag('features.mvx_shortlist', false);
    const res = await list(owner.token);
    expect(res.status).toBe(404);
    await setFlag('features.mvx_shortlist', true);
  });

  it('adds, edits the note, and lists in the order added', async () => {
    const a = ShortlistList.parse(
      (await add(owner.token, 0, { note: 'Good with kitchens' }).expect(200)).body,
    );
    expect(a.entries).toHaveLength(1);
    expect(a.entries[0]).toMatchObject({ available: true, note: 'Good with kitchens' });
    expect(a.limit).toBe(10);
    expect(a.can_edit).toBe(true);
    await add(owner.token, 1).expect(200);
    const edited = ShortlistList.parse(
      (await add(owner.token, 0, { note: 'Called on Monday' }).expect(200)).body,
    );
    expect(edited.entries.map((e) => e.note)).toEqual(['Called on Monday', null]);
    // Adding again without a note keeps the note; a null clears it.
    await add(owner.token, 0).expect(200);
    expect(ShortlistList.parse((await list(owner.token).expect(200)).body).entries[0]!.note).toBe(
      'Called on Monday',
    );
    await add(owner.token, 0, { note: null }).expect(200);
    expect(
      ShortlistList.parse((await list(owner.token).expect(200)).body).entries[0]!.note,
    ).toBeNull();
  });

  it('rejects a note over 200 characters', async () => {
    const res = await add(owner.token, 0, { note: 'x'.repeat(201) });
    expect(res.status).toBe(400);
  });

  it('lets a viewer read but not write; a stranger gets 404 everywhere', async () => {
    const seen = ShortlistList.parse((await list(viewer.token).expect(200)).body);
    expect(seen.can_edit).toBe(false);
    expect(seen.entries.length).toBeGreaterThan(0);
    expect((await add(viewer.token, 2)).status).toBe(404);
    expect(
      (await as(viewer.token).del(`/home-projects/${projectId}/shortlist/${pros[0]!.proId}`))
        .status,
    ).toBe(404);
    for (const res of [
      await list(stranger.token),
      await add(stranger.token, 2),
      await compare(stranger.token, [0, 1]),
      await as(stranger.token).del(`/home-projects/${projectId}/shortlist/${pros[0]!.proId}`),
    ])
      expect(codeOf(res.body)).toBe('PROJECT_NOT_FOUND');
  });

  it('refuses the 11th professional with a clear limit error', async () => {
    for (let i = 2; i < 10; i += 1) await add(owner.token, i).expect(200);
    expect(ShortlistList.parse((await list(owner.token).expect(200)).body).entries).toHaveLength(
      10,
    );
    const res = await add(owner.token, 10);
    expect(res.status).toBe(409);
    expect(codeOf(res.body)).toBe('LIMIT_REACHED');
  });

  it('answers 404 for a professional who is not listed', async () => {
    await h.db
      .sql`UPDATE professionals SET verification_status = 'not_started' WHERE id = ${pros[11]!.proId}`;
    expect((await add(owner.token, 11)).status).toBe(404);
  });

  it('compares two or three on facts only: no score, no winner', async () => {
    const res = ShortlistCompare.parse((await compare(owner.token, [2, 0, 1]).expect(200)).body);
    expect(res.columns.map((c) => c.professional_id)).toEqual([
      pros[2]!.proId,
      pros[0]!.proId,
      pros[1]!.proId,
    ]);
    expect(res.columns[0]).toMatchObject({
      languages: ['hi', 'en'],
      budget_bands: ['5_to_15l'],
      years_experience: 3,
    });
    expect(JSON.stringify(res)).not.toMatch(/score|winner|best|rank/i);
    expect(
      ShortlistCompare.parse((await compare(viewer.token, [0, 1]).expect(200)).body).columns,
    ).toHaveLength(2);
  });

  it('rejects one id, four ids and an id that is not on the list', async () => {
    expect((await compare(owner.token, [0])).status).toBe(400);
    expect((await compare(owner.token, [0, 1, 2, 3])).status).toBe(400);
    expect((await compare(owner.token, [0, 11])).status).toBe(404);
  });

  it('shows a hidden professional as not available, keeping the note, and drops the facts', async () => {
    await add(owner.token, 3, { note: 'Ask about timelines' }).expect(200);
    // users_suspended_ck: a suspension carries its time and reason.
    await h.db.sql`UPDATE users SET status = 'suspended', suspended_at = now(),
                          suspension_reason_code = 'other' WHERE id = ${pros[3]!.userId}`;
    const l = ShortlistList.parse((await list(owner.token).expect(200)).body);
    const e = l.entries.find((x) => x.professional_id === pros[3]!.proId)!;
    expect(e).toMatchObject({
      available: false,
      display_name: null,
      slug: null,
      note: 'Ask about timelines',
    });
    const c = ShortlistCompare.parse((await compare(owner.token, [3, 0]).expect(200)).body);
    expect(c.columns[0]).toMatchObject({
      available: false,
      display_name: null,
      languages: [],
      note: 'Ask about timelines',
    });
    await h.db.sql`UPDATE users SET status = 'active', suspended_at = NULL,
                          suspension_reason_code = NULL WHERE id = ${pros[3]!.userId}`;
  });

  it('removes an entry, and the professional has no route that reads the list', async () => {
    await as(owner.token)
      .del(`/home-projects/${projectId}/shortlist/${pros[0]!.proId}`)
      .expect(204);
    const l = ShortlistList.parse((await list(owner.token).expect(200)).body);
    expect(l.entries.some((e) => e.professional_id === pros[0]!.proId)).toBe(false);
    // A professional who is not on the project cannot read it (404, never a count).
    expect(codeOf((await list(pros[1]!.token)).body)).toBe('PROJECT_NOT_FOUND');
  });

  it('AC-8: nothing a shortlisted professional can read names the homeowner', async () => {
    await add(owner.token, 1, { note: 'Project people only' }).expect(200);
    const [me] = await h.db.sql<{ phone: string }[]>`
      SELECT phone FROM users WHERE id = ${owner.userId}`;
    const identity = [owner.userId, me!.phone.slice(-10), 'Asha', 'Our flat', projectId];
    let answered = 0;
    for (const path of [
      '/me',
      '/professionals/me',
      '/professionals/me/dashboard',
      '/professionals/me/pipeline',
      '/professionals/me/metrics',
      '/me/notifications',
      '/me/inbox-summary',
      '/conversations',
      '/me/projects',
    ]) {
      const res = await as(pros[1]!.token).get(path);
      expect([200, 404]).toContain(res.status);
      if (res.status === 200) answered += 1;
      const text = JSON.stringify(res.body);
      for (const word of identity) expect(text).not.toContain(word);
    }
    expect(answered).toBeGreaterThanOrEqual(5);
  });

  it('answers a member with the professional role as it answers a stranger, on every route', async () => {
    await add(owner.token, 1, { note: 'Project people only' }).expect(200);
    await h.db.sql`UPDATE project_members SET role = 'professional'
                    WHERE project_id = ${projectId} AND user_id = ${viewer.userId}`;
    for (const res of [
      await list(viewer.token),
      await compare(viewer.token, [1, 2]),
      await add(viewer.token, 4),
      await as(viewer.token).del(`/home-projects/${projectId}/shortlist/${pros[1]!.proId}`),
    ]) {
      expect(codeOf(res.body)).toBe('PROJECT_NOT_FOUND');
      expect(JSON.stringify(res.body)).not.toContain('Project people only');
    }
    await h.db.sql`UPDATE project_members SET role = 'viewer'
                    WHERE project_id = ${projectId} AND user_id = ${viewer.userId}`;
  });

  it('keeps notes to members who can edit', async () => {
    const mine = ShortlistList.parse((await list(owner.token).expect(200)).body);
    expect(mine.entries.find((e) => e.professional_id === pros[1]!.proId)!.note).toBe(
      'Project people only',
    );
    const seen = await list(viewer.token).expect(200);
    expect(ShortlistList.parse(seen.body).entries.every((e) => e.note === null)).toBe(true);
    const table = await compare(viewer.token, [1, 2]).expect(200);
    const seenTable = ShortlistCompare.parse(table.body);
    expect(seenTable.can_edit).toBe(false);
    expect(seenTable.columns.every((c) => c.note === null)).toBe(true);
  });

  it('records who wrote a note, whoever added the entry', async () => {
    const author = async () =>
      (
        await h.db.sql<{ added: string; author: string | null }[]>`
          SELECT added_by_user_id AS added, note_author_user_id AS author FROM project_shortlist
           WHERE home_project_id = ${projectId} AND professional_id = ${pros[1]!.proId}`
      )[0]!;
    expect(await author()).toEqual({ added: owner.userId, author: owner.userId });
    await h.db.sql`UPDATE project_members SET role = 'editor'
                    WHERE project_id = ${projectId} AND user_id = ${viewer.userId}`;
    await add(viewer.token, 1, { note: 'Rewritten by an editor' }).expect(200);
    expect(await author()).toEqual({ added: owner.userId, author: viewer.userId });
    // Adding again with no note changes neither; the same words sent again keep their author.
    await add(owner.token, 1).expect(200);
    await add(owner.token, 1, { note: 'Rewritten by an editor' }).expect(200);
    expect((await author()).author).toBe(viewer.userId);
    await add(owner.token, 1, { note: null }).expect(200);
    expect((await author()).author).toBeNull();
    await add(owner.token, 1, { note: 'Project people only' }).expect(200);
    await h.db.sql`UPDATE project_members SET role = 'viewer'
                    WHERE project_id = ${projectId} AND user_id = ${viewer.userId}`;
  });

  it('hides a blocked pair in the list and in compare, either way round', async () => {
    for (const [blocker, blocked] of [
      [owner.userId, pros[1]!.userId],
      [pros[1]!.userId, owner.userId],
    ] as const) {
      await h.db.sql`INSERT INTO blocks (blocker_user_id, blocked_user_id)
                     VALUES (${blocker}, ${blocked})`;
      const l = ShortlistList.parse((await list(owner.token).expect(200)).body);
      expect(l.entries.find((e) => e.professional_id === pros[1]!.proId)).toMatchObject({
        available: false,
        slug: null,
        display_name: null,
        business_name: null,
        trade: null,
      });
      const c = ShortlistCompare.parse((await compare(owner.token, [1, 2]).expect(200)).body);
      expect(c.columns[0]).toMatchObject({ available: false, display_name: null, areas: [] });
      await h.db.sql`DELETE FROM blocks WHERE blocker_user_id = ${blocker}
                      AND blocked_user_id = ${blocked}`;
    }
  });

  it('gives the photo and rating of who is on the list, to those who may read it (section 6)', async () => {
    const path = `/home-projects/${projectId}/shortlist/faces`;
    const faces = async (t: string, p = path) =>
      ShortlistFaces.parse((await as(t).get(p).expect(200)).body).faces;
    const [a, b] = [pros[1]!, pros[2]!];
    await h.db.sql`INSERT INTO professional_review_stats (professional_id, review_count, rating_avg)
                   VALUES (${a.proId}, 4, 4.25), (${b.proId}, 2, 5)`;
    await setFlag('features.mvx_reviews', true);
    const of = (all: ShortlistFaces['faces'], id: string) =>
      all.find((f) => f.professional_id === id);
    let all = await faces(owner.token);
    const listed = ShortlistList.parse((await list(owner.token).expect(200)).body).entries;
    expect(all.map((f) => f.professional_id)).toEqual(
      listed.filter((e) => e.available).map((e) => e.professional_id),
    );
    expect(of(all, a.proId)).toMatchObject({ rating_avg: 4.25, review_count: 4 });
    // HZ-05 AC-3: no number from 2 reviews.
    expect(of(all, b.proId)).toMatchObject({ rating_avg: null, review_count: 2 });
    // Which of them is a sample, only for a build that reads it: an older one parses strictly.
    expect(all.every((f) => !('is_sample' in f))).toBe(true);
    await h.db.sql`UPDATE professionals SET is_sample = true WHERE id = ${a.proId}`;
    const named = ShortlistFaces.parse(
      (
        await as(owner.token)
          .get(path)
          .set(HEADER.clientFeatures, CLIENT_FEATURE.shortlistSample)
          .expect(200)
      ).body,
    ).faces;
    expect(of(named, a.proId)?.is_sample).toBe(true);
    expect(of(named, b.proId)?.is_sample).toBe(false);
    await h.db.sql`UPDATE professionals SET is_sample = false WHERE id = ${a.proId}`;
    // The same photo as their card in the directory: here the cover of their public project.
    expect(all.every((f) => f.photo === null || f.photo.url.length > 0)).toBe(true);
    // A viewer reads it too; a stranger learns nothing.
    expect(await faces(viewer.token)).toHaveLength(all.length);
    expect(codeOf((await as(stranger.token).get(path).expect(404)).body)).toBe('PROJECT_NOT_FOUND');
    await setFlag('features.mvx_reviews', false);
    all = await faces(owner.token);
    expect(of(all, a.proId)).toMatchObject({ rating_avg: null, review_count: null });
    // Blocked: gone from the photos as from the facts.
    await h.db.sql`INSERT INTO blocks (blocker_user_id, blocked_user_id)
                   VALUES (${a.userId}, ${owner.userId})`;
    expect(of(await faces(owner.token), a.proId)).toBeUndefined();
    await h.db.sql`DELETE FROM blocks WHERE blocker_user_id = ${a.userId}`;
    // The member's own saved list, theirs alone.
    await as(owner.token).put(`/me/saved-professionals/${b.proId}`).expect(200);
    const mine = '/me/saved-professionals/faces';
    expect((await faces(owner.token, mine)).map((f) => f.professional_id)).toEqual([b.proId]);
    expect(await faces(viewer.token, mine)).toEqual([]);
    await as(owner.token).del(`/me/saved-professionals/${b.proId}`).expect(204);
    await setFlag('features.mvx_shortlist', false);
    await as(owner.token).get(path).expect(404);
    await as(owner.token).get(mine).expect(404);
    await setFlag('features.mvx_shortlist', true);
    await h.db.sql`DELETE FROM professional_review_stats
                    WHERE professional_id IN (${a.proId}, ${b.proId})`;
  });

  it('keeps a saved professional for a member with no project, theirs alone, blocks hidden', async () => {
    const path = `/me/saved-professionals/${pros[2]!.proId}`;
    const mine = async (t: string) =>
      ShortlistList.parse((await as(t).get('/me/saved-professionals').expect(200)).body).entries;
    await as(stranger.token).put(path).expect(200);
    await as(stranger.token).put(path).expect(200);
    expect((await mine(stranger.token)).map((e) => e.professional_id)).toEqual([pros[2]!.proId]);
    expect(await mine(viewer.token)).toEqual([]);
    await h.db.sql`INSERT INTO blocks (blocker_user_id, blocked_user_id)
                   VALUES (${pros[2]!.userId}, ${stranger.userId})`;
    expect((await mine(stranger.token))[0]).toMatchObject({ available: false, display_name: null });
    await as(stranger.token).del(path).expect(204);
    await as(stranger.token).put(path).expect(404);
    await h.db.sql`DELETE FROM blocks WHERE blocked_user_id = ${stranger.userId}`;
    await setFlag('features.mvx_shortlist', false);
    await as(stranger.token).get('/me/saved-professionals').expect(404);
    await setFlag('features.mvx_shortlist', true);
  });

  it('moves saved professionals onto a new project, leaves a blocked one, and a copy takes none', async () => {
    const saved = async () =>
      ShortlistList.parse(
        (await as(stranger.token).get('/me/saved-professionals').expect(200)).body,
      ).entries.map((e) => e.professional_id);
    const create = async (path: string, body: object) =>
      HomeProjectDetail.parse((await as(stranger.token).post(path, body).expect(201)).body).id;
    const listOf = async (id: string) =>
      ShortlistList.parse(
        (await as(stranger.token).get(`/home-projects/${id}/shortlist`).expect(200)).body,
      ).entries.map((e) => e.professional_id);
    for (const p of [pros[3]!, pros[4]!, pros[5]!])
      await as(stranger.token).put(`/me/saved-professionals/${p.proId}`).expect(200);
    await h.db.sql`INSERT INTO blocks (blocker_user_id, blocked_user_id)
                   VALUES (${pros[4]!.userId}, ${stranger.userId})`;

    // Switched off: a new project takes nobody and nothing is lost.
    await setFlag('features.mvx_shortlist', false);
    await create('/home-projects', { name: 'Before' });
    await setFlag('features.mvx_shortlist', true);
    expect(await saved()).toHaveLength(3);

    const first = await create('/home-projects', { name: 'My first home' });
    expect(await listOf(first)).toEqual([pros[3]!.proId, pros[5]!.proId]);
    expect(await saved()).toEqual([pros[4]!.proId]);

    await h.db.sql`DELETE FROM blocks WHERE blocked_user_id = ${stranger.userId}`;
    const copy = await create(`/home-projects/${first}/duplicate`, {});
    expect(await listOf(copy)).toEqual([]);
    expect(await saved()).toEqual([pros[4]!.proId]);
    await as(stranger.token).del(`/me/saved-professionals/${pros[4]!.proId}`).expect(204);
  });

  it('shows rating, price and finished jobs only from records, and ratings only while reviews are on', async () => {
    await h.db.sql`INSERT INTO professional_review_stats (professional_id, review_count, rating_avg)
                   VALUES (${pros[1]!.proId}, 4, 4.25)`;
    await h.db.sql`INSERT INTO professional_rates (professional_id, basis, amount_min_paise)
                   VALUES (${pros[1]!.proId}, 'per_sqft', 15000)`;
    await setFlag('features.mvx_reviews', false);
    let c = ShortlistCompare.parse((await compare(owner.token, [1, 2]).expect(200)).body);
    expect(c.columns[0]).toMatchObject({
      rating_avg: null,
      review_count: null,
      price_from_paise: 15000,
      price_basis: 'per_sqft',
      completed_jobs: 0,
    });
    expect(c.columns[1]).toMatchObject({ price_from_paise: null, price_basis: null });
    await setFlag('features.mvx_reviews', true);
    c = ShortlistCompare.parse((await compare(owner.token, [1, 2]).expect(200)).body);
    expect(c.columns[0]).toMatchObject({ rating_avg: 4.25, review_count: 4 });
    expect(c.columns[1]).toMatchObject({ rating_avg: null, review_count: 0 });
    // HZ-05 AC-3: no number from 2 reviews.
    await h.db.sql`UPDATE professional_review_stats SET review_count = 2
                    WHERE professional_id = ${pros[1]!.proId}`;
    c = ShortlistCompare.parse((await compare(owner.token, [1, 2]).expect(200)).body);
    expect(c.columns[0]).toMatchObject({ rating_avg: null, review_count: 2 });
  });

  // HZ-10: with `mvx_pro_pipeline` on, the public card's median is the 90 day figure; off, it is the
  // all-time figure again at once, with no new reply and no job run.
  it('HZ-10: every public median follows the switch, on then off, with no job run', async () => {
    const id = pros[2]!.proId;
    await h.db
      .sql`UPDATE professionals SET first_reply_sample_size = 12, first_reply_median_s = 3600
                    WHERE id = ${id}`;
    await h.db.sql`INSERT INTO professional_metrics
        (professional_id, reply_sample, median_first_reply_s, rate_sample, requests_received_30d, jobs_won_90d)
      VALUES (${id}, 11, 7200, 0, 0, 0)`;
    const [row] = await h.db.sql<{ slug: string }[]>`
      SELECT slug FROM professionals WHERE id = ${id}`;
    const slug = row!.slug;
    const shown = async () => {
      await h.valkey.flushdb();
      const profile = (await request(server()).get(`/api/v1/professionals/${slug}`).expect(200))
        .body as { first_reply_median_s: number | null };
      const found = (await request(server()).get('/api/v1/professionals?limit=50').expect(200))
        .body as { data: { id: string; first_reply_median_s: number | null }[] };
      const columns = ShortlistCompare.parse((await compare(owner.token, [2, 1]).expect(200)).body);
      return [
        profile.first_reply_median_s,
        found.data.find((c) => c.id === id)!.first_reply_median_s,
        columns.columns[0]!.first_reply_median_s,
      ];
    };
    await setFlag('features.mvx_pro_pipeline', false);
    expect(await shown()).toEqual([3600, 3600, 3600]);
    await setFlag('features.mvx_pro_pipeline', true);
    expect(await shown()).toEqual([7200, 7200, 7200]);
    await setFlag('features.mvx_pro_pipeline', false);
    expect(await shown()).toEqual([3600, 3600, 3600]);

    await setFlag('features.mvx_pro_pipeline', true);
    // Fewer than 10 replies in 90 days: no figure, never the older one under the newer basis.
    await h.db.sql`UPDATE professional_metrics SET reply_sample = 4, median_first_reply_s = NULL
                    WHERE professional_id = ${id}`;
    expect(await shown()).toEqual([null, null, null]);
    // A row the nightly job stopped refreshing (switch off for a while) is not shown.
    await h.db.sql`UPDATE professional_metrics SET computed_at = now() - interval '3 days',
                          median_first_reply_s = 7200 WHERE professional_id = ${id}`;
    expect(await shown()).toEqual([3600, 3600, 3600]);
    await setFlag('features.mvx_pro_pipeline', false);
  });
});
