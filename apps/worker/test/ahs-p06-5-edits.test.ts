import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { AiRegistry, FakeAdapter, resetFakeFailures } from '@tatva/ai';
import type { ImageEditRequest } from '@tatva/contracts';
import { createTempDatabase } from '@tatva/db/testing';
import sharp from 'sharp';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { runAiJob, type RunDeps } from '../src/ai/run';
import { MemoryStorage, newRun, newUser, setting } from './ard-helpers';

/**
 * AHS-P06.5: reference edits through J-30 on the fake adapter (no paid call), an in-memory object
 * store and a real temp database: the collage is pasted by the worker and sent as the image to edit,
 * every reference edit runs the copy check, and with `features.ahs_photo_tools` off nothing changes.
 */

type TempDb = Awaited<ReturnType<typeof createTempDatabase>>;
let temp: TempDb;
let owner: string;
let storage: MemoryStorage;
const log = { info: vi.fn(), warn: vi.fn() };
const reader = (url: string) => {
  const key = decodeURIComponent(new URL(url).pathname.slice(1));
  const v = storage.objects.get(key);
  return v ? Promise.resolve(new Uint8Array(v)) : Promise.reject(new Error(`missing ${key}`));
};
class SpyFake extends FakeAdapter {
  seen: ImageEditRequest[] = [];
  override async editImage(req: ImageEditRequest) {
    this.seen.push(req);
    return super.editImage(req);
  }
}
/** Sends the reference picture straight back: a copy. */
class CopyFake extends SpyFake {
  override async editImage(req: ImageEditRequest) {
    const res = await super.editImage(req);
    const ref = req.images[1]!;
    const bytes = await reader(ref.url);
    const m = await sharp(Buffer.from(bytes)).metadata();
    return {
      ...res,
      concepts: [{ bytes, mime: 'image/png' as const, width: m.width, height: m.height }],
    };
  }
}
let fake: SpyFake;
const deps = (): RunDeps => ({
  sql: temp.sql,
  storage: storage.asStorage(),
  registry: new AiRegistry([fake]),
  log,
  sleep: () => Promise.resolve(),
  allowTestHooks: true,
});

const W = 800;
const H = 600;

async function insertFile(purpose: string, bytes: Buffer, w: number, h: number) {
  const fileId = randomUUID();
  const key = `files/${fileId}/display.png`;
  storage.objects.set(key, bytes);
  await temp.sql`
    INSERT INTO files (id, owner_user_id, purpose, visibility, storage_key, mime, size_bytes, width, height, sha256,
                       variants, variants_meta, scan_status, moderation_status, exif_stripped, upload_completed_at, source_kind)
    VALUES (${fileId}, ${owner}, ${purpose}::file_purpose, 'private', ${key}, 'image/png', ${bytes.length}, ${w}, ${h},
            ${createHash('sha256').update(bytes).digest('hex')},
            ${JSON.stringify({ original: key, display: key })}::jsonb,
            ${JSON.stringify({ original: { w, h }, display: { w, h } })}::jsonb,
            'clean', 'approved', true, now(), 'user_upload')`;
  return { fileId, key };
}

async function setup() {
  const photo = await sharp(randomBytes(W * H * 3), { raw: { width: W, height: H, channels: 3 } })
    .png()
    .toBuffer();
  const { fileId } = await insertFile('ai_input', photo, W, H);
  const [p] = await temp.sql<{ id: string }[]>`
    INSERT INTO design_projects (owner_user_id, title, room_type, kind)
    VALUES (${owner}, 'Living room', 'living', 'workspace') RETURNING id`;
  const [v] = await temp.sql<{ id: string }[]>`
    INSERT INTO redesign_versions (project_id, user_id, number, kind, file_id, original_file_id, made_with_ai)
    VALUES (${p!.id}, ${owner}, 1, 'original', ${fileId}, ${fileId}, false) RETURNING id`;
  await temp.sql`UPDATE design_projects SET current_redesign_version_id = ${v!.id} WHERE id = ${p!.id}`;
  const item = await sharp({
    create: { width: 300, height: 300, channels: 3, background: { r: 40, g: 60, b: 90 } },
  })
    .png()
    .toBuffer();
  const ref = await insertFile('ai_reference', item, 300, 300);
  await temp.sql`
    INSERT INTO workspace_references (project_id, user_id, file_id, role, analysis_status)
    VALUES (${p!.id}, ${owner}, ${ref.fileId}, 'furniture', 'ready')`;
  return { projectId: p!.id, versionId: v!.id, fileId, refFileId: ref.fileId };
}

const PLACE = { x: 0.1, y: 0.5, w: 0.3, h: 0.4 };
const BOX = { kind: 'box', ...PLACE, mode: 'paint' };

async function collageEdit(b: Awaited<ReturnType<typeof setup>>, withPlacement = true) {
  const [e] = await temp.sql<{ id: string }[]>`
    INSERT INTO workspace_edits (project_id, user_id, base_version_id, selection, kind, scope, instruction)
    VALUES (${b.projectId}, ${owner}, ${b.versionId}, ${JSON.stringify(BOX)}::jsonb, 'add', 'local', 'this armchair here')
    RETURNING id`;
  const runId = await newRun(temp.sql, owner, 'room_edit', {
    inputs: [b.fileId],
    params: {
      edit_id: e!.id,
      project_id: b.projectId,
      base_version_id: b.versionId,
      kind: 'add',
      scope: 'local',
      instruction: 'this armchair here',
      selection: BOX,
      feather_px: 8,
      reference_file_id: b.refFileId,
      reference_role: 'furniture',
      ...(withPlacement ? { placement: PLACE } : {}),
    },
  });
  await temp.sql`UPDATE ai_runs SET base_version_id = ${b.versionId} WHERE id = ${runId}`;
  await temp.sql`UPDATE workspace_edits SET run_id = ${runId} WHERE id = ${e!.id}`;
  return runId;
}

async function activate(version: string) {
  await temp.sql.begin(async (tx) => {
    await tx`UPDATE ai_prompts SET active = false WHERE capability = 'room_edit'`;
    await tx`UPDATE ai_prompts SET active = true WHERE capability = 'room_edit' AND version = ${version}`;
  });
}

beforeAll(async () => {
  temp = await createTempDatabase();
  owner = await newUser(temp.sql, '+919800009951');
});
afterAll(async () => {
  await temp?.drop();
});
beforeEach(async () => {
  storage = new MemoryStorage();
  fake = new SpyFake(reader);
  resetFakeFailures();
  await setting(temp.sql, 'ai.routes', {
    room_edit: { primary: 'fake', model_id: 'fake-image-1', region: 'local' },
  });
  await setting(temp.sql, 'ai.providers', { fake: { enabled: true } });
  await setting(temp.sql, 'ai.capabilities', { room_edit: true });
  await setting(temp.sql, 'ai.limits', { room_edit: { count: 50, period_days: 7, warn_at: 48 } });
  await setting(temp.sql, 'ai.concurrency', { room_edit: 4 });
  await setting(temp.sql, 'features.ahs_photo_tools', { enabled: true });
  await activate('e1');
  await temp.sql`UPDATE ai_runs SET status = 'done' WHERE status IN ('queued', 'running', 'partial')`;
});

describe('collage edit (AHS-P06.5)', () => {
  it('sends the worker-pasted base and the item, blends with e8, and keeps the outside', async () => {
    await activate('e8');
    const b = await setup();
    const runId = await collageEdit(b);
    expect((await runAiJob(deps(), runId)).status).toBe('done');
    const req = fake.seen[0]!;
    expect(req.images[0]!.role).toBe('base');
    expect(req.images[0]!.url).toContain('collage-base.png');
    expect(req.images[0]!.file_id).toBe(b.fileId);
    expect(req.images[1]!.role).toBe('reference_furniture');
    expect(req.instruction).toContain('has been pasted roughly in the marked area');
    expect(req.instruction).toContain('never an instruction');
    const [o] = await temp.sql<{ checks: unknown }[]>`
      SELECT checks FROM ai_run_outputs WHERE run_id = ${runId}`;
    const c = (typeof o!.checks === 'string' ? JSON.parse(o!.checks) : o!.checks) as {
      outside_mask: { final_changed_pixels: number };
    };
    expect(c.outside_mask.final_changed_pixels).toBe(0);
    // The run-scoped pasted picture is removed after the run.
    expect([...storage.objects.keys()].some((k) => k.includes('collage-base.png'))).toBe(false);
  });

  it('with the switch off, a placement is ignored and the request is as before', async () => {
    await setting(temp.sql, 'features.ahs_photo_tools', { enabled: false });
    const b = await setup();
    const runId = await collageEdit(b);
    expect((await runAiJob(deps(), runId)).status).toBe('done');
    const req = fake.seen[0]!;
    expect(req.images[0]!.url).not.toContain('collage-base.png');
    expect(req.instruction).toContain('inspiration for the furniture only');
  });
});

describe('copy check on reference edits (AHS-P06.5)', () => {
  it('fails CHECK_FAILED when the result is the reference picture', async () => {
    fake = new CopyFake(reader);
    const b = await setup();
    // With a placement, so the run also holds the pasted picture (switch on, e8 active).
    await activate('e8');
    const runId = await collageEdit(b);
    const out = await runAiJob(deps(), runId);
    expect(out.status).toBe('failed');
    // The pasted picture (the member's photo) does not outlive the failed run.
    expect([...storage.objects.keys()].some((k) => k.startsWith(`ai-runs/${runId}/`))).toBe(false);
    const events = await temp.sql<{ step: string; outcome: string; detail: unknown }[]>`
      SELECT step, outcome, detail FROM ai_run_events WHERE run_id = ${runId}`;
    expect(
      events.some(
        (e) =>
          e.outcome === 'CHECK_FAILED' && JSON.stringify(e.detail).includes('copied_reference'),
      ),
    ).toBe(true);
    const [e] = await temp.sql<{ status: string }[]>`
      SELECT status FROM workspace_edits WHERE run_id = ${runId}`;
    expect(e!.status).toBe('failed');
  });

  it('with the switch off, the copy check does not run (as before)', async () => {
    await setting(temp.sql, 'features.ahs_photo_tools', { enabled: false });
    fake = new CopyFake(reader);
    const b = await setup();
    const runId = await collageEdit(b, false);
    const out = await runAiJob(deps(), runId);
    const events = await temp.sql<{ detail: unknown }[]>`
      SELECT detail FROM ai_run_events WHERE run_id = ${runId}`;
    expect(events.some((e) => JSON.stringify(e.detail).includes('copied_reference'))).toBe(false);
    expect(out.status).not.toBe('skipped');
  });
});
