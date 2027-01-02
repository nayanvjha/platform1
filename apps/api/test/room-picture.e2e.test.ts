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
let aiLimits: Record<string, object>;
const LIMITS = { open_to: 'testers', each: 2, days: 30, a_day: 10, a_month: 150 };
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
  const [l] = await h.db.sql<{ value: Record<string, object> }[]>`
    SELECT value FROM settings WHERE key = 'ai.limits'`;
  aiLimits = l!.value;
  await set('ai.limits', { ...aiLimits, plan_render: { count: 50, period_days: 7, warn_at: 40 } });
  await set('features.ai', { enabled: true });
  await agree(meera.token);
});
afterAll(async () => {
  await set('features.lab_room_picture', { enabled: false });
  await set('features.lab_room_page', { enabled: false });
  await set('features.lab_room_designs', { enabled: false });
  await set('features.ai', { enabled: false });
  await set('ai.capabilities', caps);
  await set('ai.credits', { testers: [], accounts: {} });
  await set('ai.room_pictures', LIMITS);
  await set('ai.limits', aiLimits);
  await h?.close();
});
beforeEach(async () => {
  await set('ai.room_pictures', { ...LIMITS, each: 20 });
  for (const f of ['ai', 'lab_room_page', 'lab_room_picture', 'lab_room_designs'])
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
      'room',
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

  describe('of a design, within the limits', () => {
    const design = (title: string, pick = 0) => ({
      design: { words: 'green', budget_paise: null, price_paise: null, round: 0, pick, title },
    });
    const end = (status: string, cost = 0) =>
      h.db
        .sql`UPDATE ai_runs SET status = ${status}::ai_run_status, cost_paise = ${cost}, finished_at = now()
                WHERE params->>'kind' = 'home_room_picture' AND status = 'queued'`;
    const refused = async (title: string, token = meera.token) => {
      const res = await post({ ...room, make: true, ...design(title) }, token);
      expect(res.status, JSON.stringify(res.body)).toBe(429);
      return ErrorEnvelope.parse(res.body).error.details;
    };

    it('needs the designs to be on, and lists each design of this room with its state', async () => {
      await set('features.lab_room_designs', { enabled: false });
      expect((await post({ ...room, make: true, ...design('Moss') })).status).toBe(404);
      await set('features.lab_room_designs', { enabled: true });
      const first = await ask(true, meera.token, design('Moss'));
      expect(first).toMatchObject({
        state: 'making',
        designs: [{ title: 'Moss', state: 'making' }],
      });
      await end('failed');
      await ask(true, meera.token, design('Clay', 1));
      const seen = await ask(false);
      expect(seen.state).toBe('none');
      expect(seen.designs.map((d) => [d.title, d.state])).toEqual([
        ['Clay', 'making'],
        ['Moss', 'failed'],
      ]);
      // Another room does not show them.
      expect((await ask(false, meera.token, { finish: 'another' })).designs).toEqual([]);
    });

    it('stops at what one person may have; one that failed is not counted', async () => {
      await set('ai.room_pictures', { ...LIMITS, each: 1 });
      await ask(true, meera.token, design('Moss'));
      await end('failed', 700);
      expect((await ask(false)).left).toBe(1);
      expect((await ask(true, meera.token, design('Clay'))).left).toBe(0);
      await end('done', 700);
      expect(await refused('Sand')).toMatchObject({ reason: 'person' });
      // A deleted picture was made all the same.
      await h.db
        .sql`UPDATE ai_runs SET deleted_at = now() WHERE params->>'kind' = 'home_room_picture'`;
      expect(await refused('Sand')).toMatchObject({ reason: 'person' });
    });

    it('stops everybody at the day’s number, counting a paid one that failed', async () => {
      await agree(kabir.token);
      await set('ai.room_pictures', { ...LIMITS, a_day: 1 });
      await ask(true, meera.token, design('Moss'));
      await end('failed', 700);
      expect(await ask(false, kabir.token)).toMatchObject({ left: 2, full: true });
      expect(await refused('Clay', kabir.token)).toMatchObject({ reason: 'everyone' });
      await set('ai.room_pictures', { ...LIMITS, a_month: 1 });
      expect(await refused('Clay', kabir.token)).toMatchObject({ reason: 'everyone' });
      expect(await runs()).toHaveLength(1);
    });

    it('keeps two places for the picture of an idea, which may be made twice', async () => {
      const of = design('After rain');
      const idea = { design: { ...of.design, ideas: randomUUID() } };
      await set('features.lab_room_ideas', { enabled: false });
      expect((await post({ ...room, make: true, ...idea })).status).toBe(404);
      await set('features.lab_room_ideas', { enabled: true });
      await set('ai.room_pictures', { ...LIMITS, a_day: 1 });
      expect((await post({ ...room, make: true, ...idea })).status).toBe(429);
      await set('ai.room_pictures', { ...LIMITS, a_day: 2 });
      expect((await ask(true, meera.token, idea)).full).toBe(true);
      await end('done', 700);
      expect((await ask(false)).full).toBe(false);
      await h.db.sql`UPDATE ai_runs SET images_out = 2 WHERE params->>'kind' = 'home_room_picture'`;
      expect((await ask(false)).full).toBe(true);
      await set('features.lab_room_ideas', { enabled: false });
    });

    it('lets two people who press at once take only the last place', async () => {
      await agree(kabir.token);
      await set('ai.room_pictures', { ...LIMITS, a_day: 1 });
      const both = await Promise.all(
        [meera, kabir].map((m) => post({ ...room, make: true, ...design('Moss') }, m.token)),
      );
      expect(both.map((r) => r.status).sort()).toEqual([200, 429]);
      expect(await runs()).toHaveLength(1);
    });

    it('is open to everyone only when the setting says so, and to nobody without one', async () => {
      await set('ai.credits', { testers: [], accounts: {} });
      expect((await ask(false)).state).toBe('closed');
      await set('ai.room_pictures', { ...LIMITS, open_to: 'everyone' });
      expect((await ask(false)).state).toBe('none');
      await h.db.sql`DELETE FROM settings WHERE key = 'ai.room_pictures'`;
      expect((await ask(true, meera.token, design('Moss'))).state).toBe('closed');
      expect(await runs()).toEqual([]);
    });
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
