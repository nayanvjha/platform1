import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { AiRegistry } from '@tatva/ai';
import {
  DesignProjectV2,
  DesignSceneV2,
  ErrorEnvelope,
  ROOM_VISUAL_MAX_PAID_CALLS,
  RoomChangeResult,
  RoomVisualList,
  RoomVisualResult,
  RoomVisualSource,
} from '@tatva/contracts';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { AI_REGISTRY } from '../src/modules/ai/registry.token';
import { createHarness, type Harness } from './harness';
import { bearer, memberFactory } from './member';

/**
 * Room to real routes against the real database, seeds and gateway, with the fake adapter (database
 * suite, runs in CI): the switch, owner only, the frozen room in the run, a repeat answering the
 * earlier picture, another room refused, and changes in words saved as a new version by code.
 */
let h: Harness;
let owner: { token: string; userId: string };
let stranger: { token: string; userId: string };
let seededCaps: Record<string, boolean>;

const scene = DesignSceneV2.parse(
  JSON.parse(
    readFileSync(
      join(__dirname, '../../../packages/design/src/render/__fixtures__/living-room.json'),
      'utf8',
    ),
  ),
);
const V2 = { 'x-tatva-scene-versions': '1,2' };
const server = () => h.app.getHttpServer();
const code = (body: unknown) => ErrorEnvelope.parse(body).error.code;
const setting = (key: string, value: unknown) =>
  h.db
    .sql`INSERT INTO settings (key, value, description) VALUES (${key}, ${JSON.stringify(value)}::jsonb, 'test')
    ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`;
const post = (id: string, path: string, body: object, token = owner.token) =>
  request(server())
    .post(`/api/v1/design/projects/${id}/${path}`)
    .set(bearer(token))
    .set(V2)
    .send(body);
const list = async (id: string) =>
  RoomVisualList.parse(
    (
      await request(server())
        .get(`/api/v1/design/projects/${id}/visuals`)
        .set(bearer(owner.token))
        .expect(200)
    ).body,
  );
const endRuns = () =>
  h.db.sql`UPDATE ai_runs SET status = 'failed', finished_at = now() WHERE status = 'queued'`;

async function project(): Promise<string> {
  const res = await request(server())
    .post('/api/v1/design/projects')
    .set(bearer(owner.token))
    .set('Idempotency-Key', randomUUID())
    .send({ title: 'Room', room_type: scene.room.room_type })
    .expect(201);
  const id = res.body.id as string;
  await request(server())
    .put(`/api/v1/design/projects/${id}/scene`)
    .set(bearer(owner.token))
    .set(V2)
    .send({ base_version: 0, scene })
    .expect(200);
  return id;
}

beforeAll(async () => {
  h = await createHarness({ valkeyDb: 12 });
  const member = memberFactory(h, '9874');
  owner = await member('Asha Rao', 'homeowner');
  stranger = await member('Ravi Kumar', 'homeowner');
  const [caps] = await h.db.sql<{ value: Record<string, boolean> }[]>`
    SELECT value FROM settings WHERE key = 'ai.capabilities'`;
  seededCaps = caps!.value;
  await setting('features.ai', { enabled: true });
  const [n] = await h.db.sql<{ id: string }[]>`
    SELECT id FROM legal_notices WHERE kind = 'ai_processing' AND language = 'en' AND effective_at <= now()
     ORDER BY effective_at DESC LIMIT 1`;
  await request(server())
    .post('/api/v1/me/consents')
    .set(bearer(owner.token))
    .set('Idempotency-Key', randomUUID())
    .send({ action: 'given', consents: [{ notice_id: n!.id, purposes: ['ai_processing'] }] })
    .expect(201);
});

afterAll(async () => {
  await setting('features.room_visualise', { enabled: false });
  await setting('features.ai', { enabled: false });
  await setting('ai.capabilities', seededCaps);
  await h?.close();
});

beforeEach(async () => {
  await setting('features.design_studio', { enabled: true });
  await setting('features.room_visualise', { enabled: true });
  await setting('ai.capabilities', { ...seededCaps, plan_render: true, design_assistant: true });
  await endRuns();
});

describe('room to real: pictures of a room', () => {
  it('holds the cost of every picture call one request can make before the run starts', async () => {
    const id = await project();
    const stored = async (key: string) =>
      (await h.db.sql<{ value: unknown }[]>`SELECT value FROM settings WHERE key = ${key}`)[0]!
        .value;
    const adapter = h.app
      .get<AiRegistry>(AI_REGISTRY)
      .resolve(
        'plan_render',
        (await stored('ai.routes')) as never,
        (await stored('ai.providers')) as never,
      ).primary;
    const spy = vi.spyOn(adapter, 'estimate').mockImplementation((_op, req) => ({
      paise: 100 * Number((req as { concepts?: number }).concepts ?? 1),
      basis: 'test estimate',
    }));
    try {
      const run = RoomVisualResult.parse((await post(id, 'visuals', { version: 1 })).body);
      const [row] = await h.db.sql<{ reserved_paise: number }[]>`
        SELECT reserved_paise FROM ai_runs WHERE id = ${run.run_id}`;
      expect(Number(row!.reserved_paise)).toBe(100 * ROOM_VISUAL_MAX_PAID_CALLS);
    } finally {
      spy.mockRestore();
    }
  });

  it('answers 404 while off and to anyone but the owner', async () => {
    const id = await project();
    expect((await post(id, 'visuals', { version: 1 }, stranger.token)).status).toBe(404);
    await setting('features.room_visualise', { enabled: false });
    expect((await post(id, 'visuals', { version: 1 })).status).toBe(404);
    expect((await post(id, 'visual-changes', { base_version: 1, text: 'beige' })).status).toBe(404);
  });

  it('freezes the stored room into one run and answers a repeat with the same run', async () => {
    const id = await project();
    const res = await post(id, 'visuals', { version: 1 });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const first = RoomVisualResult.parse(res.body);
    expect(first.replayed).toBe(false);
    const [run] = await h.db.sql<{ prompt_version: string; params: { source: unknown } }[]>`
      SELECT prompt_version, params FROM ai_runs WHERE id = ${first.run_id}`;
    expect(run!.prompt_version).toBe('room.v1');
    const source = RoomVisualSource.parse(run!.params.source);
    expect(source.scene.objects.map((o) => [o.id, o.x_mm, o.y_mm, o.rotation_deg])).toEqual(
      scene.objects.map((o) => [o.id, o.x_mm, o.y_mm, o.rotation_deg]),
    );
    expect(source.unsaved).toBe(false);
    const again = RoomVisualResult.parse((await post(id, 'visuals', { version: 1 })).body);
    expect(again).toMatchObject({ run_id: first.run_id, replayed: true });
    const got = await list(id);
    expect(got.items[0]).toMatchObject({ run_id: first.run_id, version: 1, current: true });
    expect(got.items[0]!.assumptions.join(' ')).toContain('is an estimate');
  });

  it('refuses an old version, a layout of another room and a view outside the room', async () => {
    const id = await project();
    const old = await post(id, 'visuals', { version: 7 });
    expect(old.status).toBe(409);
    expect(code(old.body)).toBe('DESIGN_VERSION_CONFLICT');
    const other = {
      ...scene,
      room: { ...scene.room, width: { ...scene.room.width, value_mm: 4_000 } },
    };
    expect((await post(id, 'visuals', { version: 1, layout: other })).status).toBe(400);
    const camera = {
      id: 'free',
      label: 'x',
      eye: [-900, 0, 1500],
      target: [0, 0, 900],
      fov_deg: 60,
    };
    expect((await post(id, 'visuals', { version: 1, camera })).status).toBe(400);
  });

  it('takes a layout card of the same room and marks it not saved', async () => {
    const id = await project();
    const layout = {
      ...scene,
      objects: scene.objects.map((o) => (o.id === 'table-1' ? { ...o, y_mm: o.y_mm + 100 } : o)),
    };
    const res = await post(id, 'visuals', { version: 1, layout, light: 'evening' });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const item = (await list(id)).items[0]!;
    expect(item).toMatchObject({ unsaved: true, light: 'evening', current: false });
  });
});

describe('room to real: changes in words', () => {
  it('saves a finish as a new version and moves nothing', async () => {
    const id = await project();
    const res = await post(id, 'visual-changes', { base_version: 1, text: 'Make the sofa beige' });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const r = RoomChangeResult.parse(res.body);
    expect(r).toMatchObject({ outcome: 'changed', version: 2 });
    const now = DesignProjectV2.parse(
      (
        await request(server())
          .get(`/api/v1/design/projects/${id}`)
          .set(bearer(owner.token))
          .set(V2)
          .expect(200)
      ).body,
    );
    expect(now.version).toBe(2);
    expect(now.scene!.objects.find((o) => o.id === 'sofa-1')!.material_id).toBe('linen-beige');
    expect(now.scene!.objects.map((o) => [o.x_mm, o.y_mm])).toEqual(
      scene.objects.map((o) => [o.x_mm, o.y_mm]),
    );
  });

  it('a light changes no room, and unclear words change nothing', async () => {
    const id = await project();
    const light = RoomChangeResult.parse(
      (await post(id, 'visual-changes', { base_version: 1, text: 'Show it in the evening' })).body,
    );
    expect(light).toMatchObject({ outcome: 'view', light: 'evening', version: 1 });
    const unclear = RoomChangeResult.parse(
      (await post(id, 'visual-changes', { base_version: 1, text: 'Make it nicer somehow' })).body,
    );
    expect(unclear).toMatchObject({ outcome: 'unclear', version: 1 });
    // An answer to a question asked back is read with the request it answers.
    const answered = RoomChangeResult.parse(
      (
        await post(id, 'visual-changes', {
          base_version: 1,
          text: 'The first one',
          earlier: { text: 'Show it in the evening', reply: 'In the evening, or late at night?' },
        })
      ).body,
    );
    expect(answered).toMatchObject({ outcome: 'view', light: 'evening', version: 1 });
  });
});
