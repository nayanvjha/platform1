import { createHash, randomUUID } from 'node:crypto';
import {
  ErrorEnvelope,
  RoomPhotoSet,
  SurfaceEditsResponse,
  WorkspaceProject,
} from '@tatva/contracts';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createHarness, type Harness } from './harness';
import { bearer, memberFactory } from './member';

/**
 * AI-06: `POST /workspace/projects/:id/surface-edits`. What the server refuses before a run exists
 * (the provider sits behind the queue, so no run means no provider call), and that one press is one
 * run. The run itself is covered by apps/worker/test/surface-edits.test.ts.
 */

let h: Harness;
let ho: { token: string; userId: string };
let other: { token: string; userId: string };
let noConsent: { token: string; userId: string };
let routes: Record<string, Record<string, unknown>>;
let providers: Record<string, Record<string, unknown>>;
let aiNotice: string;

const server = () => h.app.getHttpServer();
const err = (body: unknown) => ErrorEnvelope.parse(body).error;
const rule = (body: unknown) =>
  ((err(body).details as { issues?: { rule: string }[] }).issues ?? [])[0]?.rule;
const setting = (key: string, value: unknown) =>
  h.db
    .sql`INSERT INTO settings (key, value, description) VALUES (${key}, ${JSON.stringify(value)}::jsonb, 'test')
           ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`;
const api = (method: 'get' | 'post', path: string, token: string) => {
  const agent = request(server());
  return agent[method](`/api/v1${path}`).set(bearer(token)).set('Idempotency-Key', randomUUID());
};
const nonce = () => randomUUID().replace(/-/g, '');

async function file(
  owner: string,
  purpose = 'ai_input',
  size = { width: 1200, height: 900 },
  mime = 'image/jpeg',
) {
  const id = randomUUID();
  const key = `files/${id}/display.jpg`;
  await h.db.sql`
    INSERT INTO files (id, owner_user_id, purpose, visibility, storage_key, mime, size_bytes, width, height, sha256,
                       variants, variants_meta, scan_status, moderation_status, exif_stripped, upload_completed_at, source_kind)
    VALUES (${id}, ${owner}, ${purpose}::file_purpose, 'private', ${key}, ${mime}, 2048, ${size.width}, ${size.height},
            ${createHash('sha256').update(id).digest('hex')},
            ${JSON.stringify({ original: key, display: key, thumb: key })}::jsonb,
            ${JSON.stringify({ display: { w: size.width, h: size.height } })}::jsonb,
            'clean', 'pending', true, now(), 'user_upload')`;
  return id;
}

/** A workspace project with its photo as version 1 (current). */
async function project(m: { token: string; userId: string }) {
  const photo = await file(m.userId);
  const set = RoomPhotoSet.parse(
    (
      await api('post', '/rooms/photo-sets', m.token)
        .send({ file_ids: [photo] })
        .expect(201)
    ).body,
  );
  const p = WorkspaceProject.parse(
    (
      await api('post', '/workspace/projects', m.token)
        .send({ source_photo_set_id: set.id })
        .expect(201)
    ).body,
  );
  const [v] = await h.db.sql<{ id: string }[]>`
    INSERT INTO redesign_versions (project_id, user_id, number, kind, file_id, original_file_id, made_with_ai)
    VALUES (${p.id}, ${m.userId}, 1, 'original', ${photo}, ${photo}, false) RETURNING id`;
  await h.db
    .sql`UPDATE design_projects SET current_redesign_version_id = ${v!.id} WHERE id = ${p.id}`;
  return { id: p.id, versionId: v!.id };
}

const BOX = { kind: 'box', x: 0.2, y: 0.2, w: 0.4, h: 0.4, mode: 'paint' };
const WALLS = { label: 'walls', colour_hex: '#1e5a46', selection: BOX };
const FLOOR = { label: 'floor', floor: 'marble', selection: BOX };
const LIGHT = { time_of_day: 'evening', fixtures: 'warm' };
const body = (versionId: string, over: Record<string, unknown> = {}) => ({
  base_version_id: versionId,
  surfaces: [WALLS],
  nonce: nonce(),
  confirmed_uses: 1,
  ...over,
});
const press = (token: string, projectId: string, b: Record<string, unknown>) =>
  api('post', `/workspace/projects/${projectId}/surface-edits`, token).send(b);
const runs = async () => {
  const [r] = await h.db.sql<{ n: number }[]>`
    SELECT count(*)::int AS n FROM ai_runs WHERE capability = 'room_edit'`;
  return Number(r!.n);
};
/** Refused before anything exists: no run and no edit row. */
async function refused(projectId: string, before: number) {
  expect(await runs()).toBe(before);
  expect(
    await h.db.sql`SELECT id FROM workspace_edits WHERE project_id = ${projectId}`,
  ).toHaveLength(0);
}

async function consent(token: string) {
  const res = await api('post', '/me/consents', token).send({
    action: 'given',
    consents: [{ notice_id: aiNotice, purposes: ['ai_processing'] }],
  });
  if (res.status >= 300) throw new Error(`consent ${res.status}`);
}

beforeAll(async () => {
  h = await createHarness({ valkeyDb: 8 });
  const member = memberFactory(h, '98774');
  ho = await member('Kavya Rao', 'homeowner');
  other = await member('Rohan Das', 'homeowner');
  noConsent = await member('Meera Iyer', 'homeowner');
  const [n] = await h.db.sql<
    { id: string }[]
  >`SELECT id FROM legal_notices WHERE kind = 'ai_processing'`;
  aiNotice = n!.id;
  await setting('features.ai', { enabled: true });
  for (const m of [ho, other]) await consent(m.token);
  const [r] = await h.db.sql<{ value: Record<string, Record<string, unknown>> }[]>`
    SELECT value FROM settings WHERE key = 'ai.routes'`;
  routes = {
    ...r!.value,
    room_redesign: { primary: 'fake', model_id: 'fake-image-1', region: 'local' },
    room_edit: { primary: 'fake', model_id: 'fake-image-1', region: 'local' },
    room_segment: { primary: 'fake', model_id: 'fake-seg-1', region: 'local' },
  };
  const [p] = await h.db.sql<{ value: Record<string, Record<string, unknown>> }[]>`
    SELECT value FROM settings WHERE key = 'ai.providers'`;
  providers = { ...p!.value, fake: { enabled: true } };
});

afterAll(async () => {
  await h?.close();
});

beforeEach(async () => {
  const rl = await h.valkey.keys('rl:*');
  if (rl.length) await h.valkey.del(...rl);
  await setting('features.ai', { enabled: true });
  await setting('features.flags', {
    overrides: { mvx_ai_designer_entry: true, mvx_ai_surfaces: true },
  });
  await setting('ai.capabilities', {
    room_analysis: true,
    room_redesign: true,
    room_edit: true,
    room_segment: true,
  });
  await setting('ai.routes', routes);
  await setting('ai.providers', providers);
  await setting('ai.kill_switch', false);
  await setting('ai.paused_capabilities', []);
  await setting('ai.workspace', {
    max_concepts: 4,
    max_references: 3,
    prompt_max_chars: 1000,
    edit_feather_px: 8,
  });
  await h.db.sql`DELETE FROM settings WHERE key IN ('ai.limits', 'ai.envelope_paise_month')`;
  await h.db
    .sql`UPDATE ai_runs SET status = 'cancelled' WHERE status IN ('queued', 'running', 'partial')`;
});

describe('POST /workspace/projects/:id/surface-edits', () => {
  it('makes one run for three changes, priced for three', async () => {
    const p = await project(ho);
    const before = await runs();
    const res = await press(
      ho.token,
      p.id,
      body(p.versionId, { surfaces: [WALLS, FLOOR], light: LIGHT, confirmed_uses: 3 }),
    ).expect(202);
    const { run_id, uses } = SurfaceEditsResponse.parse(res.body);
    expect(uses).toBe(3);
    expect(await runs()).toBe(before + 1);
    const [run] = await h.db.sql<
      { params: { surface_steps: unknown[]; concepts: number }; cost: number }[]
    >`SELECT params, reserved_paise AS cost FROM ai_runs WHERE id = ${run_id}`;
    expect(run!.params.surface_steps).toHaveLength(3);
    expect(run!.params.concepts).toBe(3);
  });

  it('is 404 while the switch is off, and for another member', async () => {
    const p = await project(ho);
    const before = await runs();
    await press(other.token, p.id, body(p.versionId)).expect(404);
    await setting('features.flags', { overrides: { mvx_ai_surfaces: false } });
    await press(ho.token, p.id, body(p.versionId)).expect(404);
    await refused(p.id, before);
  });

  it('refuses a count the member did not see', async () => {
    const p = await project(ho);
    const before = await runs();
    const res = await press(
      ho.token,
      p.id,
      body(p.versionId, { surfaces: [WALLS, FLOOR], confirmed_uses: 1 }),
    ).expect(400);
    expect(JSON.stringify(res.body)).toContain('uses_not_confirmed');
    await refused(p.id, before);
  });

  it('refuses nothing chosen, a surface twice and more than three', async () => {
    const p = await project(ho);
    const before = await runs();
    for (const over of [
      { surfaces: [], confirmed_uses: 1 },
      { surfaces: [WALLS, WALLS], confirmed_uses: 2 },
      {
        surfaces: [WALLS, FLOOR, { label: 'ceiling', ceiling: 'lighter', selection: BOX }],
        light: LIGHT,
        confirmed_uses: 3,
      },
    ])
      await press(ho.token, p.id, body(p.versionId, over)).expect(400);
    await refused(p.id, before);
  });

  it('answers 429 when the allowance covers two of three changes', async () => {
    const p = await project(ho);
    const before = await runs();
    await setting('ai.limits', { room_edit: { count: 2, period_days: 7, warn_at: 1 } });
    const res = await press(
      ho.token,
      p.id,
      body(p.versionId, { surfaces: [WALLS, FLOOR], light: LIGHT, confirmed_uses: 3 }),
    ).expect(429);
    expect(err(res.body).code).toBe('AI_LIMIT_REACHED');
    await refused(p.id, before);
  });

  it('answers 403 without consent', async () => {
    const p = await project(noConsent);
    const before = await runs();
    await press(noConsent.token, p.id, body(p.versionId)).expect(403);
    await refused(p.id, before);
  });

  it('names the surface it could not find, and starts nothing', async () => {
    const p = await project(ho);
    const before = await runs();
    const res = await press(
      ho.token,
      p.id,
      body(p.versionId, { surfaces: [{ label: 'floor', floor: 'marble' }] }),
    ).expect(400);
    expect(rule(res.body)).toBe('surface_not_found');
    expect(JSON.stringify(res.body)).toContain('floor');
    await refused(p.id, before);
  });

  it('uses a surface that was found on this picture', async () => {
    const p = await project(ho);
    const seg = await api('post', `/workspace/projects/${p.id}/segments`, ho.token)
      .send({ version_id: p.versionId, surfaces: true })
      .expect(202);
    const [asked] = await h.db.sql<{ labels: string[] }[]>`
      SELECT params->'labels' AS labels FROM ai_runs WHERE id = ${seg.body.run_id}`;
    expect(asked!.labels).toEqual(expect.arrayContaining(['wall', 'floor']));
    await h.db.sql`UPDATE ai_runs SET status = 'done', output = ${JSON.stringify({
      segments: [
        {
          label: 'wall',
          file_id: randomUUID(),
          score: 0.9,
          bounds: { x0: 0, y0: 0, x1: 1, y1: 0.5 },
          hit_grid: { cols: 96, rows: 72, runs: [0, 96 * 36, 96 * 36] },
        },
      ],
    })}::jsonb WHERE id = ${seg.body.run_id}`;
    const res = await press(
      ho.token,
      p.id,
      body(p.versionId, { surfaces: [{ label: 'walls', colour_hex: '#1e5a46' }] }),
    );
    expect(res.status, JSON.stringify(res.body)).toBe(202);
  });

  it('AI-05: refuses a surface the member locked, or an area drawn over a locked part', async () => {
    const reason = (b: unknown) => (err(b).details as { reason?: string }).reason;
    const p = await project(ho);
    const [made] = await h.db.sql<{ id: string }[]>`
      INSERT INTO redesign_versions (project_id, user_id, number, kind, file_id, original_file_id, made_with_ai,
                                     source_version_id)
      SELECT project_id, user_id, 2, 'copy', file_id, original_file_id, true, id
        FROM redesign_versions WHERE id = ${p.versionId} RETURNING id`;
    const lock = (elements: string[]) =>
      h.db.sql`
        UPDATE design_projects SET workspace_settings = ${JSON.stringify({
          element_locks: {
            source_version_id: p.versionId,
            locks: elements.map((element) => ({ element, source_version_id: p.versionId })),
            updated_at: new Date().toISOString(),
          },
        })}::jsonb WHERE id = ${p.id}`;
    const send = (b: Record<string, unknown>) => press(ho.token, p.id, body(made!.id, b));
    const flags = (on: boolean) =>
      setting('features.flags', {
        overrides: {
          mvx_ai_designer_entry: true,
          mvx_ai_surfaces: true,
          mvx_ai_save_share: true,
          mvx_ai_object_edit: on,
        },
      });
    await flags(true);
    const before = await runs();
    const cases: [string, Record<string, unknown>][] = [
      ['walls', WALLS],
      ['walls', { ...WALLS, label: 'accent_wall' }],
      ['flooring', FLOOR],
      ['ceiling', { ...WALLS, label: 'ceiling' }],
    ];
    for (const [element, surface] of cases) {
      await lock([element]);
      const res = await send({ surfaces: [surface] });
      expect(res.status, element + JSON.stringify(res.body)).toBe(409);
      expect(reason(res.body)).toBe('locked_part');
    }
    // A wall area drawn over the locked rug, whose place was found on the picture before this one.
    await lock(['rug']);
    const seg = await api('post', `/workspace/projects/${p.id}/segments`, ho.token)
      .send({ version_id: p.versionId, labels: ['rug'] })
      .expect(202);
    await h.db.sql`UPDATE ai_runs SET status = 'done', output = ${JSON.stringify({
      segments: [
        {
          label: 'rug',
          file_id: randomUUID(),
          score: 0.9,
          bounds: { x0: 0, y0: 0, x1: 1, y1: 0.5 },
          hit_grid: { cols: 96, rows: 72, runs: [0, 96 * 36, 96 * 36] },
        },
      ],
    })}::jsonb WHERE id = ${seg.body.run_id}`;
    const over = { ...WALLS, selection: { ...BOX, x: 0, y: 0, w: 1, h: 0.6 } };
    expect(reason((await send({ surfaces: [over] })).body)).toBe('locked_part');
    await refused(p.id, before);
    // The light alone, or with a surface that is not locked.
    await lock(['lighting']);
    for (const surfaces of [[], [WALLS]]) {
      const b = { surfaces, light: LIGHT, confirmed_uses: surfaces.length + 1 };
      const res = await send(b);
      expect(res.status, JSON.stringify(res.body)).toBe(409);
      expect(reason(res.body)).toBe('locked_light');
    }
    await refused(p.id, before);
    // Nothing changes while the switch is off.
    await lock(['walls']);
    await flags(false);
    expect((await send({})).status).toBe(202);
  });

  it('is one run for the same press sent again, one after the other or at once', async () => {
    const p = await project(ho);
    const before = await runs();
    const b = body(p.versionId);
    const [x, y] = await Promise.all([press(ho.token, p.id, b), press(ho.token, p.id, b)]);
    expect([x.status, y.status].filter((s) => s === 202).length).toBeGreaterThan(0);
    const again = await press(ho.token, p.id, b).expect(202);
    expect(again.headers['idempotent-replayed']).toBe('true');
    expect(await runs()).toBe(before + 1);
  });

  it('refuses a finish that is not in the catalogue for that surface', async () => {
    const p = await project(ho);
    const before = await runs();
    await press(
      ho.token,
      p.id,
      body(p.versionId, { surfaces: [{ ...FLOOR, finish: 'no-such-finish' }] }),
    ).expect(404);
    await refused(p.id, before);
    await setting('features.plan_catalogue', { enabled: true });
    const [f] = await h.db.sql<{ slug: string; label: string }[]>`
      SELECT slug, label FROM catalogue_finishes WHERE 'floor' = ANY (surfaces) LIMIT 1`;
    const res = await press(
      ho.token,
      p.id,
      body(p.versionId, { surfaces: [{ ...FLOOR, finish: f!.slug }] }),
    ).expect(202);
    const [run] = await h.db.sql<{ params: { surface_steps: { words: string }[] } }[]>`
      SELECT params FROM ai_runs WHERE id = ${res.body.run_id}`;
    expect(run!.params.surface_steps[0]!.words).toContain(f!.label);
  });

  it('sends `surfaces` only to a client that says it reads it', async () => {
    const p = await project(ho);
    await press(ho.token, p.id, body(p.versionId)).expect(202);
    const old = await api('get', `/workspace/projects/${p.id}`, ho.token).expect(200);
    expect(old.body.edits[0]).not.toHaveProperty('surfaces');
    const now = await api('get', `/workspace/projects/${p.id}`, ho.token)
      .set('x-tatva-client-features', 'ai_surfaces')
      .expect(200);
    expect(WorkspaceProject.parse(now.body).edits[0]!.surfaces).toMatchObject({
      uses: 1,
      changes: [expect.stringContaining('Walls: ')],
    });
  });
});
