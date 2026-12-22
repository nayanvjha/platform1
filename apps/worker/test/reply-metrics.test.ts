import { replyFigures, type SqlRunner } from '@tatva/db';
import { connectAs, createTempDatabase } from '@tatva/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runLeadNudges } from '../src/jobs/lead-nudge';
import { runReplyMetrics } from '../src/jobs/reply-metrics';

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
    // Hand calculation: the middle of 1..15 hours is 8 hours.
    expect(await card()).toEqual({ median: 8 * 3600, sample: 15 });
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
