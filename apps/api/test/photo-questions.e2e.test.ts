import { randomUUID } from 'node:crypto';
import {
  AdminReportCase,
  CommunityLimitsSetting,
  HomeStoryState,
  MyPhotoQuestion,
  MyPhotoQuestionPage,
  NotificationList,
  ProPhotoQuestion,
  ProPhotoQuestionPage,
  PublicPhotoAnswers,
} from '@tatva/contracts';
import { recomputeQuestionStats } from '@tatva/db';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { conversationKit, errorOf } from './conversations';
import { createHarness, type Harness } from './harness';
import { bearer } from './member';
import { ADMIN_ORIGIN, staffSession } from './staff-session';

/**
 * PT-09 private questions on a photo: only the asker, the professional and staff read one (AC-2);
 * three a day also under concurrent sends; contact details refused (AC-9); the answer-rate rule
 * (AC-4); blocks, suspension and the clock; the legal gate on published answers; reports hold the
 * words. TEST FIXTURES only.
 */
let h: Harness;
let k: ReturnType<typeof conversationKit>;
type Member = { token: string; userId: string };
type Pro = Member & { proId: string };
let pro: Pro;
let pro2: Pro;
let asker: Member;
let other: Member;
let home: string;
let photo: string;
let otherPhoto: string;
let staff: string;

const API = '/api/v1';
const TEXT = 'Which stone is on the floor here?';
const setFlag = (key: string, enabled: boolean) =>
  h.db.sql`INSERT INTO settings (key, value, description)
           VALUES (${`features.${key}`}, ${JSON.stringify({ enabled })}::jsonb, 'test')
           ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`;
const get = (path: string, who?: Member) => {
  const r = request(k.server()).get(`${API}${path}`);
  return who ? r.set(bearer(who.token)) : r;
};
const post = (path: string, who: Member, body: object, key: string = randomUUID()) =>
  request(k.server())
    .post(`${API}${path}`)
    .set(bearer(who.token))
    .set('Idempotency-Key', key)
    .send(body);
const ask = (who: Member, question = TEXT, image = photo, key?: string) =>
  post(`/photos/${image}/questions`, who, { question }, key);
const asked = async (who: Member = asker, question = TEXT) =>
  MyPhotoQuestion.parse((await ask(who, question).expect(201)).body);
const answer = (who: Member, id: string, body: object = { answer: 'Kota stone, honed.' }) =>
  post(`/questions/${id}/answer`, who, body);
const decline = (who: Member, id: string, reason = 'no_time') =>
  post(`/questions/${id}/decline`, who, { reason });
const mine = async (who: Member = asker, query = '') =>
  MyPhotoQuestionPage.parse((await get(`/me/questions${query}`, who).expect(200)).body).data;
const received = async (who: Member = pro, query = '') =>
  ProPhotoQuestionPage.parse(
    (await get(`/professionals/me/questions${query}`, who).expect(200)).body,
  ).data;
const published = (who?: Member) => get(`/portfolio-images/${photo}/questions`, who);
const report = (who: Member, target_type: string, target_id: string) =>
  post('/reports', who, { target_type, target_id, reason: 'spam' });
const block = (a: string, b: string) =>
  h.db.sql`INSERT INTO blocks (blocker_user_id, blocked_user_id) VALUES (${a}, ${b})`;
const suspend = (userId: string, on: boolean) =>
  on
    ? h.db
        .sql`UPDATE users SET status = 'suspended', suspended_at = now(), suspension_reason_code = 'abuse'
                WHERE id = ${userId}`
    : h.db
        .sql`UPDATE users SET status = 'active', suspended_at = NULL, suspension_reason_code = NULL
                WHERE id = ${userId}`;
const notices = (userId: string, code: string) =>
  h.db.sql<{ title: string }[]>`
    SELECT title FROM notifications WHERE user_id = ${userId} AND event_code = ${code}`;
const firstPhoto = async (projectId: string) =>
  (
    await h.db.sql<{ id: string }[]>`
      SELECT id FROM portfolio_images WHERE project_id = ${projectId} ORDER BY sort_order LIMIT 1`
  )[0]!.id;

beforeAll(async () => {
  h = await createHarness({ valkeyDb: 9 });
  k = conversationKit(h, '9718');
  pro = await k.verifiedPro('Meera Shah');
  pro2 = await k.verifiedPro('Nikhil Rao');
  home = (await k.kit.published(pro.token, 1, 'Quiet flat')).id;
  photo = await firstPhoto(home);
  otherPhoto = await firstPhoto((await k.kit.published(pro2.token, 1, 'Corner house')).id);
  asker = await k.homeowner('Asha Rao', 'homeowner');
  other = await k.homeowner('Ravi Kumar', 'homeowner');
  staff = await staffSession(h, 'ops@tatva.test', 'ops');
});
beforeEach(async () => {
  await h.valkey.flushdb();
  await setFlag('mvx_community_follows', true);
  await setFlag('mvx_photo_questions', true);
  await setFlag('mvx_photo_answers_public', false);
  await h.db.sql`DELETE FROM notifications WHERE event_code IN ('NTF-25', 'NTF-29')`;
  await h.db.sql`DELETE FROM photo_questions`;
  await h.db.sql`DELETE FROM professional_question_stats`;
  await h.db.sql`DELETE FROM blocks`;
});
afterAll(async () => {
  await h?.close();
});

describe('PT-09 questions switch', () => {
  it('answers 404 on every route while the switch is off', async () => {
    const q = await asked();
    await setFlag('mvx_photo_answers_public', true);
    await setFlag('mvx_photo_questions', false);
    await ask(asker).expect(404);
    await get('/me/questions', asker).expect(404);
    await get('/professionals/me/questions', pro).expect(404);
    await answer(pro, q.id).expect(404);
    await decline(pro, q.id).expect(404);
    await published().expect(404);
    await report(pro, 'photo_question', q.id).expect(404);
  });
});

describe('PT-09 asking', () => {
  it('sends a private question, tells the professional once, and replays by key', async () => {
    const key = randomUUID();
    const first = MyPhotoQuestion.parse((await ask(asker, TEXT, photo, key).expect(201)).body);
    expect(first).toMatchObject({ status: 'waiting', question: TEXT, answer: null });
    const hours = (Date.parse(first.expires_at) - Date.parse(first.asked_at)) / 3_600_000;
    expect(hours).toBeCloseTo(72, 2);
    const again = await ask(asker, TEXT, photo, key);
    expect(MyPhotoQuestion.parse(again.body).id).toBe(first.id);
    expect(await mine()).toHaveLength(1);
    expect(await notices(pro.userId, 'NTF-25')).toHaveLength(1);

    const [seen] = await received();
    expect(seen).toMatchObject({ id: first.id, question: TEXT, asker_first_name: 'Asha' });
    const text = JSON.stringify(seen);
    expect(text).not.toContain(asker.userId);
    expect(text).not.toContain('Rao');
  });

  it("refuses a guest, one's own photo, and a photo that is not public", async () => {
    await request(k.server())
      .post(`${API}/photos/${photo}/questions`)
      .set('Idempotency-Key', randomUUID())
      .send({ question: TEXT })
      .expect(401);
    expect(errorOf((await ask(pro)).body).code).toBe('SELF_TARGET');
    await ask(asker, TEXT, randomUUID()).expect(404);
    await h.db.sql`UPDATE portfolio_projects SET status = 'draft' WHERE id = ${home}`;
    try {
      await ask(asker).expect(404);
    } finally {
      await h.db.sql`UPDATE portfolio_projects SET status = 'published' WHERE id = ${home}`;
    }
  });

  it('takes 5 to 280 characters', async () => {
    await ask(asker, 'Tile').expect(400);
    await ask(asker, 'a'.repeat(281)).expect(400);
    await ask(asker, 'Tile?').expect(201);
    await ask(asker, 'a'.repeat(280)).expect(201);
  });

  it.each([
    'Call me on 98765 43210 please',
    'My number is +91 9876543210',
    'Write to asha.rao@example.com',
    'asha.rao (at) example.com, thanks',
    'See https://example.com/floor',
    'Is it like www.example.com shows?',
  ])('refuses contact details in a question: %s', async (text) => {
    const res = await ask(asker, text);
    expect(errorOf(res.body).code).toBe('BLOCKED_TEXT');
    expect(await mine()).toHaveLength(0);
  });

  it('stops at three a day, also when eight arrive together, and opens again after 24 hours', async () => {
    const sent = await Promise.all(
      Array.from({ length: 8 }, (_, i) => ask(asker, `Question number ${i}?`)),
    );
    expect(sent.filter((r) => r.status === 201)).toHaveLength(3);
    const refused = sent.filter((r) => r.status !== 201);
    for (const r of refused) {
      expect(r.status).toBe(429);
      expect(errorOf(r.body).code).toBe('QUESTION_LIMIT_REACHED');
      expect(Number(r.headers['retry-after'])).toBeGreaterThan(0);
    }
    expect(await mine()).toHaveLength(3);
    await ask(other).expect(201);
    await h.db.sql`UPDATE photo_questions SET asked_at = asked_at - interval '25 hours',
                     expires_at = expires_at - interval '25 hours' WHERE asker_user_id = ${asker.userId}`;
    await ask(asker).expect(201);
  });
});

describe('PT-09 who can read a waiting question (AC-2)', () => {
  it('is 404 or absent for six others, and there for its two people', async () => {
    const q = await asked();
    // 1. another member and 2. another professional try to block by it, which would confirm it exists;
    await post('/blocks', other, { question_id: q.id }).expect(404);
    await post('/blocks', pro2, { question_id: q.id }).expect(404);
    // 3. another professional answers, 4. declines;
    await answer(pro2, q.id).expect(404);
    await decline(pro2, q.id).expect(404);
    // 5. another member and 6. another professional report it, which would confirm it exists.
    await report(other, 'photo_question', q.id).expect(404);
    await report(pro2, 'photo_question', q.id).expect(404);
    // Nor on the photo's public read, nor in anyone else's list.
    await published().expect(404);
    await published(other).expect(404);
    expect(await mine(other)).toEqual([]);
    expect(await mine(pro)).toEqual([]);
    expect(await received(pro2)).toEqual([]);
    // Nor does the asker get to answer it.
    expect((await answer(asker, q.id)).status).toBeGreaterThanOrEqual(400);

    expect((await mine()).map((x) => x.id)).toEqual([q.id]);
    expect((await received()).map((x) => x.id)).toEqual([q.id]);
  });

  it('stays private to others even while published answers are on', async () => {
    await setFlag('mvx_photo_answers_public', true);
    await asked();
    expect(PublicPhotoAnswers.parse((await published(other).expect(200)).body).data).toEqual([]);
  });
});

describe('PT-09 answering', () => {
  it('answers privately once, tells the asker, and refuses a second answer', async () => {
    const q = await asked();
    const res = ProPhotoQuestion.parse((await answer(pro, q.id).expect(200)).body);
    expect(res).toMatchObject({ status: 'answered', publish_wished: false, answer_public: false });
    expect((await mine())[0]).toMatchObject({ status: 'answered', answer: 'Kota stone, honed.' });
    expect(await notices(asker.userId, 'NTF-29')).toHaveLength(1);
    // Both notices read with the schema installed apps already hold, and are not marked stale.
    for (const [who, code] of [
      [asker, 'NTF-29'],
      [pro, 'NTF-25'],
    ] as const) {
      const list = NotificationList.parse((await get('/notifications', who).expect(200)).body);
      const row = list.data.find((n) => n.event_code === code);
      expect(row).toMatchObject({ entity_id: q.id, deep_link: '/notifications', stale: false });
    }
    expect(errorOf((await answer(pro, q.id)).body).code).toBe('INVALID_STATE');
    expect(errorOf((await decline(pro, q.id)).body).code).toBe('INVALID_STATE');
    const text = await answer(pro, (await asked()).id, { answer: 'Call me on 98765 43210' });
    expect(errorOf(text.body).code).toBe('BLOCKED_TEXT');
  });

  it('declines with a neutral reason and offers a consultation', async () => {
    const q = await asked();
    await decline(pro, q.id, 'because I said so').expect(400);
    await decline(pro, q.id, 'cannot_share').expect(200);
    expect((await mine())[0]).toMatchObject({
      status: 'declined',
      decline_reason: 'cannot_share',
      offer_consultation: true,
    });
  });

  it('keeps "publish" as a wish while the legal gate is closed, and never publishes it later', async () => {
    const q = await asked();
    const res = ProPhotoQuestion.parse(
      (await answer(pro, q.id, { answer: 'Kota stone.', publish: true }).expect(200)).body,
    );
    expect(res).toMatchObject({ publish_wished: true, answer_public: false });
    await published().expect(404);
    await published(other).expect(404);
    await report(other, 'photo_answer', q.id).expect(404);
    await setFlag('mvx_photo_answers_public', true);
    expect(PublicPhotoAnswers.parse((await published().expect(200)).body).data).toEqual([]);
  });

  it('shows a published answer without the asker, and hides it again when the gate closes', async () => {
    await setFlag('mvx_photo_answers_public', true);
    const q = await asked();
    await answer(pro, q.id, { answer: 'Kota stone.', publish: true }).expect(200);
    const res = await published().expect(200);
    const [row] = PublicPhotoAnswers.parse(res.body).data;
    expect(row).toMatchObject({ id: q.id, question: TEXT, answer: 'Kota stone.' });
    expect(JSON.stringify(res.body)).not.toMatch(new RegExp(`Asha|${asker.userId}`));
    expect((await mine())[0]!.answer_public).toBe(true);
    // A block between the reader and either person hides it.
    await block(other.userId, asker.userId);
    expect(PublicPhotoAnswers.parse((await published(other).expect(200)).body).data).toEqual([]);
    await block(pro.userId, other.userId);
    await published(other).expect(404);

    await setFlag('mvx_photo_answers_public', false);
    await published().expect(404);
    expect((await mine())[0]!.answer_public).toBe(false);
  });
});

describe('PT-09 answer-rate rule (FR-8, AC-4)', () => {
  const state = async () =>
    HomeStoryState.parse((await get(`/community/homes/${home}`, asker).expect(200)).body).ask;

  it.each([
    // settled, answered, shown? Hidden in 3 of 3, shown just inside the rule.
    [5, 0, 'consultation'],
    [5, 2, 'consultation'],
    [100, 49, 'consultation'],
    [4, 0, 'ask'],
    [10, 5, 'ask'],
  ] as const)('%i settled, %i answered: %s', async (sample, answered, shown) => {
    await h.db.sql`INSERT INTO professional_question_stats (professional_id, sample, answered)
                   VALUES (${pro.proId}, ${sample}, ${answered})`;
    expect(await state()).toBe(shown);
    const res = await ask(asker);
    if (shown === 'ask') expect(res.status).toBe(201);
    else expect(errorOf(res.body).code).toBe('QUESTIONS_CLOSED');
  });

  it('closes Ask from real questions, through the figures the worker writes', async () => {
    await h.db.sql`UPDATE settings SET value = '{"questions_per_day":10}'::jsonb
                   WHERE key = 'community.limits'`;
    try {
      const ids: string[] = [];
      for (let i = 0; i < 5; i += 1) ids.push((await asked()).id);
      for (const id of ids.slice(0, 2)) await answer(pro, id).expect(200);
      for (const id of ids.slice(2)) await decline(pro, id).expect(200);
      expect(await state()).toBe('ask');
      const run = async (text: string, params: unknown[] = []) =>
        h.db.sql.unsafe(text, params as never[]);
      await recomputeQuestionStats(run as never, CommunityLimitsSetting.parse({}), new Date());
      expect(await state()).toBe('consultation');
    } finally {
      await h.db.sql`UPDATE settings SET value = '{}'::jsonb WHERE key = 'community.limits'`;
    }
  });
});

describe('PT-09 the clock, suspension and blocks', () => {
  it('reads as expired from 72 hours on, before the worker has run', async () => {
    const q = await asked();
    await h.db.sql`UPDATE photo_questions SET asked_at = now() - interval '71 hours 59 minutes',
                     expires_at = now() + interval '1 minute' WHERE id = ${q.id}`;
    expect((await mine())[0]!.status).toBe('waiting');
    await h.db.sql`UPDATE photo_questions SET asked_at = now() - interval '72 hours 1 minute',
                     expires_at = now() - interval '1 minute' WHERE id = ${q.id}`;
    expect((await mine())[0]).toMatchObject({ status: 'expired', offer_consultation: true });
    expect(await mine(asker, '?status=waiting')).toEqual([]);
    expect(errorOf((await answer(pro, q.id)).body).code).toBe('INVALID_STATE');
  });

  it('a suspended professional cannot be asked, and an open question reads as expired', async () => {
    await asked();
    await suspend(pro.userId, true);
    try {
      expect((await mine())[0]).toMatchObject({ status: 'expired', offer_consultation: false });
      await ask(asker).expect(404);
    } finally {
      await suspend(pro.userId, false);
    }
  });

  it('a block either way ends asking, reading and answering', async () => {
    const q = await asked();
    for (const [a, b] of [
      [asker.userId, pro.userId],
      [pro.userId, asker.userId],
    ] as const) {
      await block(a, b);
      await ask(asker).expect(404);
      expect(await mine()).toEqual([]);
      expect(await received()).toEqual([]);
      await answer(pro, q.id).expect(404);
      await decline(pro, q.id).expect(404);
      await h.db.sql`DELETE FROM blocks`;
    }
  });

  it('lets the professional block the asker by the question, and nobody else use it', async () => {
    const q = await asked();
    // This professional already talks to the asker, so only the question's own check refuses.
    await k.enquire(asker.token, pro2.proId);
    await post('/blocks', pro2, { question_id: q.id }).expect(404);
    const res = await post('/blocks', pro, { question_id: q.id });
    expect(res.status).toBeLessThan(300);
    expect(await received()).toEqual([]);
    await ask(asker).expect(404);
  });
});

describe('PT-09 reports', () => {
  it('holds a private question on its first report; staff read it and can restore it', async () => {
    const q = await asked();
    expect(errorOf((await report(asker, 'photo_question', q.id)).body).code).toBe('SELF_TARGET');
    const made = await report(pro, 'photo_question', q.id);
    expect(made.status).toBe(201);
    // PT-10 FR-3: the professional who reported it no longer has it in their queue.
    expect(await received()).toEqual([]);
    expect((await mine())[0]).toMatchObject({ question: TEXT, question_held: true });
    expect(errorOf((await answer(pro, q.id)).body).code).toBe('INVALID_STATE');

    const reportId = (made.body as { report_id: string }).report_id;
    const view = AdminReportCase.parse(
      (
        await request(k.server())
          .get(`${API}/admin/reports/${reportId}`)
          .set('Cookie', staff)
          .set('X-Access-Reason', encodeURIComponent('Report review'))
          .expect(200)
      ).body,
    );
    expect(view.target).toMatchObject({ type: 'photo_question', question: TEXT, held: true });
    const restored = await request(k.server())
      .post(`${API}/admin/moderation/restore`)
      .set('Cookie', staff)
      .set('Origin', ADMIN_ORIGIN)
      .set('X-Action-Reason', encodeURIComponent('Checked the report'))
      .send({
        target_type: 'photo_question',
        target_id: q.id,
        report_id: reportId,
        reason_code: 'other',
        note: 'Nothing wrong with it',
      });
    expect(restored.status, JSON.stringify(restored.body)).toBe(200);
    // Restored for the asker; the reporter's queue stays without it while the report is open.
    expect((await mine())[0]).toMatchObject({ question: TEXT, question_held: false });
    expect(await received()).toEqual([]);
  });

  it('holds a private answer on the first report, and the asker no longer reads it', async () => {
    const q = await asked();
    await answer(pro, q.id).expect(200);
    await report(asker, 'photo_answer', q.id).expect(201);
    expect((await mine())[0]).toMatchObject({ answer: null, answer_held: true });
  });

  it('sends a question only to the professional whose photo it is about', async () => {
    await ask(asker, TEXT, otherPhoto).expect(201);
    expect(await received(pro2)).toHaveLength(1);
    expect(await received(pro)).toHaveLength(0);
  });
});
