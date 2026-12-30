import { createHash, randomUUID } from 'node:crypto';
import { AiRegistry, FakeAdapter } from '@tatva/ai';
import {
  AiMemberUsage,
  AiRun,
  CLIENT_FEATURE,
  HEADER,
  PRESERVATION_PLACEHOLDER,
  RoomPhotoSet,
  WorkspaceProject,
  WorkspaceRun,
} from '@tatva/contracts';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createHarness, type Harness } from '../harness';
import { bearer, memberFactory } from '../member';

/**
 * AI-02: a run whose designs all changed the room, from the request to what each client reads. The
 * real worker makes it in this process on the test adapter, with an in-memory object store.
 */
let h: Harness;
let ho: { token: string; userId: string };

const api = (method: 'get' | 'post', path: string, gate = false) => {
  const server = request(h.app.getHttpServer());
  const r = server[method](`/api/v1${path}`)
    .set(bearer(ho.token))
    .set('Idempotency-Key', randomUUID());
  return gate ? r.set(HEADER.clientFeatures, CLIENT_FEATURE.aiGate) : r;
};
const setting = (key: string, value: unknown) =>
  h.db
    .sql`INSERT INTO settings (key, value, description) VALUES (${key}, ${JSON.stringify(value)}::jsonb, 'test')
           ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`;

async function photo(): Promise<string> {
  const id = randomUUID();
  const key = `files/${id}/display.jpg`;
  await h.db.sql`
    INSERT INTO files (id, owner_user_id, purpose, visibility, storage_key, mime, size_bytes, width, height, sha256,
                       variants, scan_status, moderation_status, exif_stripped, upload_completed_at, source_kind)
    VALUES (${id}, ${ho.userId}, 'ai_input', 'private', ${key}, 'image/jpeg', 2048, 1200, 900,
            ${createHash('sha256').update(id).digest('hex')},
            ${JSON.stringify({ original: key, display: key, thumb: key })}::jsonb, 'clean', 'pending', true, now(),
            'user_upload')`;
  return id;
}

/** J-30 in this process (its paths stay out of the API's own types). */
async function work(runId: string, file: string) {
  const runPath = '../../../worker/src/ai/run';
  const helpersPath = '../../../worker/test/ard-helpers';
  const { runAiJob } = (await import(/* @vite-ignore */ runPath)) as {
    runAiJob: (deps: unknown, runId: string) => Promise<unknown>;
  };
  const { MemoryStorage } = (await import(/* @vite-ignore */ helpersPath)) as {
    MemoryStorage: new () => { objects: Map<string, Buffer>; asStorage: () => unknown };
  };
  const storage = new MemoryStorage();
  const sharp = (await import('sharp')).default;
  const room = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="900"><rect width="1200" height="900" fill="#d8cfc0"/><rect x="90" y="120" width="280" height="450" fill="#6b8fb3"/><rect x="480" y="180" width="140" height="500" fill="#8a6a4a"/><rect x="780" y="480" width="330" height="300" fill="#5a3d2b"/></svg>`;
  storage.objects.set(
    `files/${file}/display.jpg`,
    await sharp(Buffer.from(room)).jpeg().toBuffer(),
  );
  await runAiJob(
    {
      sql: h.db.sql,
      storage: storage.asStorage(),
      registry: new AiRegistry([new FakeAdapter()]),
      log: { info: () => undefined, warn: () => undefined },
      sleep: () => Promise.resolve(),
      allowTestHooks: true,
    },
    runId,
  );
}

async function design(concepts: number, pictures: Record<string, string>) {
  await setting('ai.test.workspace_output', pictures);
  const file = await photo();
  const set = RoomPhotoSet.parse(
    (
      await api('post', '/rooms/photo-sets')
        .send({ file_ids: [file] })
        .expect(201)
    ).body,
  );
  const p = WorkspaceProject.parse(
    (await api('post', '/workspace/projects').send({ source_photo_set_id: set.id }).expect(201))
      .body,
  );
  const run = WorkspaceRun.parse(
    (
      await api('post', `/workspace/projects/${p.id}/generations`)
        .send({ settings: { prompt: 'Cane and linen' }, concepts })
        .expect(202)
    ).body,
  );
  await work(run.run_id, file);
  const read = async (gate: boolean) => {
    const body = (await api('get', `/workspace/projects/${p.id}`, gate).expect(200)).body as {
      runs: { run_id: string }[];
    };
    WorkspaceProject.parse(body);
    return body.runs.find((r) => r.run_id === run.run_id) as unknown as WorkspaceRun;
  };
  return { runId: run.run_id, old: await read(false), now: await read(true) };
}
const used = async () => {
  const [u] = await h.db.sql<{ n: number }[]>`
    SELECT coalesce(sum(count), 0)::int AS n FROM ai_usage
     WHERE user_id = ${ho.userId} AND capability = 'room_redesign'`;
  return Number(u!.n);
};

beforeAll(async () => {
  h = await createHarness({ valkeyDb: 7 });
  ho = await memberFactory(h, '98774')('Kavya Rao', 'homeowner');
  const [n] = await h.db.sql<
    { id: string }[]
  >`SELECT id FROM legal_notices WHERE kind = 'ai_processing'`;
  await setting('features.ai', { enabled: true });
  await api('post', '/me/consents')
    .send({ action: 'given', consents: [{ notice_id: n!.id, purposes: ['ai_processing'] }] })
    .expect((r) => expect(r.status).toBeLessThan(300));
  await setting('features.flags', { overrides: {} });
  await setting('ai.capabilities', { room_redesign: true });
  await setting('ai.routes', {
    room_redesign: { primary: 'fake', model_id: 'fake-image-1', region: 'local' },
  });
  await setting('ai.providers', { fake: { enabled: true } });
  await setting('ai.kill_switch', false);
  await setting('ai.paused_capabilities', []);
  await setting('ai.checks', {
    enabled: false,
    preservation: { ...PRESERVATION_PLACEHOLDER, mode: 'block' },
  });
  await setting('features.ahs_photo_tools', { enabled: true });
  await h.db.sql`DELETE FROM settings WHERE key IN ('ai.limits', 'ai.envelope_paise_month')`;
});
afterAll(async () => {
  await h?.close();
});
beforeEach(async () => {
  const rl = await h.valkey.keys('rl:*');
  if (rl.length) await h.valkey.del(...rl);
  await setting('features.mvx_ai_gate_blocking', { enabled: true });
});

describe('a design that changed the room (AI-02)', () => {
  it('a held run lists no design and gives its use back', async () => {
    const before = await used();
    const { runId, old, now } = await design(1, {
      '1': 'window_moved',
      '1:again': 'window_moved',
    });
    expect(await used()).toBe(before);
    expect(now).toMatchObject({
      status: 'failed',
      error_code: 'IMAGE_GATE_HELD',
      held_count: 1,
      held_reason: 'window_moved',
      use_returned: true,
      concepts: [],
    });
    // An installed app reads the code it knows and none of the new fields.
    expect(old).toMatchObject({ status: 'failed', error_code: 'CHECK_FAILED', concepts: [] });
    expect(Object.keys(old).filter((k) => /held|again/.test(k))).toEqual([]);

    const plain = AiRun.parse((await api('get', `/ai/runs/${runId}`).expect(200)).body);
    expect(plain).toMatchObject({ error_code: 'CHECK_FAILED', outputs: [] });
    expect(plain.output).not.toHaveProperty('held');
    const known = AiRun.parse((await api('get', `/ai/runs/${runId}`, true).expect(200)).body);
    expect(known.error_code).toBe('IMAGE_GATE_HELD');

    await setting('features.mvx_ai_allowance', { enabled: true });
    const usage = AiMemberUsage.parse((await api('get', '/ai/usage').expect(200)).body);
    expect(usage.runs.find((r) => r.run_id === runId)?.use).toBe('returned');
  });

  it('a run that kept one says how many it held, and what it kept in words', async () => {
    const { old, now } = await design(2, { '1': 'kept', '2': 'drifted', '2:again': 'drifted' });
    expect(now).toMatchObject({ held_count: 1, held_reason: 'layout_changed' });
    expect(now.concepts).toHaveLength(1);
    expect(now.concepts[0]!.checks!.preservation).toEqual({
      verdict: 'kept',
      reason: null,
      checked: ['room_lines'],
      thresholds_version: PRESERVATION_PLACEHOLDER.thresholds_version,
    });
    expect(old.concepts).toHaveLength(1);
    expect(old.concepts[0]!.checks).not.toHaveProperty('preservation');
  });

  it('with the switch off the design is shown, and only an app that knows reads the note', async () => {
    await setting('features.mvx_ai_gate_blocking', { enabled: false });
    const { old, now } = await design(1, { '1': 'drifted' });
    expect(now.status).toBe('done');
    expect(now.concepts[0]!.checks!.preservation).toMatchObject({ verdict: 'drifted' });
    expect(now.held_count).toBeUndefined();
    const { checks: a, ...restNow } = now.concepts[0]!;
    const { checks: b, ...restOld } = old.concepts[0]!;
    expect({ ...a, preservation: undefined }).toEqual({ ...b, preservation: undefined });
    expect(restNow).toEqual(restOld);
  });
});
