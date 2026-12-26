import { randomUUID } from 'node:crypto';
import {
  AiImageRun,
  AssistantSession,
  ErrorEnvelope,
  PlanAiStatus,
  PlanExport,
  PlanInterpretResponse,
  ProDocument,
  ProToolsStatus,
  SpatialCaptureRecord,
  WorkspaceEditView,
  type FeatureFlagId,
} from '@tatva/contracts';
import {
  applyPlanCommand,
  assembleSpatialIndex,
  buildDesignContext,
  createBlankPlan,
  selectFindings,
} from '@tatva/design';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ASSISTANT_ROOMS } from './assistant-rooms';
import { CONV, conversationKit } from './conversations';
import { createHarness, type Harness } from './harness';
import { bearer } from './member';
import { WEB_ORIGIN, webSignIn } from './web-member';

/**
 * QA-09 AC-3 (rollback tested): for each server-guarded switch, on answers, off takes the route
 * away, and on again gives back the same record. Every switch that the feature needs is on
 * throughout; only the switch under test is flipped (a `features.flags` override, which is how
 * staff switch a feature off).
 */

let h: Harness;
let k: ReturnType<typeof conversationKit>;
type Member = { token: string; userId: string };
let ho: Member;
let pro: Member & { proId: string };
let conversationId: string;

const server = () => h.app.getHttpServer();
const code = (body: unknown) => ErrorEnvelope.parse(body).error.code;
const reason = (body: unknown) => ErrorEnvelope.parse(body).error.details.reason;
const setting = (key: string, value: unknown) =>
  h.db
    .sql`INSERT INTO settings (key, value, description) VALUES (${key}, ${JSON.stringify(value)}::jsonb, 'test')
    ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`;
const flip = async (id: FeatureFlagId, on: boolean) => {
  await setting('features.flags', { overrides: on ? {} : { [id]: false } });
  await h.valkey.flushdb();
};
const get = (path: string, token = ho.token) =>
  request(server()).get(`/api/v1${path}`).set(bearer(token));
const post = (path: string, body: object, token = ho.token) =>
  request(server())
    .post(`/api/v1${path}`)
    .set(bearer(token))
    .set('Idempotency-Key', randomUUID())
    .send(body);
const count = async (table: 'ai_runs' | 'plan_exports' | 'spatial_captures' | 'workspace_edits') =>
  (await h.db.sql<{ n: number }[]>`SELECT count(*)::int AS n FROM ${h.db.sql(table)}`)[0]!.n;

const TEXT_CAPS = [
  'design_assistant',
  'plan_brief',
  'plan_edit',
  'plan_explain',
  'spatial_explain',
  'pro_brief',
  'boq_draft',
  'client_update',
];
const IMAGE_CAPS = [
  'room_edit',
  'image_outpaint',
  'image_enhance',
  'image_upscale',
  'room_redesign',
];
const CAPS = [...TEXT_CAPS, ...IMAGE_CAPS];

const twoRooms = () => {
  let p = createBlankPlan('TEST switch home');
  p = applyPlanCommand(p, {
    type: 'add_rect_room',
    x_mm: 0,
    y_mm: 0,
    w_mm: 4_000,
    h_mm: 3_000,
    name: 'Kitchen',
    room_type: 'kitchen',
    source: 'user',
  });
  return applyPlanCommand(p, {
    type: 'add_rect_room',
    x_mm: 4_000,
    y_mm: 0,
    w_mm: 3_000,
    h_mm: 3_000,
    name: 'Bedroom 1',
    room_type: 'bedroom',
    source: 'user',
  });
};
const newPlan = async () =>
  (await post('/plans', { scene: twoRooms() }).expect(201)).body.id as string;

async function consent(token: string) {
  const [n] = await h.db.sql<{ id: string }[]>`
    SELECT id FROM legal_notices WHERE kind = 'ai_processing' AND language = 'en'
       AND effective_at <= now() ORDER BY effective_at DESC LIMIT 1`;
  await post(
    '/me/consents',
    {
      action: 'given',
      consents: [{ notice_id: n!.id, purposes: ['ai_processing'] }],
    },
    token,
  ).expect((r) => {
    if (r.status >= 300) throw new Error(`consent ${r.status} ${JSON.stringify(r.body)}`);
  });
}

async function file(purpose: string, w = 800, h2 = 600) {
  const id = randomUUID();
  await h.db.sql`
    INSERT INTO files (id, owner_user_id, purpose, visibility, storage_key, mime, size_bytes, width, height, sha256,
                       variants, variants_meta, scan_status, moderation_status, exif_stripped, upload_completed_at, source_kind)
    VALUES (${id}, ${ho.userId}, ${purpose}::file_purpose, 'private', ${`files/${id}/x.png`}, 'image/png', 100, ${w}, ${h2}, ${'d'.repeat(64)},
            ${JSON.stringify({ display: `files/${id}/x.png` })}::jsonb, '{}'::jsonb, 'clean', 'pending', true, now(),
            ${purpose === 'ai_output' ? 'ai_output' : 'user_upload'})`;
  return id;
}

/** A finished picture of the homeowner's, to work on. */
async function output() {
  const f = await file('ai_output');
  const [r] = await h.db.sql<{ id: string }[]>`
    INSERT INTO ai_runs (user_id, capability, status, provider, model_id, region, prompt_version, input_hash, params, consent_version, data_left_india)
    VALUES (${ho.userId}, 'room_redesign', 'done', 'fake', 'fake-1', 'local', 'p1', ${'e'.repeat(64)}, '{}'::jsonb, 'x', false) RETURNING id`;
  const [o] = await h.db.sql<{ id: string }[]>`
    INSERT INTO ai_run_outputs (run_id, variant_index, file_id) VALUES (${r!.id}, 0, ${f}) RETURNING id`;
  return o!.id;
}

const settleRuns = () =>
  h.db
    .sql`UPDATE ai_runs SET status = 'cancelled' WHERE status IN ('queued', 'running', 'partial')`;

beforeAll(async () => {
  h = await createHarness({ valkeyDb: 13 });
  k = conversationKit(h, '9902');
  ho = await k.homeowner('Arjun Mehta', 'homeowner');
  pro = await k.verifiedPro('Meera Khanna');
  await h.valkey.flushdb();
  for (const f of [
    'ai',
    'plan_studio',
    'plan_sheets',
    'design_studio',
    'boards',
    'spatial_index',
    'spatial_capture',
    'spatial_findings',
    'spatial_report',
    'spatial_ai',
    'image_edit',
    'image_outpaint',
    'image_enhance',
    'image_upscale',
    'web_member_signin',
  ])
    await h.db
      .sql`UPDATE settings SET value = value || '{"enabled":true}'::jsonb WHERE key = ${`features.${f}`}`;
  await setting('ai.capabilities', Object.fromEntries(CAPS.map((c) => [c, true])));
  await setting('ai.providers', { fake: { enabled: true } });
  await setting(
    'ai.routes',
    Object.fromEntries(
      CAPS.map((c) => [
        c,
        {
          primary: 'fake',
          model_id: IMAGE_CAPS.includes(c) ? 'fake-image-1' : 'fake-text-1',
          region: 'local',
        },
      ]),
    ),
  );
  await consent(ho.token);
  conversationId = (await k.enquire(ho.token, pro.proId)).conversation.id;
  await request(server())
    .post(`${CONV}/${conversationId}/messages`)
    .set(bearer(pro.token))
    .send({ body: 'Happy to help with the kitchen.', client_msg_id: randomUUID() })
    .expect(201);
  await h.valkey.flushdb();
  await consent(pro.token);
});

beforeEach(async () => {
  await h.valkey.flushdb();
  await settleRuns();
  await h.db.sql`DELETE FROM workspace_edits`;
});

afterEach(async () => {
  await setting('features.flags', { overrides: {} });
});

afterAll(async () => {
  await h?.close();
});

describe('spatial switches', () => {
  it('spatial_index: the score of a plan goes and comes back', async () => {
    const id = await newPlan();
    const read = () => get(`/plans/${id}/spatial-index`);
    const before = (await read().expect(200)).body;
    await flip('spatial_index', false);
    expect(code((await read().expect(404)).body)).toBe('NOT_FOUND');
    await flip('spatial_index', true);
    expect((await read().expect(200)).body).toEqual(before);
  });

  it('spatial_capture: confirmations are closed and no plan upload is taken, the stored row stays', async () => {
    const id = await newPlan();
    const state = {
      scaleSet: true,
      boundariesConfirmed: true,
      roomTypesConfirmed: true,
      entranceConfirmed: false,
    };
    const read = () => get(`/plans/${id}/spatial-capture`);
    const write = () =>
      request(server())
        .put(`/api/v1/plans/${id}/spatial-capture`)
        .set(bearer(ho.token))
        .send({ state: { ...state, entranceConfirmed: true } });
    const upload = () =>
      post('/files', {
        purpose: 'plan_input',
        mime: 'image/png',
        size_bytes: 100,
        sha256: 'a'.repeat(64),
      });
    await request(server())
      .put(`/api/v1/plans/${id}/spatial-capture`)
      .set(bearer(ho.token))
      .send({ state })
      .expect(200);
    const before = SpatialCaptureRecord.parse((await read().expect(200)).body);
    await upload().expect(201);
    const rows = await count('spatial_captures');
    await flip('spatial_capture', false);
    await read().expect(404);
    await write().expect(404);
    expect(code((await upload().expect(403)).body)).toBe('FILE_PURPOSE_NOT_ALLOWED');
    expect(await count('spatial_captures')).toBe(rows);
    await flip('spatial_capture', true);
    expect(SpatialCaptureRecord.parse((await read().expect(200)).body)).toEqual(before);
    await upload().expect(201);
  });

  // One kitchen with a facing: enough for the engine to score it, so there is a finding.
  const scored = {
    ...applyPlanCommand(createBlankPlan('TEST switch kitchen'), {
      type: 'add_rect_room',
      x_mm: 0,
      y_mm: 0,
      w_mm: 4_000,
      h_mm: 3_000,
      name: 'Kitchen',
      room_type: 'kitchen',
      source: 'user',
    }),
    facing: 'east' as const,
  };
  const aFinding = () => selectFindings(assembleSpatialIndex(scored, { city: 'Pune' }))[0]!.id;
  // The sun is only estimated for a plan whose home project names its city.
  const scoredPlan = async () => {
    const id = (await post('/plans', { scene: scored }).expect(201)).body.id as string;
    const [home] = await h.db.sql<{ id: string }[]>`
      INSERT INTO home_projects (owner_user_id, name, requirements)
      VALUES (${ho.userId}, 'Our flat', '{"city":"Pune"}'::jsonb) RETURNING id`;
    await h.db.sql`UPDATE home_plans SET project_id = ${home!.id} WHERE id = ${id}`;
    return id;
  };

  it('spatial_findings: no finding is explained while off', async () => {
    const id = await scoredPlan();
    const explain = () => post(`/plans/${id}/spatial-explain`, { findingId: aFinding() });
    const before = (await explain().expect(200)).body;
    await flip('spatial_findings', false);
    expect(code((await explain().expect(404)).body)).toBe('NOT_FOUND');
    await flip('spatial_findings', true);
    await settleRuns();
    expect((await explain().expect(200)).body).toEqual(before);
  });

  it('spatial_ai: the model is not asked while off, and the engine words still answer', async () => {
    const id = await scoredPlan();
    const explain = async () => {
      await settleRuns();
      return (await post(`/plans/${id}/spatial-explain`, { findingId: aFinding() }).expect(200))
        .body as { reader: string; fallbackReason: string | null };
    };
    expect(await explain()).toMatchObject({ reader: 'model' });
    const runs = await count('ai_runs');
    await flip('spatial_ai', false);
    expect(await explain()).toMatchObject({ reader: 'rules', fallbackReason: 'ai_off' });
    expect(await count('ai_runs')).toBe(runs);
    await flip('spatial_ai', true);
    expect(await explain()).toMatchObject({ reader: 'model' });
  });

  it('spatial_report: no new snapshot while off, the one already asked for is kept', async () => {
    const id = await newPlan();
    const make = () => post(`/plans/${id}/exports/spatial-snapshot`, {});
    const first = PlanExport.parse((await make().expect(201)).body);
    const rows = await count('plan_exports');
    await flip('spatial_report', false);
    expect(code((await make().expect(404)).body)).toBe('NOT_FOUND');
    expect(await count('plan_exports')).toBe(rows);
    await flip('spatial_report', true);
    expect(PlanExport.parse((await make().expect(200)).body).id).toBe(first.id);
  });
});

describe('image tool switches', () => {
  it('image_edit: no edit is made or read while off, the edit is there again after', async () => {
    const original = await file('ai_input');
    const [p] = await h.db.sql<{ id: string }[]>`
      INSERT INTO design_projects (owner_user_id, title, room_type) VALUES (${ho.userId}, 'Bedroom', 'bedroom') RETURNING id`;
    const [v] = await h.db.sql<{ id: string }[]>`
      INSERT INTO redesign_versions (project_id, user_id, number, kind, file_id, original_file_id, made_with_ai)
      VALUES (${p!.id}, ${ho.userId}, 1, 'original', ${original}, ${original}, false) RETURNING id`;
    const mask = await file('ai_mask', 400, 300);
    const make = () =>
      post(`/workspace/projects/${p!.id}/masked-edits`, {
        base_version_id: v!.id,
        mask_file_id: mask,
        kind: 'material',
        scope: 'local',
        instruction: 'A teak wardrobe',
      });
    const first = WorkspaceEditView.parse((await make().expect(202)).body);
    const read = () => get(`/workspace/projects/${p!.id}/masked-edits/${first.id}`);
    const rows = await count('workspace_edits');
    await flip('image_edit', false);
    await settleRuns();
    expect(code((await make().expect(404)).body)).toBe('FEATURE_OFF');
    expect(code((await read().expect(404)).body)).toBe('FEATURE_OFF');
    expect(await count('workspace_edits')).toBe(rows);
    await flip('image_edit', true);
    expect(WorkspaceEditView.parse((await read().expect(200)).body).id).toBe(first.id);
  });

  it.each([
    ['image_outpaint', 'outpaint', { target_aspect: '16:9' }],
    ['image_enhance', 'enhance', { tier: 'basic' }],
    ['image_upscale', 'upscale', { factor: 2 }],
  ] as const)(
    '%s: the route is gone while off and the earlier run is kept',
    async (id, op, body) => {
      const out = await output();
      const make = () => post(`/ai/images/${out}/${op}`, body);
      const first = AiImageRun.parse((await make().expect(202)).body);
      await settleRuns();
      const rows = await count('ai_runs');
      await flip(id, false);
      expect(code((await make().expect(404)).body)).toBe('FEATURE_OFF');
      expect(await count('ai_runs')).toBe(rows);
      await flip(id, true);
      const kept = AiImageRun.parse(
        (await get(`/ai/images/runs/${first.run_id}`).expect(200)).body,
      );
      expect(kept.run_id).toBe(first.run_id);
      await make().expect(202);
    },
  );
});

describe('Tatva AI helper switches', () => {
  it('design_assistant: the conversation is closed while off and returns whole', async () => {
    const scene = ASSISTANT_ROOMS.bedroom_3600();
    const id = (
      await post('/design/projects', { title: 'Room', room_type: scene.room.room_type }).expect(201)
    ).body.id as string;
    const v2 = { 'x-tatva-scene-versions': '1,2' };
    await request(server())
      .put(`/api/v1/design/projects/${id}/scene`)
      .set(bearer(ho.token))
      .set(v2)
      .send({ base_version: 0, scene })
      .expect(200);
    const read = () => get(`/design/projects/${id}/assistant`).set(v2);
    const turn = () =>
      post(`/design/projects/${id}/assistant/turns`, {
        text: 'A calm bedroom',
        client_turn_id: randomUUID(),
      }).set(v2);
    await turn().expect(200);
    const before = AssistantSession.parse((await read().expect(200)).body);
    expect(before.turns.length).toBeGreaterThan(0);
    await flip('design_assistant', false);
    await read().expect(404);
    await turn().expect(404);
    await flip('design_assistant', true);
    expect(AssistantSession.parse((await read().expect(200)).body)).toEqual(before);
  });

  it('plan_ai: plan words are read by the rules only while off', async () => {
    const context = buildDesignContext({
      project_id: null,
      requirements: null,
      locks: [],
      plan: twoRooms(),
    });
    const ask = async () => {
      await settleRuns();
      return PlanInterpretResponse.parse(
        (
          await post('/plans/interpret', {
            text: 'A 3BHK flat, 30 by 40 feet, east facing',
            purpose: 'brief',
            context,
          }).expect(200)
        ).body,
      );
    };
    const status = async () =>
      PlanAiStatus.parse((await get('/plans/ai/status').expect(200)).body).capabilities;
    expect((await ask()).reader).toBe('model');
    const runs = await count('ai_runs');
    await flip('plan_ai', false);
    for (const c of ['plan_brief', 'plan_edit', 'plan_explain'] as const)
      expect((await status())[c]).toEqual({ enabled: false, reason: 'capability_off' });
    expect(await ask()).toMatchObject({ reader: 'rule', fallback: 'switch_off' });
    expect(await count('ai_runs')).toBe(runs);
    await flip('plan_ai', true);
    expect((await status()).plan_brief).toEqual({ enabled: true, reason: 'on' });
    expect((await ask()).reader).toBe('model');
  });

  it('professional_workflows: no drafting while off, the written document stays', async () => {
    const tools = async () =>
      ProToolsStatus.parse(
        (await get(`/conversations/${conversationId}/pro-tools`, pro.token).expect(200)).body,
      ).tools;
    const draft = () =>
      post(
        `/conversations/${conversationId}/pro-tools/client_update/drafts`,
        { notes: 'Frames fixed.' },
        pro.token,
      );
    const doc = ProDocument.parse(
      (
        await post(
          `/conversations/${conversationId}/pro-documents`,
          { tool: 'client_brief' },
          pro.token,
        ).expect(201)
      ).body,
    );
    await draft().expect(202);
    await settleRuns();
    const runs = await count('ai_runs');
    await flip('professional_workflows', false);
    expect(Object.values(await tools()).map((t) => t.enabled)).toEqual([false, false, false]);
    const refused = (await draft().expect(503)).body;
    expect([code(refused), reason(refused)]).toEqual(['AI_DISABLED', 'capability_off']);
    expect(await count('ai_runs')).toBe(runs);
    await flip('professional_workflows', true);
    expect(Object.values(await tools()).map((t) => t.enabled)).toEqual([true, true, true]);
    const kept = ProDocument.parse(
      (await get(`/pro-documents/${doc.id}`, pro.token).expect(200)).body,
    );
    expect(kept.id).toBe(doc.id);
    await draft().expect(202);
  });
});

describe('web_sign_in', () => {
  // The next number under this file's own kit prefix.
  const phone = `99023${'1'.padStart(5, '0')}`;

  it('a signed-in browser is shut out while off and is still signed in after', async () => {
    const member = await webSignIn(h, phone);
    const me = () =>
      request(server()).get('/api/v1/me').set('Cookie', member.cookie).set('Origin', WEB_ORIGIN);
    const open = async () =>
      (await request(server()).get('/api/v1/auth/web/status').expect(200)).body.enabled as boolean;
    const before = (await me().expect(200)).body.id;
    expect(await open()).toBe(true);
    await flip('web_sign_in', false);
    expect(await open()).toBe(false);
    await me().expect(401);
    await request(server())
      .post('/api/v1/auth/web/verify')
      .send({ phone, code: '000000' })
      .expect(404);
    await flip('web_sign_in', true);
    expect(await open()).toBe(true);
    expect((await me().expect(200)).body.id).toBe(before);
  });
});
