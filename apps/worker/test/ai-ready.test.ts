import { AI_READY_CHECK_MS, memberSeenKey } from '@tatva/core';
import { connectAs, createTempDatabase } from '@tatva/db/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { AI_READY_JOB, enqueueAiReady, runAiReady } from '../src/jobs/ai-ready';
import { newRun, newUser } from './ard-helpers';

/**
 * INT-08 FR-5: a finished Tatva AI run is announced only to a member who had left the app. The runs
 * here are rows; no Tatva AI call is made.
 */
let temp: Awaited<ReturnType<typeof createTempDatabase>>;
let worker: ReturnType<typeof connectAs>;
let owner: string;
const seen = new Map<string, string>();
const valkey = { get: (key: string) => Promise.resolve(seen.get(key) ?? null) } as never;

const flag = (enabled: boolean) => temp.sql`
  UPDATE settings SET value = ${JSON.stringify({ enabled })}::jsonb WHERE key = 'features.mvx_journey_notices'`;
const told = (runId: string) => temp.sql<{ title: string; body: string; deep_link: string }[]>`
  SELECT title, body, deep_link FROM notifications
   WHERE event_code = 'NTF-67' AND entity_id = ${runId}`;

/** A run that finished at `at`, with nobody told yet. */
const at = new Date('2026-12-27T06:30:00Z');
const later = new Date(at.getTime() + AI_READY_CHECK_MS);
async function finished(
  capability = 'room_redesign',
  opts: { params?: Record<string, unknown>; status?: string; output?: object } = {},
): Promise<string> {
  const id = await newRun(temp.sql, owner, capability, { params: opts.params, status: 'running' });
  await temp.sql`
    UPDATE ai_runs SET status = ${opts.status ?? 'done'}::ai_run_status, finished_at = ${at.toISOString()},
           output = ${JSON.stringify(opts.output ?? {})}::jsonb WHERE id = ${id}`;
  return id;
}

beforeAll(async () => {
  temp = await createTempDatabase();
  worker = connectAs(temp.url, 'tatva_worker');
  owner = await newUser(temp.sql, '+919800006700');
  await flag(true);
});
afterAll(async () => {
  await worker?.end();
  await temp?.drop();
});
beforeEach(() => seen.clear());

describe('a Tatva AI result is ready (INT-08 FR-5)', () => {
  it('tells a member who left 15 seconds ago or more, once, without a word of the run', async () => {
    const id = await finished('room_redesign', { params: { note: 'my living room' } });
    seen.set(memberSeenKey(owner), String(at.getTime() - 1_000));
    expect(await runAiReady(worker, valkey, { runId: id }, later)).toEqual({ outcome: 'sent' });
    expect(await runAiReady(worker, valkey, { runId: id }, later)).toEqual({ outcome: 'told' });
    expect((await told(id)).map((n) => ({ ...n }))).toEqual([
      { title: 'Your redesign is ready', body: 'Open Tatva to see it.', deep_link: '/ai/history' },
    ]);
  });

  it('says nothing to a member who is still here, or saw it finish', async () => {
    const id = await finished();
    for (const last of [at.getTime() + 500, later.getTime() - 100]) {
      seen.set(memberSeenKey(owner), String(last));
      expect(await runAiReady(worker, valkey, { runId: id }, later)).toEqual({ outcome: 'here' });
    }
    // Looked at early: not away for 15 seconds yet.
    seen.set(memberSeenKey(owner), String(at.getTime() - 1_000));
    expect(
      await runAiReady(worker, valkey, { runId: id }, new Date(at.getTime() + 10_000)),
    ).toEqual({ outcome: 'here' });
    expect(await told(id)).toEqual([]);
  });

  it('never announces a run with nothing to see', async () => {
    const runs = [
      await finished('room_redesign', { status: 'failed' }),
      await finished('room_redesign', { output: { usage_returned: true } }),
      await finished('room_analysis', { params: { stage: 'intake' } }),
      await finished('design_brief', { params: { kind: 'board_brief' } }),
      await finished('search_parse'),
    ];
    for (const runId of runs) {
      expect(await runAiReady(worker, valkey, { runId }, later)).toEqual({ outcome: 'not_ready' });
      expect(await told(runId)).toEqual([]);
    }
    const gone = await finished();
    await temp.sql`UPDATE ai_runs SET deleted_at = now() WHERE id = ${gone}`;
    expect(await runAiReady(worker, valkey, { runId: gone }, later)).toEqual({
      outcome: 'not_ready',
    });
  });

  it('queues one check 20 seconds after the run, and nothing while the switch is off', async () => {
    const id = await finished();
    const add = vi.fn().mockResolvedValue(undefined);
    expect(await enqueueAiReady(worker, { add }, id)).toBe(true);
    expect(add).toHaveBeenCalledWith(
      AI_READY_JOB,
      { runId: id },
      expect.objectContaining({ jobId: `ntf67-${id}`, delay: 20_000 }),
    );
    await flag(false);
    try {
      add.mockClear();
      expect(await enqueueAiReady(worker, { add }, id)).toBe(false);
      expect(add).not.toHaveBeenCalled();
      // Queued before it was turned off.
      expect(await runAiReady(worker, valkey, { runId: id }, later)).toEqual({ outcome: 'off' });
    } finally {
      await flag(true);
    }
  });

  it('the phone hears a fixed line, nothing of the room', async () => {
    const id = await finished('room_edit');
    await temp.sql`
      INSERT INTO devices (user_id, installation_id, platform, app_version, push_token, os_permission)
      VALUES (${owner}, gen_random_uuid(), 'android', '1.0.0', 'ExponentPushToken[ready]', 'granted')`;
    await temp.sql`
      INSERT INTO consents (user_id, notice_id, purposes, action)
      SELECT ${owner}, id, '{notifications}', 'given' FROM legal_notices LIMIT 1`;
    expect(await runAiReady(worker, valkey, { runId: id }, later)).toEqual({ outcome: 'sent' });
    const rows = await temp.sql<{ push_title: string }[]>`
      SELECT d.push_title FROM notification_deliveries d JOIN notifications n ON n.id = d.notification_id
       WHERE n.entity_id = ${id} AND d.channel = 'push'`;
    expect(rows.map((r) => r.push_title)).toEqual(['Your Tatva AI design is ready']);
  });
});
