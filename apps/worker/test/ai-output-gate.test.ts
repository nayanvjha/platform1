import { AiRegistry, FAKE_ROOM_V3, FakeAdapter, resetFakeFailures } from '@tatva/ai';
import {
  PRESERVATION_PLACEHOLDER,
  RoomReadingV3,
  deriveRoomFindings,
  type ImageEditRequest,
} from '@tatva/contracts';
import { createTempDatabase } from '@tatva/db/testing';
import sharp from 'sharp';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { runAiRetention } from '../src/ai/retention';
import { runAiJob, type RunDeps } from '../src/ai/run';
import { MemoryStorage, fileDeleted, newFile, newRun, newUser, setting } from './ard-helpers';

/**
 * AI-02: the gate inside a whole generation, on the test adapter with stand-in pictures: held back,
 * drawn once more, shown with a note, and never outside its ceiling or its switch.
 */
type TempDb = Awaited<ReturnType<typeof createTempDatabase>>;
let temp: TempDb;
let owner: string;
let storage: MemoryStorage;

class PricedFake extends FakeAdapter {
  paise = 0;
  requests: ImageEditRequest[] = [];
  /** Runs before each drawing, with how many were asked for. */
  before: ((n: number) => Promise<unknown>) | null = null;
  override async editImage(req: ImageEditRequest) {
    this.requests.push(req);
    await this.before?.(this.requests.length);
    return super.editImage(req);
  }
  override estimate(): ReturnType<FakeAdapter['estimate']> {
    return { paise: this.paise, basis: 'test' };
  }
}
let fake: PricedFake;
const deps = (over: Partial<RunDeps> = {}): RunDeps => ({
  sql: temp.sql,
  storage: storage.asStorage(),
  registry: new AiRegistry([fake]),
  log: { info: vi.fn(), warn: vi.fn() },
  sleep: () => Promise.resolve(),
  allowTestHooks: true,
  ...over,
});

const json = <T>(v: unknown): T => (typeof v === 'string' ? JSON.parse(v) : v) as T;

async function run(
  test_output: Record<string, string> | undefined,
  over: Record<string, unknown> = {},
  params: Record<string, unknown> = {},
) {
  const input = await newFile(temp.sql, owner);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600">
    <rect width="800" height="600" fill="#d8cfc0"/><rect x="60" y="80" width="190" height="300" fill="#6b8fb3"/>
    <rect x="320" y="120" width="90" height="330" fill="#8a6a4a"/><rect x="520" y="320" width="220" height="200" fill="#5a3d2b"/>
    <path d="M0 0L150 60H650L800 0M150 60V460M650 60V460M0 600L150 460H650L800 600" stroke="#222" stroke-width="5" fill="none"/></svg>`;
  storage.objects.set(
    `files/${input}/display.jpg`,
    await sharp(Buffer.from(svg)).jpeg().toBuffer(),
  );
  const [p] = await temp.sql<{ id: string }[]>`
    INSERT INTO design_projects (owner_user_id, title, room_type, kind)
    VALUES (${owner}, 'Living room', 'living', 'workspace') RETURNING id`;
  const concepts = (over.concepts as number | undefined) ?? 1;
  const id = await newRun(temp.sql, owner, 'room_redesign', {
    inputs: [input],
    params: {
      compiler_version: 2,
      workspace: true,
      project_id: p!.id,
      nonce: 'a'.repeat(64),
      concepts,
      controls: {
        room_type: 'living',
        style_id: null,
        preservation: 'strict',
        prompt_text: '',
        lighting: { time_of_day: 'auto', fixtures: 'auto' },
        colour_mood: 'earthy',
        furnishing: 'auto',
        plants: 'auto',
        accessories: 'auto',
        materials: { floor: null, walls: null },
        camera: { mode: 'auto' },
        seed: null,
        ...over,
        concepts,
      },
      ...(test_output ? { test_output } : {}),
      ...params,
    },
  });
  await temp.sql`UPDATE ai_runs SET prompt_version = 'c2' WHERE id = ${id}`;
  return id;
}

async function result(id: string) {
  const [r] = await temp.sql<Record<string, unknown>[]>`
    SELECT status::text, error_code, output, progress, cost_paise::int AS cost FROM ai_runs WHERE id = ${id}`;
  const outputs = await temp.sql<{ variant_index: number; checks: unknown }[]>`
    SELECT variant_index, checks FROM ai_run_outputs WHERE run_id = ${id} ORDER BY variant_index`;
  const events = await temp.sql<{ step: string; outcome: string; detail: unknown }[]>`
    SELECT step, outcome, detail FROM ai_run_events WHERE run_id = ${id} ORDER BY created_at, started_at`;
  return {
    status: r!.status,
    error_code: r!.error_code,
    cost: Number(r!.cost),
    output: json<{ held?: unknown }>(r!.output),
    progress: json<Record<string, unknown>>(r!.progress),
    outputs: outputs.map((o) => ({
      index: Number(o.variant_index),
      gate: json<{ preservation?: { gate?: Record<string, unknown> } }>(o.checks).preservation
        ?.gate,
    })),
    gates: events
      .filter((e) => e.step.startsWith('gate:'))
      .map((e) => ({
        ...e,
        detail: json<{ attempt: number; held_file_id?: string; preservation: { gate: object } }>(
          e.detail,
        ),
      })),
    steps: events.map((e) => e.step),
  };
}
const usage = async () => {
  const [u] = await temp.sql<{ n: number }[]>`
    SELECT coalesce(sum(count), 0)::int AS n FROM ai_usage WHERE user_id = ${owner}`;
  return Number(u!.n);
};
const mode = (m: 'off' | 'report' | 'block', blocking: boolean, extra: object = {}) =>
  Promise.all([
    setting(temp.sql, 'ai.checks', {
      enabled: false,
      preservation: { ...PRESERVATION_PLACEHOLDER, mode: m, ...extra },
    }),
    setting(temp.sql, 'features.ahs_photo_tools', { enabled: true }),
    setting(temp.sql, 'features.mvx_ai_gate_blocking', { enabled: blocking }),
  ]);
const DRIFT = { '1': 'drifted', '1:again': 'drifted' };

beforeAll(async () => {
  temp = await createTempDatabase();
  owner = await newUser(temp.sql, '+919800006202');
});
afterAll(async () => {
  await temp?.drop();
});
beforeEach(async () => {
  storage = new MemoryStorage();
  fake = new PricedFake();
  resetFakeFailures();
  await setting(temp.sql, 'ai.routes', {
    room_redesign: { primary: 'fake', model_id: 'fake-image-1', region: 'local' },
  });
  await setting(temp.sql, 'ai.providers', { fake: { enabled: true } });
  await setting(temp.sql, 'ai.limits', {
    room_redesign: { count: 500, period_days: 7, warn_at: 2 },
  });
  await setting(temp.sql, 'ai.run_ceiling_paise', 500);
  await mode('block', true);
});

describe('while a drifted design is held back', () => {
  it('a design whose window moved is not shown, and its use comes back', async () => {
    const before = await usage();
    const id = await run({ '1': 'window_moved', '1:again': 'window_moved' });
    expect(await runAiJob(deps(), id)).toMatchObject({
      status: 'failed',
      error_code: 'IMAGE_GATE_HELD',
    });
    const r = await result(id);
    expect(r.outputs).toEqual([]);
    expect(r.output.held).toEqual({ count: 1, reason: 'window_moved' });
    expect(r.progress.use_returned).toBe(true);
    expect(await usage()).toBe(before);
    // Both verdicts are recorded, with the thresholds they used; the second names the kept copy.
    expect(r.gates.map((g) => [g.outcome, g.detail.attempt])).toEqual([
      ['drifted', 1],
      ['drifted', 2],
    ]);
    expect(r.gates[1]!.detail.preservation.gate).toMatchObject({
      thresholds_version: PRESERVATION_PLACEHOLDER.thresholds_version,
    });
    const [file] = await temp.sql<{ purpose: string; visibility: string }[]>`
      SELECT purpose::text, visibility::text FROM files WHERE id = ${r.gates[1]!.detail.held_file_id!}`;
    expect(file).toEqual({ purpose: 'ai_master', visibility: 'private' });
  });

  it('a second drawing that keeps the room is shown', async () => {
    const id = await run({ '1': 'drifted', '1:again': 'kept' });
    expect((await runAiJob(deps(), id)).status).toBe('done');
    const r = await result(id);
    expect(r.outputs).toMatchObject([{ index: 0, gate: { verdict: 'kept' } }]);
    expect(r.output.held).toBeUndefined();
    expect(fake.requests).toHaveLength(2);
    expect(fake.requests[0]!.instruction).toContain('Keep every wall exactly where it is.');
    expect(fake.requests[0]!.instruction).not.toContain('Most important');
    expect(fake.requests[1]!.instruction).toContain('Most important: the last picture changed');
  });

  it('names the windows and doors the reading saw', async () => {
    const reading = RoomReadingV3.parse(FAKE_ROOM_V3);
    const readingRun = await newRun(temp.sql, owner, 'room_analysis', { status: 'done' });
    await temp.sql`
      INSERT INTO room_findings (run_id, details, provenance, analysis, analysis_version)
      VALUES (${readingRun}, ${JSON.stringify(deriveRoomFindings(reading))}::jsonb,
              ${JSON.stringify({ source: 'photos', photo_count: 1, calibrated: false, measurements: 'none' })}::jsonb,
              ${JSON.stringify(reading)}::jsonb, 3)`;
    const id = await run({ '1': 'kept' }, {}, { reading_run_id: readingRun });
    expect((await runAiJob(deps(), id)).status).toBe('done');
    const w = reading.windows[0]!;
    expect(fake.requests[0]!.instruction).toMatch(new RegExp(`Keep (the|all \\d) ${w.kind}`));
    expect((await result(id)).steps).toContain('structure_guard');
  });

  it('judges each design alone and draws again once for the whole run', async () => {
    const before = await usage();
    const id = await run(
      { '1': 'kept', '2': 'drifted', '2:again': 'drifted', '3': 'drifted', '3:again': 'drifted' },
      { concepts: 3 },
    );
    expect(await runAiJob(deps(), id)).toMatchObject({
      status: 'failed',
      error_code: 'IMAGE_GATE_HELD',
    });
    const r = await result(id);
    expect(r.outputs.map((o) => o.index)).toEqual([0]);
    expect(r.output.held).toEqual({ count: 2, reason: 'layout_changed' });
    expect(fake.requests).toHaveLength(4);
    expect(await usage()).toBe(before + 1);
  });

  it('ten of ten held runs give the use back', async () => {
    const before = await usage();
    for (let i = 0; i < 10; i++) {
      const id = await run(DRIFT);
      expect((await runAiJob(deps(), id)).error_code).toBe('IMAGE_GATE_HELD');
      expect((await result(id)).progress.use_returned).toBe(true);
    }
    expect(await usage()).toBe(before);
  });

  it('never spends past the ceiling of the run', async () => {
    for (const [paise, concepts, drawn] of [
      [200, 1, 2],
      [250, 1, 2],
      [251, 1, 1],
      [345, 1, 1],
      [345, 3, 4],
      [499, 2, 2],
    ] as const) {
      fake = new PricedFake();
      fake.paise = paise;
      const id = await run(DRIFT, { concepts });
      await runAiJob(deps(), id);
      expect(fake.requests).toHaveLength(drawn);
      const { cost } = await result(id);
      expect(cost).toBe(paise * drawn);
      expect(cost).toBeLessThanOrEqual(500 * concepts);
    }
  });

  it('does not draw again when the setting says none', async () => {
    await mode('block', true, { max_auto_retries: 0 });
    const id = await run(DRIFT);
    expect((await runAiJob(deps(), id)).error_code).toBe('IMAGE_GATE_HELD');
    expect(fake.requests).toHaveLength(1);
  });

  it('a second drawing that fails leaves the first one held', async () => {
    fake.before = (n) => (n > 1 ? Promise.reject(new Error('gone')) : Promise.resolve());
    const id = await run(DRIFT);
    expect((await runAiJob(deps(), id)).error_code).toBe('IMAGE_GATE_HELD');
    expect((await result(id)).gates.at(-1)!.detail).toMatchObject({ attempt: 1 });
  });

  it('Cancel during the second drawing ends the run cancelled, with nothing kept', async () => {
    const id = await run(DRIFT);
    fake.before = (n) =>
      n > 1
        ? temp.sql`UPDATE ai_runs SET cancel_requested_at = now() WHERE id = ${id}`
        : Promise.resolve();
    expect((await runAiJob(deps(), id)).status).toBe('cancelled');
    expect((await result(id)).gates.some((g) => g.detail.held_file_id)).toBe(false);
  });

  it('shows a design it cannot compare: a bold idea, an emptied room, a sketch', async () => {
    for (const over of [{ preservation: 'conceptual' }, { photo_pass: 'clear' }]) {
      const id = await run({ '1': 'drifted' }, over);
      expect((await runAiJob(deps(), id)).status).toBe('done');
      expect((await result(id)).outputs[0]!.gate).toMatchObject({ verdict: 'unreadable' });
    }
    const id = await run({ '1': 'drifted' }, { base_kind: 'white_model' });
    expect((await runAiJob(deps(), id)).status).toBe('done');
    const r = await result(id);
    expect(r.outputs[0]!.gate).toBeUndefined();
    expect(r.gates).toEqual([]);
  });

  it('removes the held copy with its run, and after the days an unkept picture is kept', async () => {
    const held = async () => {
      const id = await run(DRIFT);
      await runAiJob(deps(), id);
      return { id, file: (await result(id)).gates.at(-1)!.detail.held_file_id! };
    };
    const [now, deleted, old, fresh] = [await held(), await held(), await held(), await held()];
    await runAiRetention(temp.sql, { runId: now.id });
    expect(await fileDeleted(temp.sql, now.file)).toBe(true);
    await temp.sql`UPDATE ai_runs SET deleted_at = now() WHERE id = ${deleted.id}`;
    await temp.sql`UPDATE files SET created_at = now() - interval '400 days' WHERE id = ${old.file}`;
    await runAiRetention(temp.sql);
    expect(await fileDeleted(temp.sql, deleted.file)).toBe(true);
    expect(await fileDeleted(temp.sql, old.file)).toBe(true);
    expect(await fileDeleted(temp.sql, fresh.file)).toBe(false);
  });
});

describe('while nothing is held back', () => {
  it('twenty runs show what they showed before: every design, one drawing, the same words', async () => {
    const kinds = ['drifted', 'kept', 'window_moved', undefined] as const;
    for (let i = 0; i < 20; i++) {
      const concepts = 1 + (i % 3);
      const kind = kinds[i % 4];
      const outputs: Record<string, string> = kind ? { '1': kind } : {};
      const shown: unknown[] = [];
      for (const [m, on] of [
        ['off', false],
        ['report', true],
        ['block', false],
      ] as const) {
        await mode(m, on);
        fake = new PricedFake();
        const id = await run(outputs, { concepts });
        expect((await runAiJob(deps(), id)).status).toBe('done');
        const r = await result(id);
        shown.push([
          r.outputs.map((o) => o.index),
          fake.requests.map((q) => q.instruction).sort(),
          r.output,
        ]);
        expect(r.gates).toHaveLength(m === 'off' ? 0 : concepts);
        if (m === 'off') expect(r.outputs[0]!.gate).toBeUndefined();
        else expect(r.outputs[0]!.gate).toMatchObject({ mode: 'report' });
      }
      expect(shown[1]).toEqual(shown[0]);
      expect(shown[2]).toEqual(shown[0]);
    }
    // Sixty runs: over the usual limit on a busy machine.
  }, 180_000);

  it('the stand-in setting is read only where test pictures are allowed', async () => {
    await mode('block', true);
    await setting(temp.sql, 'ai.test.workspace_output', {
      '1': 'window_moved',
      '1:again': 'window_moved',
    });
    const held = await run(undefined);
    expect((await runAiJob(deps(), held)).error_code).toBe('IMAGE_GATE_HELD');
    const real = await run(undefined);
    await runAiJob(deps({ allowTestHooks: false }), real);
    expect((await result(real)).gates[0]!.detail.preservation.gate).not.toMatchObject({
      reason: 'window_moved',
    });
    await temp.sql`DELETE FROM settings WHERE key = 'ai.test.workspace_output'`;
  });
});
