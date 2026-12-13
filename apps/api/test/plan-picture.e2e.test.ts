import { createHash, randomUUID } from 'node:crypto';
import {
  ApplyPartCommandsResult,
  ErrorEnvelope,
  PlanDetail,
  type PlanCamera,
  type PlanFurniture,
  PlanPictureList,
  PlanPictureResult,
  PlanPictureSource,
  PlanScene,
} from '@tatva/contracts';
import {
  applyPlanCommands,
  cameraHash,
  createBlankPlan,
  pictureInstruction,
  pictureLineReference,
  specHash,
} from '@tatva/design';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { readStoredPlan } from '../src/modules/plans/plan-store';
import { createHarness, type Harness } from './harness';
import { bearer, memberFactory } from './member';

/**
 * AHS-P07.1: `POST /plans/:id/pictures` against the real database and seeds (database suite, runs
 * in CI). 404 while `features.plan_picture_from_view` is off (seed 155); 403 for a viewer; 409 on
 * a version that is not current; 400 for a render of the wrong size; the run is a `plan_render`
 * run pinned to `picture.p2` whose params carry the complete source the server worked out itself
 * and (AHS-P07.2) the compiled room description with its compiler version and fact ids;
 * the same key answers the same run. The worker suite checks the source on the output row.
 */
let h: Harness;
let owner: { token: string; userId: string };
let viewer: { token: string; userId: string };
let stranger: { token: string; userId: string };
let seededCaps: Record<string, boolean>;

const server = () => h.app.getHttpServer();
const code = (body: unknown) => ErrorEnvelope.parse(body).error.code;
const setting = (key: string, value: unknown) =>
  h.db
    .sql`INSERT INTO settings (key, value, description) VALUES (${key}, ${JSON.stringify(value)}::jsonb, 'test')
    ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`;
const runs = async () =>
  (
    await h.db.sql<{ n: number }[]>`
    SELECT count(*)::int AS n FROM ai_runs WHERE capability = 'plan_render'`
  )[0]!.n;

function scene(): PlanScene {
  const p = applyPlanCommands(createBlankPlan('Dining flat'), [
    {
      type: 'add_rect_room',
      x_mm: 0,
      y_mm: 0,
      w_mm: 5_000,
      h_mm: 4_000,
      name: 'Dining',
      room_type: 'living',
    },
  ]);
  const table: PlanFurniture = {
    id: 'table_1',
    level_id: p.levels[0]!.id,
    item: { kind: 'generic', ref: 'dining_table', variant_ref: null, label: 'Table' },
    category: 'dining_table',
    x_mm: 2_500,
    y_mm: 2_000,
    rotation_deg: 0,
    size: {
      width_mm: 1_200,
      depth_mm: 600,
      height_mm: 750,
      source: 'generic_standard',
      note: null,
    },
    elevation_mm: 0,
    front_access: 'none',
    floor_layer: false,
    layer_id: null,
    locked: false,
  };
  return PlanScene.parse({ ...p, furniture: [table] });
}

async function plan(): Promise<string> {
  const p = PlanDetail.parse(
    (
      await request(server())
        .post('/api/v1/plans')
        .set(bearer(owner.token))
        .send({ scene: scene() })
        .expect(201)
    ).body,
  );
  await h.db.sql`INSERT INTO plan_members (plan_id, user_id, role, status, invited_by)
                 VALUES (${p.id}, ${viewer.userId}, 'viewer', 'active', ${owner.userId})`;
  return p.id;
}

const CAMERA: PlanCamera = {
  name: 'Dining',
  level_id: null,
  kind: 'orbit',
  target: { x_mm: 2_500, y_mm: 2_000, z_mm: 0 },
  yaw_deg: 30,
  pitch_deg: 35,
  distance_mm: 9_000,
  eye: null,
};

async function render(userId: string, width = 1536, height = 1024): Promise<string> {
  const id = randomUUID();
  const sha = createHash('sha256').update(id).digest('hex');
  await h.db.sql`
    INSERT INTO files (id, owner_user_id, purpose, visibility, storage_key, mime, size_bytes, width,
                       height, sha256, scan_status, moderation_status, exif_stripped, upload_completed_at)
    VALUES (${id}, ${userId}, 'ai_input', 'private', ${`test/${id}.png`}, 'image/png', 1000, ${width},
            ${height}, ${sha}, 'clean', 'pending', true, now() + interval '1 second')`;
  return id;
}

const post = (token: string, planId: string, body: object, key: string = randomUUID()) =>
  request(server())
    .post(`/api/v1/plans/${planId}/pictures`)
    .set(bearer(token))
    .set('Idempotency-Key', key)
    .send(body);

async function consent(token: string) {
  const [n] = await h.db.sql<{ id: string }[]>`
    SELECT id FROM legal_notices WHERE kind = 'ai_processing' AND language = 'en' AND effective_at <= now()
     ORDER BY effective_at DESC LIMIT 1`;
  await request(server())
    .post('/api/v1/me/consents')
    .set(bearer(token))
    .set('Idempotency-Key', randomUUID())
    .send({ action: 'given', consents: [{ notice_id: n!.id, purposes: ['ai_processing'] }] })
    .expect(201);
}

beforeAll(async () => {
  h = await createHarness({ valkeyDb: 12 });
  const member = memberFactory(h, '9871');
  owner = await member('Asha Rao', 'homeowner');
  viewer = await member('Kabir Shah', 'homeowner');
  stranger = await member('Ravi Kumar', 'homeowner');
  const [caps] = await h.db.sql<{ value: Record<string, boolean> }[]>`
    SELECT value FROM settings WHERE key = 'ai.capabilities'`;
  seededCaps = caps!.value;
  await setting('features.ai', { enabled: true });
  await consent(owner.token);
});

afterAll(async () => {
  await setting('features.plan_picture_from_view', { enabled: false });
  await setting('features.part_model', { enabled: false });
  await setting('features.ai', { enabled: false });
  await setting('ai.capabilities', seededCaps);
  await h?.close();
});

beforeEach(async () => {
  await setting('features.plan_studio', { enabled: true });
  await setting('features.plan_picture_from_view', { enabled: true });
  await setting('features.ai', { enabled: true });
  await setting('ai.capabilities', { ...seededCaps, plan_render: true });
});

describe('POST /plans/:id/pictures (AHS-P07.1)', () => {
  it('seed 155 stores the switch off, and off answers 404 with no run', async () => {
    const [stored] = await h.db.sql<{ value: unknown }[]>`
      SELECT value FROM settings WHERE key = 'features.plan_picture_from_view'`;
    expect(stored).toBeDefined();
    const id = await plan();
    await setting('features.plan_picture_from_view', { enabled: false });
    const before = await runs();
    const res = await post(owner.token, id, {
      version: 1,
      camera: CAMERA,
      fov_deg: 45,
      render_file_id: await render(owner.userId),
    });
    expect(res.status).toBe(404);
    expect(await runs()).toBe(before);
  });

  it('refuses a viewer, a stranger, an old version and a render of the wrong size', async () => {
    const id = await plan();
    const ok = { version: 1, camera: CAMERA, fov_deg: 45 };
    expect(
      (await post(viewer.token, id, { ...ok, render_file_id: await render(viewer.userId) })).status,
    ).toBe(403);
    expect(
      (await post(stranger.token, id, { ...ok, render_file_id: await render(stranger.userId) }))
        .status,
    ).toBe(404);
    const old = await post(owner.token, id, {
      ...ok,
      version: 2,
      render_file_id: await render(owner.userId),
    });
    expect(old.status).toBe(409);
    expect(code(old.body)).toBe('INVALID_STATE');
    const small = await post(owner.token, id, {
      ...ok,
      render_file_id: await render(owner.userId, 800, 600),
    });
    expect(small.status).toBe(400);
    expect(code(small.body)).toBe('VALIDATION_FAILED');
    // Someone else's file is not found.
    expect(
      (await post(owner.token, id, { ...ok, render_file_id: await render(viewer.userId) })).status,
    ).toBe(404);
  });

  it('queues one plan_render run pinned to picture.p2 with the complete source and words, and replays', async () => {
    const id = await plan();
    // A plan save never takes a part spec from the client (`carryPartSpecs`): the table is modelled
    // through the part commands (behind `features.part_model`), which writes version 2.
    await setting('features.part_model', { enabled: true });
    const applied = await request(server())
      .post(`/api/v1/plans/${id}/parts/apply`)
      .set(bearer(owner.token))
      .set('Idempotency-Key', randomUUID())
      .send({
        base_version: 1,
        object_id: 'table_1',
        commands: [
          {
            type: 'set_part_spec',
            furniture_id: 'table_1',
            family: 'table',
            params: { overall_width: 1200, overall_depth: 600, table_height: 450 },
          },
        ],
      });
    expect(applied.status, JSON.stringify(applied.body)).toBe(200);
    expect(ApplyPartCommandsResult.parse(applied.body).version).toBe(2);
    const file = await render(owner.userId);
    const key = randomUUID();
    const res = await post(
      owner.token,
      id,
      { version: 2, camera: CAMERA, fov_deg: 45, render_file_id: file },
      key,
    );
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    const r = PlanPictureResult.parse(res.body);
    const [run] = await h.db.sql<
      { prompt_version: string; params: Record<string, unknown>; input_file_ids: string[] }[]
    >`SELECT prompt_version, params, input_file_ids FROM ai_runs WHERE id = ${r.run_id}`;
    expect(run!.prompt_version).toBe('picture.p2');
    expect(run!.input_file_ids).toEqual([file]);
    expect(run!.params).toMatchObject({ kind: 'plan_picture', plan_id: id, concepts: 1 });
    const source = PlanPictureSource.parse(run!.params.source);
    const [f] = await h.db.sql<{ sha256: string }[]>`SELECT sha256 FROM files WHERE id = ${file}`;
    const [stored] = await h.db.sql<{ scene: unknown }[]>`
      SELECT scene FROM home_plan_versions WHERE plan_id = ${id} AND version = 2`;
    const storedScene = readStoredPlan(id, stored!.scene);
    const modelled = storedScene.furniture.filter((x) => x.part_spec);
    expect(modelled).toHaveLength(1);
    expect(source).toEqual({
      plan_id: id,
      plan_version: 2,
      spec_hashes: [await specHash(modelled[0]!.part_spec!)],
      camera_hash: await cameraHash(CAMERA),
      render_sha256: f!.sha256,
      line_ref_sha256: source.line_ref_sha256,
      width_px: 1536,
      height_px: 1024,
      fov_deg: 45,
    });
    const line = await pictureLineReference(storedScene, CAMERA, {
      width_px: 1536,
      height_px: 1024,
      fov_deg: 45,
    });
    expect(source.line_ref_sha256).toBe(line.sha256);
    // AHS-P07.2: the compiled words, written by code from the same stored version and camera.
    const words = await pictureInstruction(storedScene, CAMERA, {
      frame: { width_px: 1536, height_px: 1024, fov_deg: 45 },
    });
    expect(run!.params).toMatchObject({
      prompt_compiler_version: 'pic-prompt@1',
      picture_prompt: words.text,
      prompt_trimmed: false,
      facts: words.facts.map((x) => x.id),
    });
    expect(String(run!.params.picture_prompt)).not.toMatch(/\d/);
    // The same key answers the same run, without a second one.
    const n = await runs();
    const again = await post(
      owner.token,
      id,
      { version: 2, camera: CAMERA, fov_deg: 45, render_file_id: file },
      key,
    );
    expect(again.status).toBe(201);
    expect(PlanPictureResult.parse(again.body).run_id).toBe(r.run_id);
    expect(await runs()).toBe(n);
  });
});

describe('GET /plans/:id/pictures (AHS-P07.3)', () => {
  const list = (token: string, planId: string) =>
    request(server()).get(`/api/v1/plans/${planId}/pictures`).set(bearer(token));
  const apply = (id: string, base: number, width: number, type = 'edit_part_params') =>
    request(server())
      .post(`/api/v1/plans/${id}/parts/apply`)
      .set(bearer(owner.token))
      .set('Idempotency-Key', randomUUID())
      .send({
        base_version: base,
        object_id: 'table_1',
        commands: [
          {
            type,
            furniture_id: 'table_1',
            ...(type === 'set_part_spec' ? { family: 'table' } : {}),
            params: { overall_width: width, overall_depth: 600, table_height: 450 },
          },
        ],
      });

  it('lists own pictures with staleness computed on read; a changed piece makes it stale_piece', async () => {
    const id = await plan();
    await setting('features.part_model', { enabled: true });
    expect((await apply(id, 1, 1200, 'set_part_spec')).status).toBe(200);
    // Earlier tests leave the owner's plan_render runs queued (one active run per capability).
    await h.db.sql`UPDATE ai_runs SET status = 'done', finished_at = now()
                    WHERE user_id = ${owner.userId} AND capability = 'plan_render'
                      AND status IN ('queued', 'running', 'partial')`;
    const made = await post(owner.token, id, {
      version: 2,
      camera: CAMERA,
      fov_deg: 45,
      render_file_id: await render(owner.userId),
    });
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    const runId = PlanPictureResult.parse(made.body).run_id;

    const first = PlanPictureList.parse((await list(owner.token, id).expect(200)).body);
    expect(first.current_version).toBe(2);
    expect(first.items).toHaveLength(1);
    expect(first.items[0]).toMatchObject({
      run_id: runId,
      plan_version: 2,
      label: 'Tatva AI visual idea',
      staleness: 'current',
      drift: null,
      camera: CAMERA,
    });

    // edit_part_params on the table in view: a new version, and the picture is stale_piece.
    expect((await apply(id, 2, 1400)).status).toBe(200);
    const after = PlanPictureList.parse((await list(owner.token, id).expect(200)).body);
    expect(after.current_version).toBe(3);
    expect(after.items[0]!.staleness).toBe('stale_piece');
    // Nothing was written: the run and its source are as they were.
    const [run] = await h.db.sql<{ params: { source: { plan_version: number } } }[]>`
      SELECT params FROM ai_runs WHERE id = ${runId}`;
    expect(run!.params.source.plan_version).toBe(2);

    // A viewer reads the plan but sees only their own pictures; a stranger gets 404.
    expect(PlanPictureList.parse((await list(viewer.token, id).expect(200)).body).items).toEqual(
      [],
    );
    expect((await list(stranger.token, id)).status).toBe(404);
    await setting('features.plan_picture_from_view', { enabled: false });
    expect((await list(owner.token, id)).status).toBe(404);
  });
});
