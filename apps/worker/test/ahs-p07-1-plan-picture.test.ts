import { createHash, randomUUID } from 'node:crypto';
import { AiRegistry, FakeAdapter, resetFakeFailures } from '@tatva/ai';
import type { ImageEditRequest, ImageResult } from '@tatva/contracts';
import { createTempDatabase } from '@tatva/db/testing';
import { keys, Storage } from '@tatva/storage';
import sharp from 'sharp';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { runAiJob } from '../src/ai/run';

/**
 * AHS-P07.1 (database suite, runs in CI): a picture from a 3D view is one `plan_render` concept on
 * the fake, the render goes as the `base` image with the pinned prompt row's fixed words, and every
 * output carries `checks.source`; a dropped render is kept but marked not delivered.
 */

type TempDb = Awaited<ReturnType<typeof createTempDatabase>>;
let temp: TempDb;
let owner: string;
let inputFile: string;
const storage = new Storage({
  APP_ENV: 'test',
  S3_PROVIDER: 'railway' as const,
  S3_REGION: 'ap-south-1',
  S3_ENDPOINT: process.env.TEST_S3_ENDPOINT ?? 'http://127.0.0.1:9002',
  S3_FORCE_PATH_STYLE: true,
  S3_PRIVATE_BUCKET: 'tatva-test-private',
  S3_MEDIA_BUCKET: 'tatva-test-media',
  S3_ACCESS_KEY_ID: 'tatva-local',
  S3_SECRET_ACCESS_KEY: 'test-only-s3-secret',
});
const log = { info: vi.fn(), warn: vi.fn() };
const deps = (adapter: FakeAdapter = new FakeAdapter()) => ({
  sql: temp.sql,
  storage,
  registry: new AiRegistry([adapter]),
  log,
  sleep: () => Promise.resolve(),
  allowTestHooks: true,
});

async function newRun(
  userId: string,
  capability: string,
  params: Record<string, unknown>,
  inputs: string[],
  promptVersion = 'picture.p1',
) {
  const hash = createHash('sha256').update(randomUUID()).digest('hex');
  const [r] = await temp.sql<{ id: string }[]>`
    INSERT INTO ai_runs (user_id, capability, provider, model_id, region, prompt_version, input_hash,
                         input_file_ids, params, consent_version, data_left_india)
    VALUES (${userId}, ${capability}::ai_capability, 'fake', 'fake-image-1', 'local', ${promptVersion}, ${hash},
            ${`{${inputs.join(',')}}`}::uuid[], ${JSON.stringify(params)}::jsonb, 'ai-processing-0', false)
    RETURNING id`;
  return r!.id;
}

beforeAll(async () => {
  temp = await createTempDatabase();
  await storage.ensureBuckets();
  const [u] = await temp.sql<{ id: string }[]>`
    INSERT INTO users (phone, name, status, active_role)
    VALUES ('+919800007101', 'Kavya', 'active', 'homeowner') RETURNING id`;
  owner = u!.id;
  // A clean snapshot of the 3D plan view (what DS-048 will capture), with a display variant.
  const bytes = await sharp({
    create: { width: 1536, height: 1024, channels: 3, background: '#d8d2c6' },
  })
    .jpeg()
    .toBuffer();
  const id = randomUUID();
  const sha = createHash('sha256').update(bytes).digest('hex');
  await storage.write(keys.variant(id, 'display'), bytes, 'image/jpeg');
  await temp.sql`
    INSERT INTO files (id, owner_user_id, purpose, visibility, storage_key, mime, size_bytes, width, height, sha256,
                       variants, scan_status, moderation_status, exif_stripped, upload_completed_at)
    VALUES (${id}, ${owner}, 'ai_input', 'private', ${keys.variant(id, 'display')}, 'image/jpeg', ${bytes.length},
            1536, 1024, ${sha}, ${JSON.stringify({ display: keys.variant(id, 'display') })}::jsonb, 'clean', 'pending', true, now())`;
  inputFile = id;
});

afterAll(async () => {
  await temp?.drop();
});

beforeEach(() => {
  resetFakeFailures();
  vi.restoreAllMocks();
});

const hex = (c: string) => c.repeat(64);
const source = () => ({
  plan_id: randomUUID(),
  plan_version: 2,
  spec_hashes: [hex('a')],
  camera_hash: hex('c'),
  render_sha256: hex('d'),
  line_ref_sha256: hex('e'),
  width_px: 1536,
  height_px: 1024,
  fov_deg: 45,
});

describe('AHS-P07.1: a picture from a 3D view on J-30', () => {
  it('one concept, the render as base, fixed words, and a complete checks.source', async () => {
    const edit = vi.spyOn(FakeAdapter.prototype, 'editImage');
    const src = source();
    const runId = await newRun(
      owner,
      'plan_render',
      { kind: 'plan_picture', concepts: 3, instruction: 'ignored', source: src },
      [inputFile],
    );
    expect(await runAiJob(deps(), runId)).toMatchObject({ status: 'done' });
    expect(edit).toHaveBeenCalledTimes(1);
    const req = edit.mock.calls[0]![0];
    expect(req.images.map((i) => i.role)).toEqual(['base']);
    expect(req.instruction).toMatch(/^The input image is a plain 3D view of this room/);
    expect(req.instruction).not.toMatch(/ignored/);
    const outs = await temp.sql<{ variant_index: number; checks: unknown }[]>`
      SELECT variant_index, checks FROM ai_run_outputs WHERE run_id = ${runId}`;
    expect(outs).toHaveLength(1);
    const checks =
      typeof outs[0]!.checks === 'string' ? JSON.parse(outs[0]!.checks) : outs[0]!.checks;
    // AHS-P07.3: no camera and no stored version here, so drift is recorded as not scored.
    expect(checks).toEqual({
      source: src,
      render_delivered: true,
      drift: expect.objectContaining({ verdict: 'not_scored', reason: 'reference_mismatch' }),
    });
  });

  it('a guide_dropped note keeps the output and marks the render not delivered', async () => {
    // The fake answers as usual and adds the note an adapter gives when it drops the render.
    class DroppingFake extends FakeAdapter {
      override async editImage(req: ImageEditRequest): Promise<ImageResult> {
        const out = await super.editImage(req);
        return { ...out, notes: [...out.notes, 'guide_dropped'] };
      }
    }
    const runId = await newRun(owner, 'plan_render', { kind: 'plan_picture', source: source() }, [
      inputFile,
    ]);
    expect(await runAiJob(deps(new DroppingFake()), runId)).toMatchObject({ status: 'done' });
    const [out] = await temp.sql<{ checks: unknown }[]>`
      SELECT checks FROM ai_run_outputs WHERE run_id = ${runId}`;
    const checks = typeof out!.checks === 'string' ? JSON.parse(out!.checks) : out!.checks;
    expect(checks.render_delivered).toBe(false);
    expect(checks.drift).toMatchObject({ verdict: 'not_scored', reason: 'render_not_delivered' });
  });

  it('a picture run without a complete source fails before any call', async () => {
    const edit = vi.spyOn(FakeAdapter.prototype, 'editImage');
    const { camera_hash: _drop, ...partial } = source();
    const runId = await newRun(owner, 'plan_render', { kind: 'plan_picture', source: partial }, [
      inputFile,
    ]);
    expect(await runAiJob(deps(), runId)).toMatchObject({ status: 'failed' });
    expect(edit).not.toHaveBeenCalled();
  });
});

describe('AHS-P07.2: the compiled words of a picture run (picture.p2)', () => {
  const words =
    'This is a kitchen in an Indian home. In the middle, a kitchen run of three base cabinets, ' +
    'about one point eight metres long.';
  const params = (over: Record<string, unknown> = {}) => ({
    kind: 'plan_picture',
    source: source(),
    prompt_compiler_version: 'pic-prompt@1',
    picture_prompt: words,
    facts: ['room:room1', 'run:k_base', 'size:k_base:length'],
    ...over,
  });

  it("sends picture.p2's fixed words first, then the compiled words", async () => {
    const edit = vi.spyOn(FakeAdapter.prototype, 'editImage');
    const runId = await newRun(owner, 'plan_render', params(), [inputFile], 'picture.p2');
    expect(await runAiJob(deps(), runId)).toMatchObject({ status: 'done' });
    const [row] = await temp.sql<{ template: string }[]>`
      SELECT template FROM ai_prompts WHERE capability = 'plan_render' AND version = 'picture.p2'`;
    expect(edit.mock.calls[0]![0].instruction).toBe(`${row!.template.trim()} ${words}`);
  });

  it('a run naming another compiler fails before any call', async () => {
    const edit = vi.spyOn(FakeAdapter.prototype, 'editImage');
    const runId = await newRun(
      owner,
      'plan_render',
      params({ prompt_compiler_version: 'pic-prompt@0' }),
      [inputFile],
      'picture.p2',
    );
    expect(await runAiJob(deps(), runId)).toMatchObject({ status: 'failed' });
    expect(edit).not.toHaveBeenCalled();
  });

  it('compiled words with a measurement are blocked before any call', async () => {
    const edit = vi.spyOn(FakeAdapter.prototype, 'editImage');
    const runId = await newRun(
      owner,
      'plan_render',
      params({ picture_prompt: 'A table 2 m long.' }),
      [inputFile],
      'picture.p2',
    );
    expect(await runAiJob(deps(), runId)).toMatchObject({ status: 'blocked_policy' });
    expect(edit).not.toHaveBeenCalled();
  });

  it('a picture.p1 run ignores any compiled words', async () => {
    const edit = vi.spyOn(FakeAdapter.prototype, 'editImage');
    const runId = await newRun(owner, 'plan_render', params(), [inputFile]);
    expect(await runAiJob(deps(), runId)).toMatchObject({ status: 'done' });
    expect(edit.mock.calls[0]![0].instruction).not.toContain('kitchen run');
  });
});
