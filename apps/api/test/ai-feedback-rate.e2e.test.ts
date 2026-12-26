import { createHash, randomUUID } from 'node:crypto';
import { AdminAiFeedback, AiFeedback } from '@tatva/contracts';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AiMetricsService } from '../src/modules/ai/metrics.service';
import { createHarness, type Harness } from './harness';
import { bearer, memberFactory, statusWithBody } from './member';

/**
 * AI-11 (FR-7, `AI-Q11`): the staff 7-day thumbs-up rate reads the feedback members already give
 * per result (`ai_run_outputs.feedback`). Read as a difference, so other rows in the shared test
 * database do not matter. No provider is called.
 */
let h: Harness;
let metrics: AiMetricsService;
let userId: string;
let token: string;
let member: ReturnType<typeof memberFactory>;

async function runWith(feedback: (string | null)[], createdAt = new Date()): Promise<string> {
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
  return id;
}

beforeAll(async () => {
  h = await createHarness({ valkeyDb: 11 });
  metrics = h.app.get(AiMetricsService);
  member = memberFactory(h, '97820');
  ({ userId, token } = await member('Mira Sethi', 'homeowner'));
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

describe('AI-11 AC-9: what a member sends is kept', () => {
  it('ten of ten submissions are stored, one row each; sending again changes that row', async () => {
    const had = (
      await h.db.sql<
        { value: string }[]
      >`SELECT value::text FROM settings WHERE key = 'features.ai'`
    )[0]?.value;
    await h.db.sql`
      INSERT INTO settings (key, value, description) VALUES ('features.ai', '{"enabled":true}'::jsonb, 'test')
      ON CONFLICT (key) DO UPDATE SET value = excluded.value`;
    h.settings.invalidate();
    try {
      const send = (as: string, run: string, output: string, body: object) =>
        request(h.app.getHttpServer())
          .patch(`/api/v1/ai/runs/${run}/outputs/${output}`)
          .set(bearer(as))
          .send(body);
      const stored = (run: string) =>
        h.db.sql<{ id: string; feedback: string | null; feedback_text: string | null }[]>`
          SELECT id, feedback::text, feedback_text FROM ai_run_outputs WHERE run_id = ${run}`;
      const sent: { run: string; output: string; feedback: string; note: string | null }[] = [];
      for (let i = 0; i < 10; i++) {
        const run = await runWith([null]);
        const output = (await stored(run))[0]!.id;
        const feedback = AiFeedback.options[i % AiFeedback.options.length]!;
        const note = i % 2 ? `Note ${i}` : null;
        await send(token, run, output, { feedback, feedback_text: note }).expect(
          statusWithBody(200),
        );
        sent.push({ run, output, feedback, note });
      }
      for (const s of sent)
        expect(await stored(s.run)).toEqual([
          { id: s.output, feedback: s.feedback, feedback_text: s.note },
        ]);

      const first = sent[0]!;
      await send(token, first.run, first.output, { feedback: 'low_quality' }).expect(
        statusWithBody(200),
      );
      const stranger = await member('Kabir Rao', 'homeowner');
      await send(stranger.token, first.run, first.output, { feedback: 'liked' }).expect(
        statusWithBody(404),
      );
      expect(await stored(first.run)).toEqual([
        { id: first.output, feedback: 'low_quality', feedback_text: null },
      ]);
    } finally {
      if (had === undefined) await h.db.sql`DELETE FROM settings WHERE key = 'features.ai'`;
      else
        await h.db.sql`UPDATE settings SET value = ${had}::text::jsonb WHERE key = 'features.ai'`;
      h.settings.invalidate();
    }
  }, 60_000);
});
