import { createHash, randomUUID } from 'node:crypto';
import { AdminAiFeedback } from '@tatva/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AiMetricsService } from '../src/modules/ai/metrics.service';
import { createHarness, type Harness } from './harness';
import { memberFactory } from './member';

/**
 * AI-11 (FR-7, `AI-Q11`): the staff 7-day thumbs-up rate reads the feedback members already give
 * per result (`ai_run_outputs.feedback`). Read as a difference, so other rows in the shared test
 * database do not matter. No provider is called.
 */
let h: Harness;
let metrics: AiMetricsService;
let userId: string;

async function runWith(feedback: (string | null)[], createdAt = new Date()) {
  const id = randomUUID();
  await h.db.sql`
    INSERT INTO ai_runs (id, user_id, capability, status, provider, model_id, region, prompt_version, input_hash,
                         params, consent_version, data_left_india, created_at, started_at, finished_at)
    VALUES (${id}, ${userId}, 'room_redesign'::ai_capability, 'done'::ai_run_status, 'fake', 'fake-1', 'local',
            'c4', ${createHash('sha256').update(id).digest('hex')}, '{}'::jsonb, 'v1', false,
            ${createdAt.toISOString()}, ${createdAt.toISOString()}, ${createdAt.toISOString()})`;
  for (const [i, f] of feedback.entries())
    await h.db.sql`
      INSERT INTO ai_run_outputs (run_id, variant_index, feedback, created_at)
      VALUES (${id}, ${i}, ${f}::ai_feedback, ${createdAt.toISOString()})`;
}

beforeAll(async () => {
  h = await createHarness({ valkeyDb: 11 });
  metrics = h.app.get(AiMetricsService);
  userId = (await memberFactory(h, '97820')('Mira Sethi', 'homeowner')).userId;
});

afterAll(async () => {
  await h?.close();
});

describe('AI-11 GET /admin/ai/feedback figures', () => {
  it('counts liked as up and every problem as down with its reason, over 7 days only', async () => {
    const before = AdminAiFeedback.parse(await metrics.feedback());
    await runWith(['liked', 'liked', 'changed_structure', null]);
    await runWith(['wrong_style']);
    // Older than 7 days: not counted.
    await runWith(['liked', 'low_quality'], new Date(Date.now() - 8 * 86_400_000));
    const after = AdminAiFeedback.parse(await metrics.feedback());
    expect(after.up - before.up).toBe(2);
    expect(after.down - before.down).toBe(2);
    const count = (f: AdminAiFeedback, r: string) =>
      f.reasons.find((x) => x.reason === r)?.count ?? 0;
    expect(count(after, 'changed_structure') - count(before, 'changed_structure')).toBe(1);
    expect(count(after, 'wrong_style') - count(before, 'wrong_style')).toBe(1);
    expect(count(after, 'low_quality') - count(before, 'low_quality')).toBe(0);
    expect(after.up_rate).toBeCloseTo(after.up / (after.up + after.down));
    expect(after.target_rate).toBe(0.6);
    expect(after.days).toBe(7);
  });
});
