import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { AiRegistry, FakeAdapter, resetFakeFailures } from '@tatva/ai';
import { ReferenceAnalysis, type ImageEditRequest } from '@tatva/contracts';
import { createTempDatabase } from '@tatva/db/testing';
import sharp from 'sharp';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  copiedReference,
  DEFAULT_REFERENCE_COPY_HAMMING,
  perceptualHash,
} from '../src/ai/output-checks';
import { runAiJob, type RunDeps } from '../src/ai/run';
import { MemoryStorage, newFile, newRun, newUser, setting } from './ard-helpers';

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

/**
 * AI-07 FR-6 is about designs made from a reference, so this goes through generation (the same
 * harness, `room_redesign`), where the adapter answers with the member's reference barely changed.
 */
type Sharp = ReturnType<typeof sharp>;
const NEAR_COPIES: [string, (s: Sharp) => Sharp][] = [
  ['saved again as a low quality JPEG', (s) => s.jpeg({ quality: 40 })],
  ['made smaller', (s) => s.resize(720, 540)],
  ['made larger', (s) => s.resize(1000, 750)],
  [
    'two per cent cut off each edge',
    (s) => s.extract({ left: 16, top: 12, width: 768, height: 576 }),
  ],
  ['brighter', (s) => s.modulate({ brightness: 1.08 })],
  ['richer colour', (s) => s.modulate({ saturation: 1.3 })],
  ['softened', (s) => s.blur(1.5)],
  ['sharpened', (s) => s.sharpen()],
  ['black and white', (s) => s.grayscale()],
  ['tinted warm', (s) => s.tint({ r: 255, g: 235, b: 210 })],
];

class NearCopyFake extends FakeAdapter {
  change: ((s: Sharp) => Sharp) | null = null;
  /** The file id of the reference to copy; without it, the colour reference. */
  copyOf: string | null = null;
  sent: string[] = [];
  copy: Buffer | null = null;
  usedDuringCall = -1;
  override async editImage(req: ImageEditRequest) {
    this.usedDuringCall = await designsUsed();
    const res = await super.editImage(req);
    this.sent = req.images.flatMap((i) => (i.file_id ? [i.file_id] : []));
    if (!this.change) return res;
    const source = this.copyOf
      ? storage.objects.get(`files/${this.copyOf}/display.jpg`)!
      : await reader(req.images.find((i) => i.role === 'reference_colour')!.url);
    const bytes = await this.change(sharp(Buffer.from(source))).toBuffer();
    this.copy = bytes;
    const m = await sharp(bytes).metadata();
    const mime = m.format === 'jpeg' ? ('image/jpeg' as const) : ('image/png' as const);
    return { ...res, concepts: [{ bytes, mime, width: m.width, height: m.height }] };
  }
}

async function designsUsed() {
  const [u] = await temp.sql<{ n: number }[]>`
    SELECT coalesce(sum(count), 0)::int AS n FROM ai_usage
     WHERE user_id = ${owner} AND capability = 'room_redesign'`;
  return u!.n;
}

async function picture(purpose: string, fill: string) {
  const id = await newFile(temp.sql, owner, purpose);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600">
    <rect width="800" height="600" fill="${fill}"/><circle cx="200" cy="200" r="120" fill="#223344"/>
    <rect x="450" y="300" width="250" height="200" fill="#aa7744"/></svg>`;
  storage.objects.set(`files/${id}/display.jpg`, await sharp(Buffer.from(svg)).jpeg().toBuffer());
  return id;
}

type Ref = { role: 'colour' | 'material' | 'furniture'; file: string };

/** A one-picture design from the member's room; by default one colour reference, sent as a picture. */
async function fromReference(given?: Ref[]) {
  const input = await newFile(temp.sql, owner);
  const noise = await sharp(randomBytes(W * H * 3), { raw: { width: W, height: H, channels: 3 } })
    .jpeg()
    .toBuffer();
  storage.objects.set(`files/${input}/display.jpg`, noise);
  const refs = given ?? [
    { role: 'colour' as const, file: await picture('ai_reference', '#e0d6c4') },
  ];
  const [p] = await temp.sql<{ id: string }[]>`
    INSERT INTO design_projects (owner_user_id, title, room_type, kind)
    VALUES (${owner}, 'Living room', 'living', 'workspace') RETURNING id`;
  const analysis = ReferenceAnalysis.parse({
    palette: ['#c8a27a', '#8b5a2b', '#efe6d8'],
    materials: ['teak'],
    furniture: ['sofa'],
    lighting: ['warm-lamps'],
    style_words: ['warm'],
    style_match: 'japandi',
    composition: { view: 'wide', height: 'eye_level' },
    mood: ['cosy'],
    contains_people: false,
    contains_text: false,
    contains_logo_or_brand: false,
    refusal: null,
    notes: [],
    flags: { injection_suspected: false },
  });
  const rows: (Ref & { id: string })[] = [];
  for (const r of refs) {
    const [row] = await temp.sql<{ id: string }[]>`
      INSERT INTO workspace_references (project_id, user_id, file_id, role, analysis_status, analysis)
      VALUES (${p!.id}, ${owner}, ${r.file}, ${r.role}, 'ready', ${JSON.stringify(analysis)}::jsonb)
      RETURNING id`;
    rows.push({ ...r, id: row!.id });
  }
  const runId = await newRun(temp.sql, owner, 'room_redesign', {
    inputs: [input],
    params: {
      compiler_version: 4,
      workspace: true,
      project_id: p!.id,
      nonce: 'b'.repeat(64),
      concepts: 1,
      controls: {
        room_type: 'living',
        style_id: null,
        preservation: 'strict',
        prompt_text: '',
        lighting: { time_of_day: 'auto', fixtures: 'auto' },
        colour_mood: 'auto',
        furnishing: 'auto',
        plants: 'auto',
        accessories: 'auto',
        materials: { floor: null, walls: null },
        camera: { mode: 'auto' },
        concepts: 1,
        seed: null,
        references: rows.map((r) => ({
          reference_id: r.id,
          role: r.role,
          file_id: r.file,
          analysis,
          as_image: true,
        })),
      },
      member_references: rows.map((r) => ({ file_id: r.file, role: r.role })),
    },
  });
  await temp.sql`UPDATE ai_runs SET prompt_version = 'c4' WHERE id = ${runId}`;
  return runId;
}

describe('a near copy of a reference is never shown (AI-07 AC-2)', () => {
  beforeEach(async () => {
    await setting(temp.sql, 'ai.routes', {
      room_redesign: { primary: 'fake', model_id: 'fake-image-1', region: 'local' },
      design_spec: { primary: 'fake', model_id: 'fake-text-1', region: 'local' },
    });
    await setting(temp.sql, 'ai.capabilities', { room_redesign: true, design_spec: true });
    await setting(temp.sql, 'ai.limits', {
      room_redesign: { count: 50, period_days: 7, warn_at: 48 },
    });
    await setting(temp.sql, 'ai.concurrency', { room_redesign: 4 });
  });

  const run = async (near: NearCopyFake, id: string) =>
    runAiJob({ ...deps(), registry: new AiRegistry([near]) }, id);
  const stored = async (id: string) =>
    (
      await temp.sql<{ n: number }[]>`
        SELECT count(*)::int AS n FROM ai_run_outputs WHERE run_id = ${id}`
    )[0]!.n;

  it('an original picture from the same reference is shown and counted (the control)', async () => {
    const id = await fromReference();
    const before = await designsUsed();
    expect((await run(new NearCopyFake(), id)).status).toBe('done');
    expect(await stored(id)).toBe(1);
    expect(await designsUsed()).toBe(before + 1);
  });

  it('ten of ten near copies are not stored and give the use back (AI-07 AC-2)', async () => {
    expect(NEAR_COPIES).toHaveLength(10);
    for (const [what, change] of NEAR_COPIES) {
      const near = new NearCopyFake();
      near.change = change;
      const id = await fromReference();
      const before = await designsUsed();
      const out = await run(near, id);
      expect(out, what).toMatchObject({ status: 'failed', error_code: 'CHECK_FAILED' });
      const [e] = await temp.sql<{ detail: unknown }[]>`
        SELECT detail FROM ai_run_events WHERE run_id = ${id} AND step = 'check:1'`;
      const detail = (typeof e!.detail === 'string' ? JSON.parse(e!.detail) : e!.detail) as {
        checks: Record<string, boolean>;
      };
      // Every other check passed: only the copy check stands between this picture and the member.
      expect(detail.checks, what).toEqual({
        size: true,
        aspect: true,
        blank: true,
        unchanged: true,
        copied_reference: true,
      });
      expect(await stored(id), what).toBe(0);
      expect(near.usedDuringCall, what).toBe(before + 1);
      expect(await designsUsed(), what).toBe(before);
      const [r] = await temp.sql<{ progress: unknown }[]>`
        SELECT progress FROM ai_runs WHERE id = ${id}`;
      const progress = typeof r!.progress === 'string' ? JSON.parse(r!.progress) : r!.progress;
      expect(progress, what).toMatchObject({ use_returned: true });
    }
  });

  const distance = async (a: string, b: string) => {
    const hash = (id: string) => perceptualHash(storage.objects.get(`files/${id}/display.jpg`)!);
    const bits = BigInt.asUintN(64, (await hash(a)) ^ (await hash(b)));
    return bits.toString(2).replaceAll('0', '').length;
  };

  /** Three references that look nothing alike, so a copy of one is no copy of another. */
  async function threeReferences(): Promise<Ref[]> {
    const layouts: [Ref['role'], string][] = [
      ['colour', '<circle cx="200" cy="200" r="150" fill="#223344"/>'],
      [
        'material',
        '<rect x="420" y="80" width="260" height="170" fill="#1b4d3e"/><circle cx="230" cy="440" r="120" fill="#6b4f3a"/>',
      ],
      [
        'furniture',
        '<path d="M0 600 L800 600 L800 80 Z" fill="#5a1f1f"/><rect x="60" y="60" width="180" height="120" fill="#101010"/>',
      ],
    ];
    const refs: Ref[] = [];
    for (const [role, shapes] of layouts) {
      const file = await newFile(temp.sql, owner, 'ai_reference');
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600">
        <rect width="800" height="600" fill="#e0d6c4"/>${shapes}</svg>`;
      storage.objects.set(
        `files/${file}/display.jpg`,
        await sharp(Buffer.from(svg)).jpeg().toBuffer(),
      );
      refs.push({ role, file });
    }
    for (const [a, b] of [
      [0, 1],
      [0, 2],
      [1, 2],
    ] as const) {
      expect(await distance(refs[a]!.file, refs[b]!.file)).toBeGreaterThanOrEqual(
        DEFAULT_REFERENCE_COPY_HAMMING,
      );
    }
    return refs;
  }

  const expectNotShown = async (near: NearCopyFake, id: string, what: string) => {
    const before = await designsUsed();
    expect(await run(near, id), what).toMatchObject({
      status: 'failed',
      error_code: 'CHECK_FAILED',
    });
    const [e] = await temp.sql<{ detail: unknown }[]>`
      SELECT detail FROM ai_run_events WHERE run_id = ${id} AND step = 'check:1'`;
    const detail = (typeof e!.detail === 'string' ? JSON.parse(e!.detail) : e!.detail) as {
      checks: Record<string, boolean>;
    };
    expect(detail.checks, what).toEqual({
      size: true,
      aspect: true,
      blank: true,
      unchanged: true,
      copied_reference: true,
    });
    expect(await stored(id), what).toBe(0);
    expect(near.usedDuringCall, what).toBe(before + 1);
    expect(await designsUsed(), what).toBe(before);
    const [r] = await temp.sql<{ progress: unknown }[]>`
      SELECT progress FROM ai_runs WHERE id = ${id}`;
    const progress = typeof r!.progress === 'string' ? JSON.parse(r!.progress) : r!.progress;
    expect(progress, what).toMatchObject({ use_returned: true });
  };

  it('with three references an original picture is still shown (the control)', async () => {
    const refs = await threeReferences();
    const near = new NearCopyFake();
    const id = await fromReference(refs);
    expect((await run(near, id)).status).toBe('done');
    expect(await stored(id)).toBe(1);
    expect(near.sent).toEqual(expect.arrayContaining(refs.map((r) => r.file)));
  });

  it.each([
    ['second', 1],
    ['third', 2],
  ])('a near copy of the %s reference is not shown either (AI-07 AC-2)', async (_, at) => {
    for (const [what, change] of NEAR_COPIES) {
      const refs = await threeReferences();
      const near = new NearCopyFake();
      near.change = change;
      near.copyOf = refs[at]!.file;
      await expectNotShown(near, await fromReference(refs), what);
      // The copy is close to none of the others, so only a check of this reference can catch it.
      const made = await perceptualHash(near.copy!);
      for (const other of refs.filter((_r, i) => i !== at)) {
        const bytes = storage.objects.get(`files/${other.file}/display.jpg`)!;
        expect(
          copiedReference(made, [await perceptualHash(bytes)], DEFAULT_REFERENCE_COPY_HAMMING),
          what,
        ).toBe(false);
      }
    }
  });

  // A plain reference and a copy with a bar added are in src/ai/not-a-copy.test.ts, with the
  // mirrored and cropped ones: the hash alone misses them (`copiesReference`).
  /** A photo-like reference: soft light across the wall, a few soft-edged shapes and grain. */
  async function photoReference(): Promise<Ref> {
    let seed = 7;
    const random = () => {
      seed = (seed * 48271) % 2147483647;
      return seed / 2147483647;
    };
    const blobs = [
      { x: 180, y: 420, r: 230, c: [-90, -70, -40] },
      { x: 610, y: 170, r: 190, c: [50, 45, 20] },
      { x: 540, y: 480, r: 150, c: [-30, -80, -90] },
    ];
    const raw = Buffer.alloc(W * H * 3);
    for (let y = 0; y < H; y += 1) {
      for (let x = 0; x < W; x += 1) {
        const light = 200 - (110 * x) / W - (50 * y) / H;
        const grain = (random() - 0.5) * 50;
        const weight = blobs.map((b) => Math.max(0, 1 - Math.hypot(x - b.x, y - b.y) / b.r));
        for (let k = 0; k < 3; k += 1) {
          const shade = blobs.reduce((sum, b, i) => sum + b.c[k]! * weight[i]!, 0);
          raw[(y * W + x) * 3 + k] = Math.max(0, Math.min(255, light - k * 15 + shade + grain));
        }
      }
    }
    const file = await newFile(temp.sql, owner, 'ai_reference');
    storage.objects.set(
      `files/${file}/display.jpg`,
      await sharp(raw, { raw: { width: W, height: H, channels: 3 } })
        .jpeg({ quality: 90 })
        .toBuffer(),
    );
    return { role: 'colour', file };
  }

  it('a photo-like reference: an original is shown, ten of ten near copies are not', async () => {
    const own = await fromReference([await photoReference()]);
    expect((await run(new NearCopyFake(), own)).status).toBe('done');
    expect(await stored(own)).toBe(1);
    for (const [what, change] of NEAR_COPIES) {
      const near = new NearCopyFake();
      near.change = change;
      await expectNotShown(near, await fromReference([await photoReference()]), what);
    }
  });

  /** One flat bar on a plain ground: so little detail that the hash of a copy turns on noise. */
  async function barReference(): Promise<Ref> {
    const file = await newFile(temp.sql, owner, 'ai_reference');
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600">
      <rect width="800" height="600" fill="#e0d6c4"/>
      <rect x="0" y="250" width="800" height="100" fill="#223344"/></svg>`;
    storage.objects.set(
      `files/${file}/display.jpg`,
      await sharp(Buffer.from(svg)).jpeg().toBuffer(),
    );
    return { role: 'colour', file };
  }

  it('a copy of a plain reference is not shown either (AI-07 AC-2)', async () => {
    const plain: [string, (s: Sharp) => Sharp][] = [
      ['saved again as a low quality JPEG', (s) => s.jpeg({ quality: 40 })],
      ['brighter', (s) => s.modulate({ brightness: 1.08 })],
    ];
    for (const [what, change] of plain) {
      const near = new NearCopyFake();
      near.change = change;
      await expectNotShown(near, await fromReference([await barReference()]), what);
    }
  });

  it('a mirrored or slightly cropped copy is not shown either (AI-07 FR-6)', async () => {
    const cut = (left: number, top: number, width: number, height: number) => (s: Sharp) =>
      s.extract({ left, top, width, height });
    const hidden: [string, (s: Sharp) => Sharp][] = [
      ['mirrored', (s) => s.flop()],
      ['five per cent cut off each edge', cut(40, 30, 720, 540)],
      ['mirrored and cropped', (s) => cut(40, 30, 720, 540)(s.flop())],
    ];
    for (const [what, change] of hidden) {
      const near = new NearCopyFake();
      near.change = change;
      await expectNotShown(near, await fromReference([await photoReference()]), what);
    }
  });
});
