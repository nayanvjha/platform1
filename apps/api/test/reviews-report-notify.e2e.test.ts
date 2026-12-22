import { randomUUID } from 'node:crypto';
import { ErrorEnvelope, ReportCreated } from '@tatva/contracts';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { conversationKit } from './conversations';
import { createHarness, type Harness } from './harness';
import { bearer } from './member';
import { ADMIN_ORIGIN, staffSession } from './staff-session';

/**
 * HZ-05 follow-up: a published review can be reported (`review` report target), and the review
 * events notify with fixed lines: NTF-60 to the professional (a new review), NTF-61 to the author
 * (their review removed), NTF-62 to the professional (their dispute decided). Push goes to every
 * ready device of the recipient, Android and iOS alike (one outbox row per device).
 */
let h: Harness;
let k: ReturnType<typeof conversationKit>;
let pro: { token: string; userId: string; proId: string };
let author: { token: string; userId: string };
let bystander: { token: string; userId: string };
let ops: string;
const server = () => h.app.getHttpServer();
const setFlag = (enabled: boolean) =>
  h.db
    .sql`UPDATE settings SET value = ${JSON.stringify({ enabled })}::jsonb WHERE key = 'features.mvx_reviews'`;

async function reviewedJob(): Promise<{ jobId: string; reviewId: string }> {
  const conversation = await k.enquire(author.token, pro.proId);
  const [row] = await h.db.sql<{ id: string }[]>`
    INSERT INTO projects (conversation_id, homeowner_user_id, professional_id, title, status,
                          accepted_estimate_version, accepted_at, closed_at, created_by_user_id)
    VALUES (${conversation.conversation.id}, ${author.userId}, ${pro.proId}, 'Kitchen', 'closed',
            1, now(), now(), ${pro.userId})
    RETURNING id`;
  const res = await request(server())
    .post(`/api/v1/projects/${row!.id}/review`)
    .set(bearer(author.token))
    .send({ rating: 4, body: 'Neat work, on time, and the site was left clean.' })
    .expect(201);
  return { jobId: row!.id, reviewId: (res.body as { id: string }).id };
}

const report = (token: string, targetId: string) =>
  request(server())
    .post('/api/v1/reports')
    .set(bearer(token))
    .set('Idempotency-Key', randomUUID())
    .send({ target_type: 'review', target_id: targetId, reason: 'fake' });
const decide = (id: string, decision: string, reason_code = 'abusive') =>
  request(server())
    .post(`/api/v1/admin/reviews/${id}/decision`)
    .set('Cookie', ops)
    .set('Origin', ADMIN_ORIGIN)
    .set('X-Action-Reason', encodeURIComponent('Checked the job record'))
    .send({ decision, reason_code });
const notices = (userId: string, code: string) =>
  h.db.sql<{ title: string; body: string | null }[]>`
    SELECT title, body FROM notifications WHERE user_id = ${userId} AND event_code = ${code}`;

beforeAll(async () => {
  h = await createHarness({ valkeyDb: 12 });
  k = conversationKit(h, '9441');
  pro = await k.verifiedPro('Meera Interiors');
  author = await k.homeowner('Ritu Menon', 'homeowner');
  bystander = await k.homeowner('Ira Shah', 'homeowner');
  ops = await staffSession(h, 'ops-review-report@tatva.test', 'ops');
  await h.valkey.flushdb();
});
beforeEach(async () => {
  await setFlag(true);
});
afterAll(async () => {
  if (h) await setFlag(false);
  await h?.close();
});

describe('reporting a review', () => {
  it('lets a member report a published review and raises it for staff, never holding it', async () => {
    const { reviewId } = await reviewedJob();
    const created = ReportCreated.parse((await report(bystander.token, reviewId).expect(201)).body);
    const [r] = await h.db.sql<{ target_type: string; subject_user_id: string }[]>`
      SELECT target_type::text, subject_user_id FROM reports WHERE id = ${created.report_id}`;
    expect(r).toEqual({ target_type: 'review', subject_user_id: author.userId });
    const [rev] = await h.db.sql<{ status: string }[]>`
      SELECT status FROM professional_reviews WHERE id = ${reviewId}`;
    expect(rev!.status).toBe('published');
  });

  it('refuses the author and the professional, and answers 404 for an unknown review or the switch off', async () => {
    const { reviewId } = await reviewedJob();
    // Own content is SELF_TARGET, 422 (D-P10-37), for the author and for the professional.
    const codeOf = (body: unknown) => ErrorEnvelope.parse(body).error.code;
    expect(codeOf((await report(author.token, reviewId).expect(422)).body)).toBe('SELF_TARGET');
    expect(codeOf((await report(pro.token, reviewId).expect(422)).body)).toBe('SELF_TARGET');
    await report(bystander.token, randomUUID()).expect(404);
    await setFlag(false);
    await report(bystander.token, reviewId).expect(404);
  });

  it('answers 404 for a held review, so a report never confirms a hidden one', async () => {
    const { reviewId } = await reviewedJob();
    await decide(reviewId, 'hold').expect(200);
    await report(bystander.token, reviewId).expect(404);
  });
});

describe('review notifications', () => {
  it('tells the professional a review exists with a fixed line, never the words', async () => {
    const { reviewId } = await reviewedJob();
    const rows = await notices(pro.userId, 'NTF-60');
    expect(rows.length).toBeGreaterThan(0);
    const all = JSON.stringify(rows);
    expect(all).not.toContain('Neat work');
    expect(all).not.toContain('Ritu');
    const [n] = await h.db.sql<{ deep_link: string | null }[]>`
      SELECT deep_link FROM notifications WHERE user_id = ${pro.userId} AND dedupe_key = ${`ntf60:${reviewId}`}`;
    expect(n!.deep_link).toMatch(/^\/record\//);
  });

  it('tells the author when their review is removed, once, and the professional when a dispute is decided', async () => {
    const { reviewId } = await reviewedJob();
    await request(server())
      .post(`/api/v1/reviews/${reviewId}/dispute`)
      .set(bearer(pro.token))
      .send({ reason_code: 'factually_wrong', note: 'The dates are wrong' })
      .expect(200);
    const before = (await notices(author.userId, 'NTF-61')).length;
    await decide(reviewId, 'remove').expect(200);
    await decide(reviewId, 'remove').expect(200);
    expect((await notices(author.userId, 'NTF-61')).length).toBe(before + 1);
    const decided = await h.db.sql<{ dedupe_key: string }[]>`
      SELECT dedupe_key FROM notifications WHERE user_id = ${pro.userId} AND event_code = 'NTF-62'`;
    expect(decided.length).toBe(1);
  });

  it('tells the author when staff hide their review and when it is shown again, in fixed words', async () => {
    const { reviewId } = await reviewedJob();
    const titles = async () =>
      (
        await h.db.sql<{ title: string }[]>`
          SELECT title FROM notifications WHERE user_id = ${author.userId} AND event_code = 'NTF-61'
           ORDER BY created_at`
      ).map((r) => r.title);
    const before = (await titles()).length;
    // Publishing a review that is already public changes nothing, so it says nothing.
    await decide(reviewId, 'publish').expect(200);
    expect(await titles()).toHaveLength(before);
    await decide(reviewId, 'hold').expect(200);
    await decide(reviewId, 'hold').expect(200);
    await decide(reviewId, 'publish').expect(200);
    const said = (await titles()).slice(before);
    expect(said).toHaveLength(2);
    expect(said[0]).toMatch(/is hidden for now\.$/);
    expect(said[1]).toMatch(/is shown again\.$/);
  });

  it('queues a push for every ready device, Android and iOS', async () => {
    for (const platform of ['ios', 'android']) {
      await h.db.sql`
        INSERT INTO devices (user_id, installation_id, platform, push_token, os_permission, app_version)
        VALUES (${pro.userId}, ${`review-${platform}-device`}, ${platform},
                ${`ExponentPushToken[review-${platform}]`}, 'granted', '1.0.0')
        ON CONFLICT (user_id, installation_id) DO NOTHING`;
    }
    const { reviewId } = await reviewedJob();
    const rows = await h.db.sql<{ platform: string }[]>`
      SELECT dv.platform::text
        FROM notification_deliveries d
        JOIN notifications n ON n.id = d.notification_id
        JOIN devices dv ON dv.id = d.device_id
       WHERE n.dedupe_key = ${`ntf60:${reviewId}`} AND d.channel = 'push'`;
    expect(rows.map((r) => r.platform).sort()).toEqual(['android', 'ios']);
  });
});
