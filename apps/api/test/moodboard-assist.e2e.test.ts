import { randomUUID } from 'node:crypto';
import {
  FakeAdapter,
  OUTPUT_COPIES,
  OUTPUT_HOOKS,
  validateOutput,
  type JsonSchema,
} from '@tatva/ai';
import {
  type AiCapability,
  DESIGN_BRIEF_JSON_SCHEMA,
  ErrorEnvelope,
  HomeProjectDetail,
  MOODBOARD_JSON_SCHEMA,
  MoodboardAssistState,
} from '@tatva/contracts';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createHarness, type Harness } from './harness';
import { bearer, memberFactory } from './member';

/**
 * MB-08 (`mvx_moodboard_assist`): Suggest with Tatva AI on a moodboard, on the fake adapter (J-30 is
 * stood in for by `finishAsJ30`). A run starts for the moodboard's owner with consent; the state shows
 * working, then one direction named by code with picks from the person's own saves; applying is one
 * change; a failed run says nothing was used; a stranger and the off switch answer 404.
 */
let h: Harness;
let ho: { token: string; userId: string };
let other: { token: string; userId: string };
let doc: string;
let saveId: string;

const server = () => h.app.getHttpServer();
const code = (body: unknown) => ErrorEnvelope.parse(body).error;
const setting = (key: string, value: unknown) =>
  h.db
    .sql`INSERT INTO settings (key, value, description) VALUES (${key}, ${JSON.stringify(value)}::jsonb, 'test')
    ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`;
const switches = async (ai: boolean, mood: boolean) => {
  await setting('features.ai', { enabled: ai });
  await setting('ai.capabilities', {
    room_analysis: true,
    design_brief: true,
    room_redesign: false,
    moodboard: mood,
  });
};
const SCHEMAS: Partial<Record<AiCapability, unknown>> = {
  design_brief: DESIGN_BRIEF_JSON_SCHEMA,
  moodboard: MOODBOARD_JSON_SCHEMA,
};

const postJson = (path: string, token: string, body: object, key = randomUUID()) =>
  request(server())
    .post(`/api/v1${path}`)
    .set(bearer(token))
    .set('Idempotency-Key', key)
    .send(body);
const getRun = (token: string, runId: string) =>
  request(server()).get(`/api/v1/ai/runs/${runId}`).set(bearer(token));

/** What J-30 does for a text capability on the fake. */
async function finishAsJ30(runId: string, modelOutput?: unknown): Promise<string> {
  const [run] = await h.db.sql<{ capability: AiCapability; params: Record<string, unknown> }[]>`
    SELECT capability::text AS capability, params FROM ai_runs WHERE id = ${runId}`;
  const { capability, params } = run!;
  const schema = SCHEMAS[capability] as JsonSchema;
  const res = await new FakeAdapter().generateText({
    capability,
    model_id: 'fake-text-1',
    prompt_version: '0.0.0-skeleton',
    system: 'sys',
    user_text:
      modelOutput === undefined
        ? typeof params.user_text === 'string'
          ? params.user_text
          : ''
        : `[[fake:output]]${JSON.stringify(modelOutput)}`,
    images: [],
    schema,
    max_output_tokens: 1200,
  });
  const copy = OUTPUT_COPIES[capability];
  const output = copy ? copy(res.output, params) : res.output;
  const verdict = validateOutput(output, schema);
  const hook = OUTPUT_HOOKS[capability];
  const blocked =
    (verdict.ok || verdict.error_code === 'VALIDATION_REMOVED_CONTENT') &&
    !!hook &&
    hook(output, params).length > 0;
  const status = blocked ? 'blocked_policy' : verdict.ok ? 'done' : 'failed';
  await h.db.sql`
    UPDATE ai_runs SET status = ${status}::ai_run_status,
           output = ${verdict.ok && !blocked ? JSON.stringify(verdict.output) : null}::jsonb,
           finished_at = now()
     WHERE id = ${runId}`;
  return status;
}

const BODY = () => ({
  brief: { room: 'living', style: 'Japandi', note: 'Warm and calm' },
  save_item_ids: [saveId],
});
const start = (token: string, body: object = BODY()) =>
  postJson(`/canvas/documents/${doc}/assist`, token, body);
const state = (token: string, id: string) =>
  request(server()).get(`/api/v1/canvas/documents/${doc}/assist/${id}`).set(bearer(token));
const flag = (enabled: boolean) => setting('features.mvx_moodboard_assist', { enabled });

beforeAll(async () => {
  h = await createHarness({ valkeyDb: 10 });
  const member = memberFactory(h, '9883');
  ho = await member('Priya Malhotra', 'homeowner');
  other = await member('Kabir Rao', 'homeowner');
  const [n] = await h.db.sql<
    { id: string }[]
  >`SELECT id FROM legal_notices WHERE kind = 'ai_processing'`;
  await switches(true, true);
  for (const f of ['plan_studio', 'project_spine', 'canvas_web', 'canvas_phone'])
    await setting(`features.${f}`, { enabled: true });
  await flag(true);
  for (const p of [ho, other]) {
    await request(server())
      .post('/api/v1/me/consents')
      .set(bearer(p.token))
      .set('Idempotency-Key', randomUUID())
      .send({ action: 'given', consents: [{ notice_id: n!.id, purposes: ['ai_processing'] }] })
      .expect(201);
  }
  const projectId = HomeProjectDetail.parse(
    (
      await request(server())
        .post('/api/v1/home-projects')
        .set(bearer(ho.token))
        .send({ name: 'Our flat' })
        .expect(201)
    ).body,
  ).id;
  doc = (
    await postJson('/canvas/documents', ho.token, {
      title: 'Living room',
      home_project_id: projectId,
    }).expect(201)
  ).body.id;
  const [b] = await h.db.sql<
    { id: string }[]
  >`INSERT INTO boards (owner_user_id, name) VALUES (${ho.userId}, 'Saves') RETURNING id`;
  const [i] = await h.db.sql<{ id: string }[]>`
    INSERT INTO board_items (board_id, kind, swatch, added_by_user_id)
    VALUES (${b!.id}, 'colour_swatch', ${JSON.stringify({ hex: '#c8b89a', name: 'Sand' })}::jsonb, ${ho.userId}) RETURNING id`;
  saveId = i!.id;
});
afterAll(async () => {
  await h?.close();
});
beforeEach(async () => {
  const rl = await h.valkey.keys('rl:*');
  if (rl.length) await h.valkey.del(...rl);
  await switches(true, true);
  await flag(true);
  await h.db
    .sql`UPDATE ai_runs SET status = 'cancelled' WHERE status IN ('queued', 'running', 'partial')`;
});

describe('Suggest with Tatva AI on a moodboard', () => {
  it('works, then one direction with picks from the saves, applied as one change', async () => {
    const started = await start(ho.token).expect(202);
    const id = started.body.run_id as string;
    const working = MoodboardAssistState.parse((await state(ho.token, id).expect(200)).body);
    expect(working.status).toBe('working');
    expect(working.directions).toEqual([]);
    const [row] = await h.db.sql<
      { ai_run_id: string }[]
    >`SELECT ai_run_id FROM canvas_assist_runs WHERE id = ${id}`;
    expect(await finishAsJ30(row!.ai_run_id)).toBe('done');
    const done = MoodboardAssistState.parse((await state(ho.token, id).expect(200)).body);
    expect(done.status).toBe('done');
    const dir = done.directions[0]!;
    expect(dir.name.split(' ').length).toBeLessThanOrEqual(4);
    expect(dir.why).toContain('japandi');
    expect(dir.picks.saves).toEqual([saveId]);
    expect(JSON.stringify(done)).not.toMatch(/price|₹/);
    const [{ v }] = await h.db.sql<
      { v: number }[]
    >`SELECT version AS v FROM canvas_documents WHERE id = ${doc}`;
    const res = await postJson(`/canvas/documents/${doc}/assist/${id}/apply`, ho.token, {
      direction: 0,
      base_version: v,
    }).expect(200);
    expect(res.body.elements.length).toBeGreaterThanOrEqual(dir.palette.length);
    expect(res.body.version).toBe(v + 1);
    expect(
      MoodboardAssistState.parse((await state(ho.token, id).expect(200)).body).applied_direction,
    ).toBe(0);
    await postJson(`/canvas/documents/${doc}/assist/${id}/apply`, ho.token, {
      direction: 2,
      base_version: v + 1,
    }).expect(400);
  });

  it('a failed run says nothing was used', async () => {
    const id = (await start(ho.token).expect(202)).body.run_id as string;
    const [row] = await h.db.sql<
      { ai_run_id: string }[]
    >`SELECT ai_run_id FROM canvas_assist_runs WHERE id = ${id}`;
    await h.db.sql`UPDATE ai_runs SET status = 'failed' WHERE id = ${row!.ai_run_id}`;
    const s = MoodboardAssistState.parse((await state(ho.token, id).expect(200)).body);
    expect(s.status).toBe('failed');
    expect(s.message).toBe(
      'Tatva AI could not finish this. Your saves were not changed and nothing was used.',
    );
  });

  it("a stranger, someone else's save and the off switch are refused", async () => {
    await start(other.token).expect(404);
    const id = (await start(ho.token).expect(202)).body.run_id as string;
    await state(other.token, id).expect(404);
    const [b] = await h.db.sql<
      { id: string }[]
    >`INSERT INTO boards (owner_user_id, name) VALUES (${other.userId}, 'Theirs') RETURNING id`;
    const [i] = await h.db.sql<{ id: string }[]>`
      INSERT INTO board_items (board_id, kind, swatch, added_by_user_id)
      VALUES (${b!.id}, 'colour_swatch', ${JSON.stringify({ hex: '#111111', name: 'Ink' })}::jsonb, ${other.userId}) RETURNING id`;
    await start(ho.token, { brief: { room: 'living' }, save_item_ids: [i!.id] }).expect(404);
    await flag(false);
    expect(code((await start(ho.token).expect(404)).body).code).toBe('FEATURE_OFF');
  });
});
