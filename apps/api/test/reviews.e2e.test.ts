import { randomUUID } from 'node:crypto';
import {
  AdminJobReviewList,
  CLIENT_FEATURE,
  ErrorEnvelope,
  HEADER,
  JobReview,
  JobReviewState,
  ProfessionalReviewPage,
  ReviewRequestCreated,
  ReviewRequestView,
} from '@tatva/contracts';
import { containsAddress, screenPublic } from '@tatva/core';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { conversationKit } from './conversations';
import { createHarness, type Harness } from './harness';
import { bearer } from './member';
import { phonesIn } from './phones-in';
import { ADMIN_ORIGIN, staffSession } from './staff-session';

/**
 * HZ-05: reviews tied to a real job. The properties under test: only the homeowner of a handed-over
 * or closed job writes a review, once; a review link opens once and only for that homeowner; edits
 * keep every earlier version; the professional replies once; a dispute for private data holds the
 * review at once; staff decisions apply to the public list; the stored numbers always equal a
 * recomputation from rows, with no average below 3 reviews; an erased author reads "A homeowner";
 * public payloads carry no phone or address; and every route answers 404 while the switch is off.
 */
let h: Harness;
let k: ReturnType<typeof conversationKit>;
let pro: { token: string; userId: string; proId: string };
let other: { token: string; userId: string };
let ops: string;
let slug: string;
const homeowners: { token: string; userId: string }[] = [];
const server = () => h.app.getHttpServer();
const codeOf = (body: unknown) => ErrorEnvelope.parse(body).error.code;
const ruleOf = (body: unknown) =>
  (ErrorEnvelope.parse(body).error.details as { rule?: string } | undefined)?.rule;
const setFlag = (enabled: boolean) =>
  h.db
    .sql`UPDATE settings SET value = ${JSON.stringify({ enabled })}::jsonb WHERE key = 'features.mvx_reviews'`;

async function job(
  homeowner: { token: string; userId: string },
  status: 'active' | 'handover' | 'closed' = 'closed',
  by: { proId: string; userId: string } = pro,
) {
  const conversation = await k.enquire(homeowner.token, by.proId);
  const [row] = await h.db.sql<{ id: string }[]>`
    INSERT INTO projects (conversation_id, homeowner_user_id, professional_id, title, status,
                          accepted_estimate_version, accepted_at, closed_at, handover_requested_at,
                          created_by_user_id)
    VALUES (${conversation.conversation.id}, ${homeowner.userId}, ${by.proId}, 'Kitchen', ${status},
            1, now(), ${status === 'closed' ? new Date().toISOString() : null},
            ${status === 'handover' ? new Date().toISOString() : null}, ${by.userId})
    RETURNING id`;
  return row!.id;
}

const write = (token: string, jobId: string, body: object) =>
  request(server()).post(`/api/v1/projects/${jobId}/review`).set(bearer(token)).send(body);
const GOOD = { rating: 5, body: 'Neat work, on time, and the site was left clean.' };
const page = async () =>
  ProfessionalReviewPage.parse(
    (await request(server()).get(`/api/v1/professionals/${slug}/reviews`).expect(200)).body,
  );
const decide = (id: string, decision: string, reason_code = 'other') =>
  request(server())
    .post(`/api/v1/admin/reviews/${id}/decision`)
    .set('Cookie', ops)
    .set('Origin', ADMIN_ORIGIN)
    .set('X-Action-Reason', encodeURIComponent('Checked the job record'))
    .send({ decision, reason_code });

/** The stored numbers against a recomputation from the rows (AC-2). */
async function statsMatchRows() {
  const [stored] = await h.db.sql<{ n: number; avg: string | null }[]>`
    SELECT review_count AS n, rating_avg::text AS avg FROM professional_review_stats
     WHERE professional_id = ${pro.proId}`;
  const [rows] = await h.db.sql<{ n: number; avg: string | null }[]>`
    SELECT count(*)::int AS n, round(avg(rating), 2)::text AS avg FROM professional_reviews
     WHERE professional_id = ${pro.proId} AND status = 'published'`;
  expect(stored).toEqual(rows);
}

beforeAll(async () => {
  h = await createHarness({ valkeyDb: 13 });
  k = conversationKit(h, '9439');
  pro = await k.verifiedPro('Kavya Interiors');
  other = await k.homeowner('Ira Shah', 'homeowner');
  for (const name of ['Ritu Menon', 'Arjun Pillai', 'Sana Qureshi', 'Dev Kapoor', 'Neha Bose']) {
    homeowners.push(await k.homeowner(name, 'homeowner'));
  }
  ops = await staffSession(h, 'ops-reviews@tatva.test', 'ops');
  const [p] = await h.db.sql<
    { slug: string }[]
  >`SELECT slug FROM professionals WHERE id = ${pro.proId}`;
  slug = p!.slug;
  await h.valkey.flushdb();
});

/** AC-2: every professional's stored numbers against their rows, not only the one under test. */
async function allStatsMatchRows() {
  const rows = await h.db.sql<{ n: number; avg: string | null; sn: number; savg: string | null }[]>`
    SELECT r.n, r.avg, s.review_count AS sn, s.rating_avg::text AS savg
      FROM (SELECT professional_id, count(*)::int AS n, round(avg(rating), 2)::text AS avg
              FROM professional_reviews WHERE status = 'published' GROUP BY 1) r
      LEFT JOIN professional_review_stats s USING (professional_id)`;
  for (const r of rows) expect([r.sn, r.savg]).toEqual([r.n, r.avg]);
  return rows.length;
}

beforeEach(async () => {
  await setFlag(true);
});

afterAll(async () => {
  if (h) await setFlag(false);
  await h?.close();
});

describe('switch off (seed 239)', () => {
  it('answers 404 on member, public and staff routes', async () => {
    const j = await job(other);
    await setFlag(false);
    expect(codeOf((await write(other.token, j, GOOD).expect(404)).body)).toBe('NOT_FOUND');
    await request(server())
      .get(`/api/v1/projects/${j}/review`)
      .set(bearer(other.token))
      .expect(404);
    await request(server()).get(`/api/v1/professionals/${slug}/reviews`).expect(404);
    await request(server())
      .get('/api/v1/admin/reviews')
      .set('Cookie', ops)
      .set('Origin', ADMIN_ORIGIN)
      .expect(404);
  });
});

describe('writing a review (FR-1 to FR-4, AC-1)', () => {
  it('refuses a job not handed over, another homeowner and the professional', async () => {
    const running = await job(homeowners[3]!, 'active');
    expect(ruleOf((await write(homeowners[3]!.token, running, GOOD).expect(409)).body)).toBe(
      'job_not_handed_over',
    );
    const done = await job(homeowners[4]!, 'handover');
    // Not one of the job's people: the same 404 as no job.
    await write(other.token, done, GOOD).expect(404);
    expect(ruleOf((await write(pro.token, done, GOOD).expect(403)).body)).toBe('not_job_homeowner');
    await write(homeowners[4]!.token, done, { rating: 6, body: GOOD.body }).expect(400);
    await write(homeowners[4]!.token, done, { rating: 4, body: 'Too short' }).expect(400);
    // AC-1: 10 of 10 tries without a handed-over job of one's own leave no review behind.
    const count = async () =>
      (await h.db.sql<{ n: number }[]>`SELECT count(*)::int AS n FROM professional_reviews`)[0]!.n;
    const before = await count();
    const tries: [string, string, number][] = [
      [homeowners[3]!.token, running, 409],
      [homeowners[4]!.token, running, 404],
      [other.token, running, 404],
      [pro.token, running, 403],
      [homeowners[3]!.token, done, 404],
      [other.token, done, 404],
      [pro.token, done, 403],
      [homeowners[3]!.token, randomUUID(), 404],
      [homeowners[4]!.token, randomUUID(), 404],
      [other.token, randomUUID(), 404],
    ];
    for (const [token, id, status] of tries) await write(token, id, GOOD).expect(status);
    expect(await count()).toBe(before);
  });

  it('opens a link once, only for the job homeowner, and allows one review per job', async () => {
    const ho = homeowners[0]!;
    const j = await job(ho);
    const link = ReviewRequestCreated.parse(
      (
        await request(server())
          .post(`/api/v1/projects/${j}/review-request`)
          .set(bearer(pro.token))
          .expect(201)
      ).body,
    );
    const open = (token: string) =>
      request(server()).get(`/api/v1/review-requests/${link.token}`).set(bearer(token));
    expect(ruleOf((await open(other.token).expect(403)).body)).toBe('not_job_homeowner');
    const view = ReviewRequestView.parse((await open(ho.token).expect(200)).body);
    expect(view).toMatchObject({
      project_id: j,
      project_title: 'Kitchen',
      already_reviewed: false,
    });

    const made = JobReview.parse(
      (
        await write(ho.token, j, {
          ...GOOD,
          request_token: link.token,
          answers: { on_time: true },
        }).expect(201)
      ).body,
    );
    expect(made.status).toBe('published');
    expect(made.can_edit).toBe(true);
    expect(ruleOf((await write(ho.token, j, GOOD).expect(409)).body)).toBe('already_reviewed');
    // The link is spent (AC-8).
    const j2 = await job(homeowners[1]!);
    const link2 = ReviewRequestCreated.parse(
      (
        await request(server())
          .post(`/api/v1/projects/${j2}/review-request`)
          .set(bearer(pro.token))
          .expect(201)
      ).body,
    );
    await write(homeowners[1]!.token, j2, {
      ...GOOD,
      rating: 4,
      request_token: link2.token,
    }).expect(201);
    const j3 = await job(homeowners[2]!);
    // AC-8: a spent link is refused in 5 of 5 tries.
    for (let i = 0; i < 5; i++)
      expect(
        ruleOf(
          (
            await write(homeowners[2]!.token, j3, {
              ...GOOD,
              request_token: link2.token,
            }).expect(409)
          ).body,
        ),
      ).toBe('link_expired');

    const state = JobReviewState.parse(
      (
        await request(server())
          .get(`/api/v1/projects/${j}/review`)
          .set(bearer(pro.token))
          .expect(200)
      ).body,
    );
    expect(state.role).toBe('professional');
    expect(state.review?.can_reply).toBe(true);
  });
});

describe('numbers, edits, replies, disputes and staff (FR-4 to FR-8)', () => {
  it('shows no average below 3 reviews, then a computed one; edits keep history', async () => {
    let p = await page();
    expect(p.summary.review_count).toBe(2);
    expect(p.summary.rating_avg).toBeNull();
    await statsMatchRows();

    const ho = homeowners[2]!;
    const [j3] = await h.db.sql<{ id: string }[]>`
      SELECT id FROM projects WHERE homeowner_user_id = ${ho.userId} AND status = 'closed'`;
    const third = JobReview.parse(
      (await write(ho.token, j3!.id, { ...GOOD, rating: 3 }).expect(201)).body,
    );
    p = await page();
    expect(p.summary.review_count).toBe(3);
    expect(p.summary.rating_avg).toBe(4);
    expect(p.summary.answer_counts.on_time).toBe(1);
    await statsMatchRows();

    for (const rating of [4, 2, 5]) {
      await request(server())
        .patch(`/api/v1/reviews/${third.id}`)
        .set(bearer(ho.token))
        .send({ rating })
        .expect(200);
    }
    const [edits] = await h.db.sql<{ n: number }[]>`
      SELECT count(*)::int AS n FROM professional_review_edits WHERE review_id = ${third.id}`;
    expect(edits!.n).toBe(3);
    // Someone else cannot edit it.
    await request(server())
      .patch(`/api/v1/reviews/${third.id}`)
      .set(bearer(other.token))
      .send({ rating: 1 })
      .expect(404);
    p = await page();
    expect(p.data.find((r) => r.id === third.id)!.edited_at).not.toBeNull();
    await statsMatchRows();

    // One reply, shown under the review.
    await request(server())
      .post(`/api/v1/reviews/${third.id}/reply`)
      .set(bearer(pro.token))
      .send({ body: 'Thank you.' })
      .expect(200);
    expect(
      ruleOf(
        (
          await request(server())
            .post(`/api/v1/reviews/${third.id}/reply`)
            .set(bearer(pro.token))
            .send({ body: 'Again' })
            .expect(409)
        ).body,
      ),
    ).toBe('already_replied');
    p = await page();
    expect(p.data.find((r) => r.id === third.id)!.reply?.body).toBe('Thank you.');

    // AC-6: no phone or address, and the author is an initial.
    const text = p.data
      .map((r) => [r.title, r.body, r.author_label, r.city, r.reply?.body].join(' '))
      .join(' ');
    expect(text).not.toMatch(/\+91|\d{10}/);
    expect(p.data.every((r) => /^[A-Z]\.$|^A homeowner$/.test(r.author_label))).toBe(true);
  });

  it('holds a private-data dispute at once, and staff decisions apply (AC-4)', async () => {
    const p = await page();
    const target = p.data[0]!;
    const disputed = JobReview.parse(
      (
        await request(server())
          .post(`/api/v1/reviews/${target.id}/dispute`)
          .set(bearer(pro.token))
          .send({ reason_code: 'private_data', note: "Shows my client's flat number" })
          .expect(200)
      ).body,
    );
    expect(disputed.status).toBe('held');
    expect((await page()).data.map((r) => r.id)).not.toContain(target.id);
    await statsMatchRows();

    const queue = AdminJobReviewList.parse(
      (
        await request(server())
          .get('/api/v1/admin/reviews')
          .set('Cookie', ops)
          .set('Origin', ADMIN_ORIGIN)
          .expect(200)
      ).body,
    );
    expect(queue.data.map((r) => r.id)).toContain(target.id);
    await decide(target.id, 'publish', 'staff_restored').expect(200);
    expect((await page()).data.map((r) => r.id)).toContain(target.id);
    await decide(target.id, 'remove', 'private_data').expect(200);
    expect((await page()).data.map((r) => r.id)).not.toContain(target.id);
    await statsMatchRows();
    const [d] = await h.db.sql<{ status: string; staff: string | null }[]>`
      SELECT status, decided_by_staff_id AS staff FROM review_disputes WHERE review_id = ${target.id}`;
    expect(d!.status).toBe('decided');
    expect(d!.staff).not.toBeNull();
  });

  it('keeps the stored numbers of 20 professionals equal to their rows (AC-2)', async () => {
    let reviewers: Awaited<ReturnType<typeof k.homeowner>>[] = [];
    for (let i = 0; i < 20; i++) {
      await h.valkey.flushdb();
      // A member may send ten enquiries a day, so new reviewers come in every ten professionals.
      if (i % 10 === 0)
        reviewers = [
          await k.homeowner('Uma Rao', 'homeowner'),
          await k.homeowner('Vir Sen', 'homeowner'),
          await k.homeowner('Zoya Ali', 'homeowner'),
        ];
      const one = await k.verifiedPro(`Studio ${'ABCDEFGHIJKLMNOPQRST'[i]!}`);
      // One, two or three reviews each, over every star value.
      for (const [n, who] of reviewers.slice(0, (i % 3) + 1).entries()) {
        const id = await job(who, 'closed', one);
        await write(who.token, id, { ...GOOD, rating: ((i + n * 2) % 5) + 1 }).expect(201);
      }
    }
    expect(await allStatsMatchRows()).toBeGreaterThanOrEqual(20);
  }, 60_000);

  it('gives staff the job record behind a review, only to a console that reads it (FR-5)', async () => {
    // Milestones are written while a job runs; then it is handed over and reviewed.
    const jobId = await job(other, 'active');
    await h.db.sql`
      INSERT INTO project_milestones (project_id, milestone_key, seq, title, planned_date, due_date,
                                      estimate_version, agreed_amount_paise, note)
      VALUES (${jobId}, gen_random_uuid(), 1, 'Cabinets fitted', '2026-11-10', '2026-11-10',
              1, 5000000, 'TEST private note')`;
    await h.db
      .sql`UPDATE projects SET status = 'handover', handover_requested_at = now() WHERE id = ${jobId}`;
    const target = JobReview.parse((await write(other.token, jobId, GOOD).expect(201)).body);
    await decide(target.id, 'hold', 'other').expect(200);
    const read = async (features: string) =>
      AdminJobReviewList.parse(
        (
          await request(server())
            .get('/api/v1/admin/reviews')
            .set('Cookie', ops)
            .set('Origin', ADMIN_ORIGIN)
            .set(HEADER.clientFeatures, features)
            .expect(200)
        ).body,
      ).data.find((x) => x.id === target.id)!;
    expect(await read('')).not.toHaveProperty('job');
    const { job: record } = await read(CLIENT_FEATURE.reviewJob);
    expect(record?.milestones).toEqual([
      { title: 'Cabinets fitted', status: 'planned', due_date: '2026-11-10', confirmed_at: null },
    ]);
    expect(JSON.stringify(record)).not.toMatch(/private note|5000000/);
    await decide(target.id, 'publish', 'staff_restored').expect(200);
  });

  it('closes editing 30 days after the review, and a link after its own 30 days', async () => {
    const [mine] = await h.db.sql<{ id: string }[]>`
      SELECT id FROM professional_reviews WHERE author_user_id = ${homeowners[0]!.userId} LIMIT 1`;
    const edit = () =>
      request(server())
        .patch(`/api/v1/reviews/${mine!.id}`)
        .set(bearer(homeowners[0]!.token))
        .send({ rating: 4 });
    await h.db.sql`UPDATE professional_reviews SET created_at = now() - interval '31 days'
                    WHERE id = ${mine!.id}`;
    expect(ruleOf((await edit().expect(409)).body)).toBe('edit_window_closed');

    const ho = homeowners[4]!;
    const [j] = await h.db.sql<{ id: string }[]>`
      SELECT id FROM projects WHERE homeowner_user_id = ${ho.userId} AND status = 'handover' LIMIT 1`;
    const link = ReviewRequestCreated.parse(
      (
        await request(server())
          .post(`/api/v1/projects/${j!.id}/review-request`)
          .set(bearer(pro.token))
          .expect(201)
      ).body,
    );
    await h.db.sql`UPDATE review_requests SET created_at = now() - interval '31 days',
                     expires_at = now() - interval '1 day' WHERE project_id = ${j!.id}`;
    const opened = await request(server())
      .get(`/api/v1/review-requests/${link.token}`)
      .set(bearer(ho.token))
      .expect(409);
    expect(ruleOf(opened.body)).toBe('link_expired');
  });

  it('shows an erased author as "A homeowner" (FR-8)', async () => {
    const ho = homeowners[1]!;
    await h.db.sql`UPDATE users SET status = 'deleted', phone = NULL, name = NULL, email = NULL,
                     deleted_at = now() WHERE id = ${ho.userId}`;
    const p = await page();
    expect(p.data.some((r) => r.author_label === 'A homeowner')).toBe(true);
  });
});

describe('public words (HZ-05 AC-6)', () => {
  const ADDRESSES = [
    '12 MG Road, Indore',
    'Her home is 45 Station Street',
    'Flat 12, Green Heights',
    'B-204 Green Heights, Whitefield',
    'A-14 Vasant Vihar, New Delhi',
    '#45, 3rd Cross, Indiranagar, Bengaluru',
    '2nd floor, 14/3 Residency Road, Bengaluru',
    'Lives at 21, 4th Cross, Indiranagar 560038',
  ];
  // Written apart from the product's screen, so a shape it misses still shows in the public scan.
  const ADDRESS_SCAN =
    /(?<!\d)[1-9]\d{2} ?\d{3}(?!\d)|\b(?:flat|house|plot|door)\s*(?:no\.?\s*)?\d|(?<![\w-])[A-Z]-\d{1,4}\b|#\s?\d|\b(?:road|street|marg|lane|nagar|colony|sector|vihar|heights|residency|\d(?:st|nd|rd|th) cross)\b/i;
  // One way to reach or find somebody in each, and only that one.
  const PLANTS = [
    ['phone', 'Call me on 98765 43210'],
    ['email', 'Write to asha.rao@example.com'],
    ['link', 'Photos at www.example.com'],
    ['address', 'Come to Flat 12, MG Road'],
    ...ADDRESSES.map((words) => ['address', words] as const),
  ] as const;
  const strings = (v: unknown): string[] =>
    typeof v === 'string'
      ? [v]
      : v && typeof v === 'object'
        ? Object.values(v).flatMap(strings)
        : [];

  it('refuses them on write, edit and reply, stores nothing, and shows none in public (HZ-05 AC-6)', async () => {
    await h.valkey.flushdb();
    const studio = await k.verifiedPro('Plain Words Studio');
    const author = await k.homeowner('Meghna Iyer', 'homeowner');
    const jobId = await job(author, 'closed', studio);
    const rows = async () =>
      h.db.sql`SELECT r.title, r.body, r.reply_body, r.edited_at,
                      (SELECT count(*)::int FROM professional_review_edits e
                        WHERE e.review_id = r.id) AS edits
                 FROM professional_reviews r WHERE r.project_id = ${jobId}`;
    const refused = async (res: request.Test) =>
      expect(codeOf((await res.expect(422)).body)).toBe('BLOCKED_TEXT');

    // The public scan below sees each address shape.
    for (const words of ADDRESSES) expect(words).toMatch(ADDRESS_SCAN);

    for (const [kind, words] of PLANTS) {
      await h.valkey.flushdb();
      expect(screenPublic(words), words).toBe(kind);
      await refused(write(author.token, jobId, { ...GOOD, title: words }));
      await refused(write(author.token, jobId, { ...GOOD, body: `${GOOD.body} ${words}` }));
    }
    expect(await rows()).toHaveLength(0);

    const made = JobReview.parse(
      (await write(author.token, jobId, { ...GOOD, title: 'Good kitchen' }).expect(201)).body,
    );
    const stored = await rows();
    for (const [, words] of PLANTS) {
      await h.valkey.flushdb();
      for (const change of [{ title: words }, { body: `${GOOD.body} ${words}` }]) {
        await refused(
          request(server())
            .patch(`/api/v1/reviews/${made.id}`)
            .set(bearer(author.token))
            .send(change),
        );
      }
      await refused(
        request(server())
          .post(`/api/v1/reviews/${made.id}/reply`)
          .set(bearer(studio.token))
          .send({ body: words }),
      );
    }
    expect(await rows()).toEqual(stored);

    await request(server())
      .post(`/api/v1/reviews/${made.id}/reply`)
      .set(bearer(studio.token))
      .send({ body: 'Thank you.' })
      .expect(200);
    const [mine] = await h.db.sql<{ slug: string }[]>`
      SELECT slug FROM professionals WHERE id = ${studio.proId}`;
    const people = await h.db.sql<{ phone: string }[]>`
      SELECT phone FROM users WHERE id IN (${author.userId}, ${studio.userId})`;
    const reviews = (
      await request(server()).get(`/api/v1/professionals/${mine!.slug}/reviews`).expect(200)
    ).body as { data: unknown[]; next_cursor: string | null };
    // The whole list is this one page.
    expect(reviews.data).toHaveLength(1);
    expect(reviews.next_cursor).toBeNull();
    const profile = (await request(server()).get(`/api/v1/professionals/${mine!.slug}`).expect(200))
      .body as unknown;
    expect(JSON.stringify(profile)).toContain('Plain Words Studio');
    for (const answer of [reviews, profile]) {
      expect(
        phonesIn(
          answer,
          people.map((p) => p.phone),
        ),
      ).toEqual([]);
      // Text by text: two harmless fields must not add up to an address.
      expect(strings(answer).filter(containsAddress)).toEqual([]);
      // Ids and links are digits that nobody typed, and can hold six in a row by chance.
      const typed = strings(answer).map((t) =>
        t
          .replace(/https?:\/\/\S+/g, '')
          .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, ''),
      );
      expect(typed.length).toBeGreaterThan(3);
      expect(typed.filter((t) => ADDRESS_SCAN.test(t))).toEqual([]);
    }
  });
});

describe('audit', () => {
  it('records each staff decision and each write with its actor', async () => {
    const rows = await h.db.sql<{ action: string; actor_type: string }[]>`
      SELECT DISTINCT action, actor_type::text AS actor_type FROM audit_log
       WHERE entity_type = 'professional_review'`;
    const seen = rows.map((r) => `${r.actor_type}:${r.action}`);
    expect(seen).toContain('user:review.created');
    expect(seen.some((a) => /^staff:review\.(publish|hold|remove)$/.test(a))).toBe(true);
  });
});
