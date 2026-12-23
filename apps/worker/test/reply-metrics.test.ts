import { replyFigures, type SqlRunner } from '@tatva/db';
import { connectAs, createTempDatabase } from '@tatva/db/testing';
import { Queue } from 'bullmq';
import { Redis } from 'ioredis';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { LEAD_NUDGE_JOB, runLeadNudges, runStageRecords } from '../src/jobs/lead-nudge';
import { syncPipelineSchedulers } from '../src/jobs/pipeline-schedulers';
import { runPushDelivery } from '../src/jobs/push';
import { FOLLOW_NOTICE_JOB, QUESTION_EXPIRY_JOB } from '../src/jobs/question-expiry';
import { REPLY_METRICS_JOB, runReplyMetrics } from '../src/jobs/reply-metrics';
import { TRUST_BADGES_JOB } from '../src/jobs/trust-badges';
import { FakePushProvider } from '../src/push/provider';

/**
 * HZ-10: the nightly figures (median equals a hand calculation on 15 replies, AC-3; idempotent) and
 * the one 48 hour reminder, both run with the worker's own rights. TEST FIXTURES only.
 */
let temp: Awaited<ReturnType<typeof createTempDatabase>>;
let worker: ReturnType<typeof connectAs>;
let proUser: string;
let proId: string;

const flag = (enabled: boolean) => temp.sql`
  UPDATE settings SET value = ${JSON.stringify({ enabled })}::jsonb WHERE key = 'features.mvx_pro_pipeline'`;
const user = async (n: number) =>
  (
    await temp.sql<{ id: string }[]>`
      INSERT INTO users (phone, name, status, active_role)
      VALUES (${`+9198000009${String(n).padStart(2, '0')}`}, ${`Fixture ${n}`}, 'active', 'homeowner')
      RETURNING id`
  )[0]!.id;
/** A conversation started `ageDays` ago, answered after `replyS` seconds (null: not yet). */
const conversation = async (client: string, ageDays: number, replyS: number | null) =>
  (
    await temp.sql<{ id: string }[]>`
      INSERT INTO conversations (homeowner_user_id, professional_id, status, created_at, first_reply_at)
      VALUES (${client}, ${proId}, ${replyS === null ? 'new' : 'active'},
              now() - make_interval(days => ${ageDays}),
              now() - make_interval(days => ${ageDays}) + make_interval(secs => ${replyS}))
      RETURNING id`
  )[0]!.id;
const card = async () =>
  (
    await temp.sql<{ median: number | null; sample: number }[]>`
      SELECT first_reply_median_s AS median, first_reply_sample_size AS sample
        FROM professionals WHERE id = ${proId}`
  )[0]!;

let waiting: string;

beforeAll(async () => {
  temp = await createTempDatabase();
  worker = connectAs(temp.url, 'tatva_worker');
  proUser = await user(0);
  const [category] = await temp.sql<{ id: string }[]>`
    SELECT id FROM categories WHERE slug = 'painters'`;
  const [pro] = await temp.sql<{ id: string }[]>`
    INSERT INTO professionals (user_id, slug, display_name, primary_category_id)
    VALUES (${proUser}, 'fixture-pro', 'Fixture Pro', ${category!.id}) RETURNING id`;
  proId = pro!.id;
  // 15 replies in the window, after 1 to 15 hours, and 3 old slow ones outside it.
  for (let i = 1; i <= 15; i += 1) await conversation(await user(i), 10, i * 3600);
  for (let i = 16; i <= 18; i += 1) await conversation(await user(i), 200, 40 * 86400);
  waiting = await conversation(await user(19), 3, null);
});
afterAll(async () => {
  await worker?.end();
  await temp?.drop();
});

describe('HZ-10 jobs', () => {
  it('do nothing while the switch is off', async () => {
    await flag(false);
    expect(await runReplyMetrics(worker)).toEqual({ professionals: 0 });
    expect(await runLeadNudges(worker)).toEqual({ sent: 0 });
  });

  it('stores the 90 day median the panel reads, and the same on a second run', async () => {
    await flag(true);
    await runReplyMetrics(worker);
    await runReplyMetrics(worker);
    // Hand calculation: the middle of 1..15 hours is 8 hours. It is kept beside the all-time
    // figure (1..15 hours and three of 40 days: the middle is 9.5 hours), never over it.
    expect(await card()).toEqual({ median: 9.5 * 3600, sample: 18 });
    const [m] = await temp.sql<{ median: number; sample: number }[]>`
      SELECT median_first_reply_s AS median, reply_sample AS sample
        FROM professional_metrics WHERE professional_id = ${proId}`;
    expect(m).toEqual({ median: 8 * 3600, sample: 15 });
    const run: SqlRunner = async (text, params) => await temp.sql.unsafe(text, params as never[]);
    expect(await replyFigures(run, proId, true)).toEqual({
      reply_sample: 15,
      median_s: 8 * 3600,
    });
    const rows = await temp.sql<{ median_first_reply_s: number; reply_sample: number }[]>`
      SELECT median_first_reply_s, reply_sample FROM professional_metrics`;
    expect(rows).toEqual([{ median_first_reply_s: 8 * 3600, reply_sample: 15 }]);
  });

  it('reminds once for a client waiting over 48 hours, and never across a block', async () => {
    const reminders = () => temp.sql<{ user_id: string; deep_link: string; body: string }[]>`
      SELECT user_id, deep_link, body FROM notifications WHERE event_code = 'NTF-28'`;
    const [c] = await temp.sql<{ homeowner_user_id: string }[]>`
      SELECT homeowner_user_id FROM conversations WHERE id = ${waiting}`;
    await temp.sql`INSERT INTO blocks (blocker_user_id, blocked_user_id)
                   VALUES (${c!.homeowner_user_id}, ${proUser})`;
    expect(await runLeadNudges(worker)).toEqual({ sent: 0 });
    await temp.sql`DELETE FROM blocks`;
    expect(await runLeadNudges(worker)).toEqual({ sent: 1 });
    expect(await runLeadNudges(worker)).toEqual({ sent: 0 });
    expect(await reminders()).toEqual([
      {
        user_id: proUser,
        deep_link: `/messages/${waiting}`,
        body: 'Open the conversation to answer.',
      },
    ]);
  });
});

describe('HZ-10 reminder: none once answered or blocked', () => {
  const lead = async (n: number) => {
    const client = await user(n);
    return { client, id: await conversation(client, 3, null) };
  };
  const reminded = async (id: string) =>
    (
      await temp.sql<{ n: number }[]>`
        SELECT count(*)::int AS n FROM notifications
         WHERE event_code = 'NTF-28' AND entity_id = ${id}`
    )[0]!.n;
  const reply = (id: string) => temp.sql`
    UPDATE conversations SET status = 'active', first_reply_at = now() - interval '1 hour'
     WHERE id = ${id}`;
  const block = (by: string, of: string) =>
    temp.sql`INSERT INTO blocks (blocker_user_id, blocked_user_id) VALUES (${by}, ${of})`;

  it('sends nothing once answered, or across a block in either direction', async () => {
    const answered = await lead(30);
    await reply(answered.id);
    const byPro = await lead(31);
    await block(proUser, byPro.client);
    const byClient = await lead(32);
    await block(byClient.client, proUser);
    const open = await lead(33);
    expect(await runLeadNudges(worker)).toEqual({ sent: 1 });
    expect(await runLeadNudges(worker)).toEqual({ sent: 0 });
    expect(await Promise.all([answered, byPro, byClient, open].map((l) => reminded(l.id)))).toEqual(
      [0, 0, 0, 1],
    );
    const [other] = await temp.sql<{ n: number }[]>`
      SELECT count(*)::int AS n FROM notification_deliveries d
        JOIN notifications x ON x.id = d.notification_id
       WHERE x.event_code = 'NTF-28' AND d.channel <> 'push'`;
    expect(other!.n).toBe(0);
  });

  it('drops a queued push once the professional replied, blocked, or the switch went off', async () => {
    const [notice] = await temp.sql<{ id: string }[]>`
      SELECT id FROM legal_notices WHERE 'notifications' = ANY (purposes) LIMIT 1`;
    await temp.sql`INSERT INTO consents (user_id, notice_id, purposes, action)
      VALUES (${proUser}, ${notice!.id}, '{account,notifications}', 'given')`;
    await temp.sql`INSERT INTO devices (user_id, installation_id, platform, push_token, os_permission, app_version)
      VALUES (${proUser}, 'install-hz10-abcd', 'android', 'ExponentPushToken[fixture-hz10]', 'granted', '0.4.0')`;
    const queuedFor = async (n: number) => {
      const l = await lead(n);
      expect(await runLeadNudges(worker)).toEqual({ sent: 1 });
      const [d] = await temp.sql<{ id: string }[]>`
        SELECT d.id FROM notification_deliveries d JOIN notifications x ON x.id = d.notification_id
         WHERE x.entity_id = ${l.id} AND d.channel = 'push'`;
      return { ...l, delivery: d!.id };
    };
    const send = (id: string) => runPushDelivery(worker, new FakePushProvider(), id);
    const dropped = { outcome: 'suppressed', reason: 'no_longer_waiting' };

    const still = await queuedFor(40);
    expect(await send(still.delivery)).toMatchObject({ outcome: 'sent' });
    const replied = await queuedFor(41);
    await reply(replied.id);
    expect(await send(replied.delivery)).toMatchObject(dropped);
    const blocked = await queuedFor(42);
    await block(blocked.client, proUser);
    expect(await send(blocked.delivery)).toMatchObject(dropped);
    const off = await queuedFor(43);
    await flag(false);
    expect(await send(off.delivery)).toMatchObject(dropped);
    await flag(true);
  });
});

describe('HZ-10 automatic stage moves', () => {
  it('records each as a system event once, and leaves a hand move alone', async () => {
    const id = await conversation(await user(50), 5, 3600);
    const events = () => temp.sql<{ from_stage: string; to_stage: string; actor: string }[]>`
      SELECT from_stage, to_stage, actor FROM lead_stage_events
       WHERE conversation_id = ${id} ORDER BY created_at`;
    await flag(false);
    expect(await runStageRecords(worker)).toEqual({ recorded: 0 });
    await flag(true);
    await runStageRecords(worker);
    await runStageRecords(worker);
    expect(await events()).toEqual([{ from_stage: 'new', to_stage: 'contacted', actor: 'system' }]);
    // Stamped with the reply's own time, not the time of the pass.
    const [t] = await temp.sql<{ same: boolean }[]>`
      SELECT abs(extract(epoch FROM e.created_at - c.first_reply_at)) < 0.001 AS same FROM lead_stage_events e
        JOIN conversations c ON c.id = e.conversation_id WHERE c.id = ${id}`;
    expect(t!.same).toBe(true);
    await temp.sql`INSERT INTO lead_pipeline (conversation_id, professional_id, stage)
                   VALUES (${id}, ${proId}, 'site_visit')`;
    expect(await runStageRecords(worker)).toEqual({ recorded: 0 });
    // An accepted job is a newer fact nobody can move away from.
    await temp.sql`
      INSERT INTO projects (conversation_id, homeowner_user_id, professional_id, title, status,
                            accepted_estimate_version, accepted_at, created_by_user_id)
      SELECT c.id, c.homeowner_user_id, c.professional_id, 'Kitchen', 'active', 1, now(), ${proUser}
        FROM conversations c WHERE c.id = ${id}`;
    expect(await runStageRecords(worker)).toEqual({ recorded: 1 });
    expect((await events()).at(-1)).toMatchObject({ to_stage: 'won', actor: 'system' });
  });
});

describe('HZ-10 schedules', () => {
  it('exist only while the switch is on, and off leaves nothing queued under their names', async () => {
    const redis = new Redis(`${process.env.TEST_VALKEY_URL ?? 'redis://127.0.0.1:6380'}/12`, {
      maxRetriesPerRequest: null,
    });
    const queue = new Queue('hz10-schedules-test', { connection: redis });
    const names = async () => ({
      schedulers: (await queue.getJobSchedulers()).map((j) => j.key).sort(),
      queued: (await queue.getJobs(['delayed', 'waiting', 'prioritized']))
        .map((j) => j.name)
        .sort(),
    });
    try {
      await queue.obliterate({ force: true });
      await flag(false);
      await syncPipelineSchedulers(worker, queue);
      expect(await names()).toEqual({ schedulers: [], queued: [] });
      await flag(true);
      await syncPipelineSchedulers(worker, queue);
      await syncPipelineSchedulers(worker, queue);
      const both = [LEAD_NUDGE_JOB, REPLY_METRICS_JOB].sort();
      expect(await names()).toEqual({ schedulers: both, queued: both });
      // HZ-11: the badge schedule exists only while its own switch is on.
      const badges = (on: boolean) => temp.sql`
        UPDATE settings SET value = ${JSON.stringify({ enabled: on })}::jsonb
         WHERE key = 'features.mvx_trust_badges'`;
      await badges(true);
      await syncPipelineSchedulers(worker, queue);
      expect((await names()).schedulers).toEqual([...both, TRUST_BADGES_JOB].sort());
      await badges(false);
      await syncPipelineSchedulers(worker, queue);
      expect((await names()).schedulers).toEqual(both);
      // PT-09: each schedule follows its own switch.
      const community = (name: string, on: boolean) => temp.sql`
        UPDATE settings SET value = ${JSON.stringify({ enabled: on })}::jsonb WHERE key = ${name}`;
      await community('features.mvx_photo_questions', true);
      await syncPipelineSchedulers(worker, queue);
      expect((await names()).schedulers).toEqual([...both, QUESTION_EXPIRY_JOB].sort());
      await community('features.mvx_photo_questions', false);
      await community('features.mvx_community_follows', true);
      await syncPipelineSchedulers(worker, queue);
      expect((await names()).schedulers).toEqual([...both, FOLLOW_NOTICE_JOB].sort());
      await community('features.mvx_community_follows', false);
      await flag(false);
      await syncPipelineSchedulers(worker, queue);
      expect(await names()).toEqual({ schedulers: [], queued: [] });
    } finally {
      await queue.obliterate({ force: true });
      await queue.close();
      redis.disconnect();
    }
  });
});
