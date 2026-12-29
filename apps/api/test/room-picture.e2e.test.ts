import { randomUUID } from 'node:crypto';
import { ErrorEnvelope, RoomPictureState } from '@tatva/contracts';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createHarness, type Harness } from './harness';
import { bearer, memberFactory } from './member';
import { firstRoom } from './stand-in-rooms';

/**
 * Asking for a picture of a planned bedroom against the real database, seeds and gateway (database
 * suite, runs in CI): the switch, testers only, their yes, and one run however often it is asked.
 * The worker's part has its own test; here a finished run is written by hand.
 */
let h: Harness;
let meera: { token: string; userId: string };
let kabir: { token: string; userId: string };
let caps: Record<string, boolean>;
const v = firstRoom().versions[0]!;
const room = { scene: v.scene, finish: v.options.finish };
const note = 'For the look only. Not in your plan and not in the price:';

const set = (key: string, value: unknown) =>
  h.db
    .sql`INSERT INTO settings (key, value, description) VALUES (${key}, ${JSON.stringify(value)}::text::jsonb, 'test')
    ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`;
const post = (body: object, token: string | null = meera.token) => {
  const r = request(h.app.getHttpServer()).post('/api/v1/room/picture');
  if (token) void r.set(bearer(token));
  return r.send(body);
};
const ask = async (make: boolean, token = meera.token, over: object = {}) => {
  const res = await post({ ...room, make, ...over }, token);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return RoomPictureState.parse(res.body);
};
const code = (body: unknown) => ErrorEnvelope.parse(body).error.code;
const runs = () =>
  h.db.sql<{ id: string; params: Record<string, unknown> }[]>`
    SELECT id, params FROM ai_runs WHERE params->>'kind' = 'home_room_picture' ORDER BY created_at`;
const agree = async (token: string) => {
  const [n] = await h.db.sql<{ id: string }[]>`
    SELECT id FROM legal_notices WHERE kind = 'ai_processing' AND language = 'en' AND effective_at <= now()
     ORDER BY effective_at DESC LIMIT 1`;
  await request(h.app.getHttpServer())
    .post('/api/v1/me/consents')
    .set(bearer(token))
    .set('Idempotency-Key', randomUUID())
    .send({ action: 'given', consents: [{ notice_id: n!.id, purposes: ['ai_processing'] }] })
    .expect(201);
};

beforeAll(async () => {
  h = await createHarness({ valkeyDb: 12 });
  const member = memberFactory(h, '9876');
  meera = await member('Meera Nair', 'homeowner');
  kabir = await member('Kabir Shah', 'homeowner');
  const [c] = await h.db.sql<{ value: Record<string, boolean> }[]>`
    SELECT value FROM settings WHERE key = 'ai.capabilities'`;
  caps = c!.value;
  await set('features.ai', { enabled: true });
  await agree(meera.token);
});
afterAll(async () => {
  await set('features.lab_room_picture', { enabled: false });
  await set('features.lab_room_page', { enabled: false });
  await set('features.ai', { enabled: false });
  await set('ai.capabilities', caps);
  await set('ai.credits', { testers: [], accounts: {} });
  await h?.close();
});
beforeEach(async () => {
  for (const f of ['ai', 'lab_room_page', 'lab_room_picture'])
    await set(`features.${f}`, { enabled: true });
  await set('ai.capabilities', { ...caps, plan_render: true });
  await set('ai.credits', { testers: [meera.userId, kabir.userId], accounts: {} });
  await h.db.sql`DELETE FROM ai_runs WHERE params->>'kind' = 'home_room_picture'`;
});

describe('a picture of a planned bedroom', () => {
  it('is not there while its switch is off, and never for a guest', async () => {
    expect((await post({ ...room, make: true }, null)).status).toBe(401);
    await set('features.lab_room_picture', { enabled: false });
    expect((await post({ ...room, make: true })).status).toBe(404);
    expect(await runs()).toEqual([]);
  });

  it('is closed to a person who is not named as a tester', async () => {
    await set('ai.credits', { testers: [kabir.userId], accounts: {} });
    expect((await ask(true)).state).toBe('closed');
    expect(await runs()).toEqual([]);
  });

  it('asks for a yes to Tatva AI first', async () => {
    expect((await ask(false, kabir.token)).state).toBe('none');
    const res = await post({ ...room, make: true }, kabir.token);
    expect(code(res.body)).toBe('AI_CONSENT_REQUIRED');
    expect(await runs()).toEqual([]);
  });

  it('starts one only when asked to, and one for the same room however often it is asked', async () => {
    expect((await ask(false)).state).toBe('none');
    expect(await runs()).toEqual([]);
    const twice = await Promise.all([ask(true), ask(true)]);
    expect(twice.map((s) => s.state)).toEqual(['making', 'making']);
    expect((await ask(true)).state).toBe('making');
    const [run, ...more] = await runs();
    expect(more).toEqual([]);
    // The room as it was sent, and none of the words for the model.
    expect(run!.params).toMatchObject({ kind: 'home_room_picture', source: room });
    expect(Object.keys(run!.params).sort()).toEqual([
      'aspect',
      'concepts',
      'key',
      'kind',
      'source',
    ]);
    // Another room, or the same with another finish, has none.
    expect((await ask(false, meera.token, { finish: 'another' })).state).toBe('none');
    expect((await ask(false, kabir.token)).state).toBe('none');
  });

  it('gives the picture with what is only for the look, and makes no second one', async () => {
    await ask(true);
    const [run] = await runs();
    const file = randomUUID();
    await h.db.sql`
      INSERT INTO files (id, owner_user_id, purpose, visibility, storage_key, mime, size_bytes, scan_status, moderation_status, source_kind)
      VALUES (${file}, ${meera.userId}, 'ai_output', 'private', ${`files/${file}/original.png`}, 'image/png', 1, 'clean', 'approved', 'ai_output')`;
    const finish = async (checks: object) => {
      await h.db.sql`DELETE FROM ai_run_outputs WHERE run_id = ${run!.id}`;
      await h.db.sql`
        INSERT INTO ai_run_outputs (run_id, variant_index, file_id, checks)
        VALUES (${run!.id}, 0, ${file}, ${JSON.stringify(checks)}::text::jsonb)`;
      await h.db.sql`UPDATE ai_runs SET status = 'done', finished_at = now() WHERE id = ${run!.id}`;
    };
    // Without the names of what was added it is not shown.
    await finish({});
    expect(await ask(false)).toMatchObject({ state: 'failed', file_id: null });
    await finish({ room_picture: { note, added: ['curtains'] } });
    expect(await ask(true)).toMatchObject({
      state: 'ready',
      file_id: file,
      note,
      added: ['curtains'],
    });
    expect(await runs()).toHaveLength(1);
  });

  it('can be asked for again after it failed', async () => {
    await ask(true);
    await h.db.sql`UPDATE ai_runs SET status = 'failed', finished_at = now()
                    WHERE params->>'kind' = 'home_room_picture'`;
    expect((await ask(false)).state).toBe('failed');
    expect((await ask(true)).state).toBe('making');
    expect(await runs()).toHaveLength(2);
  });
});
