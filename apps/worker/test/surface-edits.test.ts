import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { AiRegistry, FakeAdapter, resetFakeFailures } from '@tatva/ai';
import {
  surfaceSteps,
  type ImageEditRequest,
  type SurfaceEditsRequest,
  surfaceUsesLine,
} from '@tatva/contracts';
import { createTempDatabase } from '@tatva/db/testing';
import sharp from 'sharp';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { runAiJob, type RunDeps } from '../src/ai/run';
import { rgbOf } from '../src/media/composite';
import { MemoryStorage, newRun, newUser, setting } from './ard-helpers';

/** AI-06: "Surfaces and light" through J-30 on the fake adapter. The money rules come first. */

type TempDb = Awaited<ReturnType<typeof createTempDatabase>>;
let temp: TempDb;
let owner: string;
let storage: MemoryStorage;
let fake: SpyFake;

const reader = (url: string) => {
  const v = storage.objects.get(decodeURIComponent(new URL(url).pathname.slice(1)));
  return v ? Promise.resolve(new Uint8Array(v)) : Promise.reject(new Error('missing'));
};
class SpyFake extends FakeAdapter {
  seen: ImageEditRequest[] = [];
  failFrom = Infinity;
  failWith: Error | null = null;
  override async editImage(req: ImageEditRequest) {
    this.seen.push(req);
    if (this.seen.length >= this.failFrom && this.failWith) throw this.failWith;
    return super.editImage(req);
  }
}
const deps = (): RunDeps => ({
  sql: temp.sql,
  storage: storage.asStorage(),
  registry: new AiRegistry([fake]),
  log: { info: vi.fn(), warn: vi.fn() },
  sleep: () => Promise.resolve(),
  allowTestHooks: true,
});

const W = 400;
const H = 300;
const box = (x: number, y: number, w: number, h: number) =>
  ({ kind: 'box', x, y, w, h, mode: 'paint' }) as const;

async function photo() {
  const fileId = randomUUID();
  const key = `files/${fileId}/original.png`;
  const png = await sharp(randomBytes(W * H * 3), { raw: { width: W, height: H, channels: 3 } })
    .png()
    .toBuffer();
  storage.objects.set(key, png);
  await temp.sql`
    INSERT INTO files (id, owner_user_id, purpose, visibility, storage_key, mime, size_bytes, width, height, sha256,
                       variants, variants_meta, scan_status, moderation_status, exif_stripped, upload_completed_at, source_kind)
    VALUES (${fileId}, ${owner}, 'ai_input', 'private', ${key}, 'image/png', ${png.length}, ${W}, ${H},
            ${createHash('sha256').update(png).digest('hex')},
            ${JSON.stringify({ original: key, display: key })}::jsonb,
            ${JSON.stringify({ original: { w: W, h: H }, display: { w: W, h: H } })}::jsonb,
            'clean', 'approved', true, now(), 'user_upload')`;
  const [p] = await temp.sql<{ id: string }[]>`
    INSERT INTO design_projects (owner_user_id, title, room_type, kind)
    VALUES (${owner}, 'Living room', 'living', 'workspace') RETURNING id`;
  const [v] = await temp.sql<{ id: string }[]>`
    INSERT INTO redesign_versions (project_id, user_id, number, kind, file_id, original_file_id, made_with_ai)
    VALUES (${p!.id}, ${owner}, 1, 'original', ${fileId}, ${fileId}, false) RETURNING id`;
  await temp.sql`UPDATE design_projects SET current_redesign_version_id = ${v!.id} WHERE id = ${p!.id}`;
  return { projectId: p!.id, versionId: v!.id, fileId, png };
}

const WALLS = { label: 'walls', colour_hex: '#1e5a46', selection: box(0.1, 0.1, 0.4, 0.3) };
const FLOOR = { label: 'floor', floor: 'wood', selection: box(0.1, 0.7, 0.8, 0.25) };
const LIGHT = { time_of_day: 'evening', fixtures: 'auto' };

async function surfaceRun(
  base: Awaited<ReturnType<typeof photo>>,
  surfaces: unknown[],
  light?: unknown,
) {
  const body = {
    base_version_id: base.versionId,
    surfaces,
    ...(light ? { light } : {}),
    nonce: randomUUID(),
    confirmed_uses: surfaces.length + (light ? 1 : 0),
  } as unknown as SurfaceEditsRequest;
  const steps = surfaceSteps(
    body,
    (s) => ({ selection: s.selection!, label: null }),
    () => null,
  );
  const [e] = await temp.sql<{ id: string }[]>`
    INSERT INTO workspace_edits (project_id, user_id, base_version_id, selection, kind, scope, instruction)
    VALUES (${base.projectId}, ${owner}, ${base.versionId}, '{}'::jsonb, ${steps[0]!.kind},
            ${light ? 'whole' : 'local'}, 'surfaces') RETURNING id`;
  const runId = await newRun(temp.sql, owner, 'room_edit', {
    inputs: [base.fileId],
    params: {
      edit_id: e!.id,
      project_id: base.projectId,
      surface_steps: steps,
      concepts: steps.length,
      feather_px: 4,
    },
  });
  await temp.sql`UPDATE ai_runs SET prompt_version = 'e1', base_version_id = ${base.versionId} WHERE id = ${runId}`;
  await temp.sql`UPDATE workspace_edits SET run_id = ${runId} WHERE id = ${e!.id}`;
  return { editId: e!.id, runId };
}

const usage = async () => {
  const [u] = await temp.sql<{ n: number }[]>`
    SELECT coalesce(sum(count), 0)::int AS n FROM ai_usage WHERE user_id = ${owner} AND capability = 'room_edit'`;
  return Number(u!.n);
};
const current = async (projectId: string) => {
  const [p] = await temp.sql<{ v: string }[]>`
    SELECT current_redesign_version_id AS v FROM design_projects WHERE id = ${projectId}`;
  return p!.v;
};
const versions = async (projectId: string) => {
  const [r] = await temp.sql<{ n: number }[]>`
    SELECT count(*)::int AS n FROM redesign_versions WHERE project_id = ${projectId}`;
  return Number(r!.n);
};
const result = async (runId: string) => {
  const [o] = await temp.sql<{ checks: unknown; key: string }[]>`
    SELECT o.checks, f.storage_key AS key FROM ai_run_outputs o JOIN files f ON f.id = o.master_file_id
     WHERE o.run_id = ${runId}`;
  return {
    checks: (typeof o!.checks === 'string' ? JSON.parse(o!.checks) : o!.checks) as {
      surface_colour?: { surface: string; delta_e: number; close: boolean; measured_hex: string }[];
    },
    bytes: storage.objects.get(o!.key)!,
  };
};

beforeAll(async () => {
  temp = await createTempDatabase();
  owner = await newUser(temp.sql, '+919800009907');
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
  await setting(temp.sql, 'ai.limits', { room_edit: { count: 500, period_days: 7, warn_at: 480 } });
  await setting(temp.sql, 'ai.concurrency', { room_edit: 4 });
  await temp.sql`UPDATE ai_runs SET status = 'done' WHERE status IN ('queued', 'running', 'partial')`;
});

// AI-08 AC-8: the edit cost line said before a press against the uses the run actually counted.
describe('AI-08 AC-8: the edit cost line is what a run uses', () => {
  it.each([1, 2, 3, 1, 2, 3, 1, 2, 3, 2].map((changes, i) => [i + 1, changes]))(
    'run %i of 10, %i changes',
    async (_n, changes) => {
      const said = Number(/uses (\d+) edit/.exec(surfaceUsesLine(changes))![1]);
      const base = await photo();
      const { runId } = await surfaceRun(
        base,
        [WALLS, FLOOR].slice(0, Math.min(changes, 2)),
        changes === 3 ? LIGHT : undefined,
      );
      const before = await usage();
      expect((await runAiJob(deps(), runId)).status).toBe('done');
      expect((await usage()) - before).toBe(said);
    },
  );
});

describe('AI-06 surface edits: money', () => {
  it('three changes are three calls, three uses and one new picture', async () => {
    const base = await photo();
    const { runId, editId } = await surfaceRun(base, [WALLS, FLOOR], LIGHT);
    const before = await usage();
    expect((await runAiJob(deps(), runId)).status).toBe('done');
    expect(fake.seen).toHaveLength(3);
    expect(await usage()).toBe(before + 3);
    expect(await versions(base.projectId)).toBe(2);
    const [e] = await temp.sql<{ status: string }[]>`
      SELECT status FROM workspace_edits WHERE id = ${editId}`;
    expect(e!.status).toBe('done');
    // Each step starts from the picture the one before made.
    expect(new Set(fake.seen.map((r) => r.images[0]!.sha256)).size).toBe(3);
  });

  it('a failure on the third change gives every use back and stores no picture', async () => {
    const base = await photo();
    const { runId } = await surfaceRun(base, [WALLS, FLOOR], LIGHT);
    fake.failFrom = 3;
    fake.failWith = new Error('boom');
    const before = await usage();
    expect((await runAiJob(deps(), runId)).status).toBe('failed');
    expect(await usage()).toBe(before);
    expect(await versions(base.projectId)).toBe(1);
    expect(await current(base.projectId)).toBe(base.versionId);
    expect([...storage.objects.keys()].filter((k) => k.startsWith('ai-runs/'))).toEqual([]);
  });

  // AI-06 AC-7: ten applies that work use exactly 3 each; ten that fail use nothing.
  it.each(Array.from({ length: 10 }, (_, i) => i + 1))(
    'uses exactly 3 on success and 0 on failure (trial %i of 10)',
    async (n) => {
      const wall = { ...WALLS, selection: box(0.05 + n * 0.02, 0.1, 0.4, 0.3) };
      const ok = await photo();
      const before = await usage();
      expect(
        (await runAiJob(deps(), (await surfaceRun(ok, [wall, FLOOR], LIGHT)).runId)).status,
      ).toBe('done');
      expect(await usage()).toBe(before + 3);
      const bad = await photo();
      fake.seen = [];
      fake.failFrom = 1 + (n % 3);
      fake.failWith = new Error(`fixture failure ${n}`);
      expect(
        (await runAiJob(deps(), (await surfaceRun(bad, [wall, FLOOR], LIGHT)).runId)).status,
      ).toBe('failed');
      expect(await usage()).toBe(before + 3);
      expect(await versions(bad.projectId)).toBe(1);
    },
  );

  it('a run started again after a crash does not ask for a finished step twice', async () => {
    const base = await photo();
    const { runId } = await surfaceRun(base, [WALLS, FLOOR]);
    const kept = await sharp({
      create: { width: W, height: H, channels: 3, background: '#1e5a46' },
    })
      .png()
      .toBuffer();
    storage.objects.set(`ai-runs/${runId}/surface-1.png`, kept);
    const before = await usage();
    expect((await runAiJob(deps(), runId)).status).toBe('done');
    expect(fake.seen).toHaveLength(1);
    expect(await usage()).toBe(before + 2);
  });

  it('running a finished run again calls nothing and counts nothing', async () => {
    const base = await photo();
    const { runId } = await surfaceRun(base, [WALLS]);
    await runAiJob(deps(), runId);
    const before = await usage();
    await runAiJob(deps(), runId);
    expect(fake.seen).toHaveLength(1);
    expect(await usage()).toBe(before);
  });
});

describe('AI-06 surface edits: the picture', () => {
  it('is a preview: the current picture does not move', async () => {
    const base = await photo();
    const { runId } = await surfaceRun(base, [WALLS]);
    await runAiJob(deps(), runId);
    expect(await current(base.projectId)).toBe(base.versionId);
  });

  it('paints only inside the marked wall and measures the chosen colour as close', async () => {
    const base = await photo();
    const { runId } = await surfaceRun(base, [WALLS]);
    await runAiJob(deps(), runId);
    const { checks, bytes } = await result(runId);
    expect(checks.surface_colour).toHaveLength(1);
    expect(checks.surface_colour![0]).toMatchObject({ surface: 'walls', close: true });
    expect(checks.surface_colour![0]!.delta_e).toBeLessThan(1);
    const a = await rgbOf(base.png);
    const b = await rgbOf(bytes);
    let outside = 0;
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        if (x >= 39 && x <= 201 && y >= 29 && y <= 121) continue;
        const i = (y * W + x) * 3;
        if (a.data[i] !== b.data[i] || a.data[i + 1] !== b.data[i + 1]) outside++;
      }
    expect(outside).toBe(0);
  });

  it('a colour that comes out wrong is reported and never asked for again', async () => {
    const base = await photo();
    // The fake paints the colour it is asked for; here the provider paints another one.
    class Wrong extends SpyFake {
      override editImage(req: ImageEditRequest) {
        return super.editImage({
          ...req,
          instruction: req.instruction.replace('#1e5a46', '#d02020'),
        });
      }
    }
    fake = new Wrong(reader);
    const { runId } = await surfaceRun(base, [WALLS]);
    expect((await runAiJob(deps(), runId)).status).toBe('done');
    const { checks } = await result(runId);
    expect(checks.surface_colour![0]).toMatchObject({ close: false, measured_hex: '#d02020' });
    expect(fake.seen).toHaveLength(1);
  });
});
