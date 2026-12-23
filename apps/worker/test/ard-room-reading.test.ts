import {
  AiRegistry,
  FAKE_OUTPUTS,
  FAKE_ROOM_DETAILS,
  FAKE_ROOM_V3,
  FakeAdapter,
  INTAKE_FIXTURES,
} from '@tatva/ai';
import {
  RoomAnalysis,
  RoomFindingDetails,
  RoomReadingFindings,
  RoomReadingV3,
  deriveRoomFindings,
} from '@tatva/contracts';
import { createTempDatabase } from '@tatva/db/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  runAiJob,
  splitRoomFindings,
  splitRoomReading,
  wantsV3,
  type RunDeps,
} from '../src/ai/run';
import { MemoryStorage, newRun, newUser, setting } from './ard-helpers';

/**
 * ARD 05: J-30 room reading v3. `splitRoomReading` keeps `ai_runs.output` in the `RoomAnalysis`
 * shape, derives the v2 findings from v3 and returns v3 as `analysis`; a real run on the fake adapter
 * (temp database, in-memory object store) writes `room_findings.analysis` with `analysis_version` 3
 * and `ai_run_events` rows for the call, validate and store steps.
 */

describe('splitRoomReading', () => {
  const v3Out = {
    ...FAKE_OUTPUTS.room_analysis,
    details: deriveRoomFindings(FAKE_ROOM_V3),
    v3: FAKE_ROOM_V3,
  };

  it('v3: output keeps the RoomAnalysis shape, findings derive from v3, analysis is v3', () => {
    const { output, findings, analysis, version } = splitRoomReading(v3Out);
    expect(RoomAnalysis.safeParse(output).success).toBe(true);
    expect(findings).toEqual(deriveRoomFindings(FAKE_ROOM_V3));
    expect(RoomFindingDetails.safeParse(findings).success).toBe(true);
    expect(RoomReadingV3.safeParse(analysis).success).toBe(true);
    expect(version).toBe(3);
  });

  it('v3 findings come from v3 even when the model sent other details', () => {
    const { findings } = splitRoomReading({ ...v3Out, details: FAKE_ROOM_DETAILS });
    expect(findings!.openings).toHaveLength(3);
  });

  it('v2 behaviour is unchanged', () => {
    const v2 = { ...FAKE_OUTPUTS.room_analysis, details: FAKE_ROOM_DETAILS };
    expect(splitRoomReading(v2)).toEqual({
      output: FAKE_OUTPUTS.room_analysis,
      findings: FAKE_ROOM_DETAILS,
      analysis: null,
      version: 2,
    });
    expect(splitRoomFindings(v2)).toEqual({
      output: FAKE_OUTPUTS.room_analysis,
      findings: FAKE_ROOM_DETAILS,
    });
    expect(splitRoomReading(FAKE_OUTPUTS.room_analysis).findings).toBeNull();
  });

  it('wantsV3 reads the schema properties', () => {
    expect(wantsV3({ properties: { v3: {} } })).toBe(true);
    expect(wantsV3({ properties: { details: {} } })).toBe(false);
    expect(wantsV3({})).toBe(false);
  });
});

type TempDb = Awaited<ReturnType<typeof createTempDatabase>>;
let temp: TempDb;
let owner: string;
const log = { info: vi.fn(), warn: vi.fn() };
const ok = INTAKE_FIXTURES.find((f) => f.name === 'ok')!;

beforeAll(async () => {
  temp = await createTempDatabase();
  owner = await newUser(temp.sql, '+919800006101');
});
afterAll(async () => {
  await temp?.drop();
});
beforeEach(async () => {
  await setting(temp.sql, 'ai.routes', {
    room_analysis: { primary: 'fake', model_id: 'fake-vision-1', region: 'local' },
  });
  await setting(temp.sql, 'ai.providers', { fake: { enabled: true } });
  await setting(temp.sql, 'ai.concurrency', { room_analysis: 4 });
});

describe('J-30 v3 reading on the fake adapter (acceptance 3)', () => {
  it('writes output, findings and analysis that each parse, plus call, validate and store events', async () => {
    // The p3 row (seed 062) is in the temp database inactive; J-30 uses it by the run's version.
    await temp.sql`UPDATE ai_prompts SET active = false WHERE capability = 'room_analysis'`;
    const [p3] = await temp.sql<{ n: number }[]>`
      SELECT count(*)::int AS n FROM ai_prompts WHERE capability = 'room_analysis' AND version = 'p3'`;
    expect(p3!.n).toBe(1);
    const fileId = crypto.randomUUID();
    await temp.sql`
      INSERT INTO files (id, owner_user_id, purpose, visibility, storage_key, mime, size_bytes, width, height, sha256,
                         variants, scan_status, moderation_status, exif_stripped, upload_completed_at, source_kind)
      VALUES (${fileId}, ${owner}, 'ai_input', 'private', ${`files/${fileId}/display.png`}, 'image/png', 100, 16, 16,
              ${ok.sha256}, ${JSON.stringify({ display: `files/${fileId}/display.png` })}::jsonb, 'clean',
              'pending', true, now(), 'user_upload')`;
    const runId = await newRun(temp.sql, owner, 'room_analysis', { inputs: [fileId] });
    await temp.sql`UPDATE ai_runs SET prompt_version = 'p3' WHERE id = ${runId}`;
    const deps: RunDeps = {
      sql: temp.sql,
      storage: new MemoryStorage().asStorage(),
      registry: new AiRegistry([new FakeAdapter()]),
      log,
      sleep: () => Promise.resolve(),
      allowTestHooks: true,
    };
    expect(await runAiJob(deps, runId)).toMatchObject({ status: 'done' });

    const [run] = await temp.sql<
      { output: unknown }[]
    >`SELECT output FROM ai_runs WHERE id = ${runId}`;
    expect(RoomAnalysis.safeParse(run!.output).success).toBe(true);
    const [f] = await temp.sql<
      {
        details: unknown;
        analysis: unknown;
        analysis_version: number;
        user_edits: unknown;
        provenance: unknown;
      }[]
    >`SELECT details, analysis, analysis_version, user_edits, provenance FROM room_findings WHERE run_id = ${runId}`;
    expect(RoomFindingDetails.safeParse(f!.details).success).toBe(true);
    expect(RoomReadingV3.parse(f!.analysis)).toEqual(FAKE_ROOM_V3);
    expect(f!.analysis_version).toBe(3);
    // The old reading route's shape still parses (acceptance 9 at the data level).
    expect(
      RoomReadingFindings.safeParse({
        run_id: runId,
        status: 'done',
        set_id: null,
        photo_file_ids: [fileId],
        details: f!.details,
        edits: {},
        provenance: f!.provenance,
      }).success,
    ).toBe(true);

    const events = await temp.sql<{ step: string; outcome: string }[]>`
      SELECT step, outcome FROM ai_run_events WHERE run_id = ${runId} ORDER BY started_at, id`;
    const steps = events.map((e) => e.step);
    expect(steps).toEqual(
      expect.arrayContaining(['resolve_inputs', 'provider_text', 'validate', 'store']),
    );
    expect(events.find((e) => e.step === 'validate')!.outcome).toBe('ok');
    expect(events.find((e) => e.step === 'store')!.outcome).toBe('ok');
  });
});

describe('a built-in sample room is read once for everyone', () => {
  const SAMPLE = '5d5da3cba2e593165307c47809d650654a585c1c4a5bc09b6bde704dbdf4e266';
  class CountingFake extends FakeAdapter {
    calls = 0;
    override analyseImage(req: Parameters<FakeAdapter['analyseImage']>[0]) {
      this.calls += 1;
      return super.analyseImage(req);
    }
  }
  const adapter = new CountingFake();
  async function read(user: string, shas: string[], prompt = 'p3') {
    const ids: string[] = [];
    for (const sha256 of shas) {
      const id = crypto.randomUUID();
      ids.push(id);
      await temp.sql`
        INSERT INTO files (id, owner_user_id, purpose, visibility, storage_key, mime, size_bytes, width, height,
                           sha256, variants, scan_status, moderation_status, exif_stripped, upload_completed_at,
                           source_kind)
        VALUES (${id}, ${user}, 'ai_input', 'private', ${`files/${id}/display.png`}, 'image/png', 100, 16, 16,
                ${sha256}, ${JSON.stringify({ display: `files/${id}/display.png` })}::jsonb, 'clean',
                'pending', true, now(), 'user_upload')`;
    }
    const runId = await newRun(temp.sql, user, 'room_analysis', { inputs: ids });
    await temp.sql`UPDATE ai_runs SET prompt_version = ${prompt} WHERE id = ${runId}`;
    const deps: RunDeps = {
      sql: temp.sql,
      storage: new MemoryStorage().asStorage(),
      registry: new AiRegistry([adapter]),
      log,
      sleep: () => Promise.resolve(),
      allowTestHooks: true,
    };
    const before = adapter.calls;
    expect(await runAiJob(deps, runId)).toMatchObject({ status: 'done' });
    const [row] = await temp.sql<{ output: unknown; cost: number; analysis: unknown }[]>`
      SELECT r.output, r.cost_paise::int AS cost, f.analysis
        FROM ai_runs r JOIN room_findings f ON f.run_id = r.id WHERE r.id = ${runId}`;
    return { ...row!, calls: adapter.calls - before };
  }

  it('gives the next member the same reading with no call and no cost', async () => {
    const next = await newUser(temp.sql, '+919800006102');
    const first = await read(owner, [SAMPLE]);
    expect(first.calls).toBe(1);
    const again = await read(next, [SAMPLE]);
    expect(again.calls).toBe(0);
    expect(again.cost).toBe(0);
    expect(again.output).toEqual(first.output);
    expect(RoomReadingV3.parse(again.analysis)).toEqual(first.analysis);
  });

  it('reads again for another prompt or model, or with more photos', async () => {
    expect((await read(owner, [SAMPLE], 'p2')).calls).toBe(1);
    expect((await read(owner, [SAMPLE, ok.sha256])).calls).toBe(1);
    await setting(temp.sql, 'ai.routes', {
      room_analysis: { primary: 'fake', model_id: 'fake-vision-2', region: 'local' },
    });
    expect((await read(owner, [SAMPLE])).calls).toBe(1);
  });

  it("never keeps the reading of a member's own photo", async () => {
    for (let i = 0; i < 2; i += 1) expect((await read(owner, [ok.sha256])).calls).toBe(1);
    expect(
      await temp.sql`SELECT 1 FROM sample_room_readings WHERE sha256 <> ${SAMPLE}`,
    ).toHaveLength(0);
  });
});

describe('AIA-1 (W1): a reading that counted wall vents as openings is stored, not blocked', () => {
  /** The model's v2 list counts two high wall vents the v3 lists do not hold. */
  class VentCountingFake extends FakeAdapter {
    override async analyseImage(req: Parameters<FakeAdapter['analyseImage']>[0]) {
      const res = await super.analyseImage(req);
      const out = res.output as { details?: { openings?: unknown[] } };
      if (out.details?.openings)
        out.details.openings = [
          ...out.details.openings,
          { kind: 'ventilator', confidence: 'medium' },
          { kind: 'ventilator', confidence: 'medium' },
        ];
      return res;
    }
  }

  it('ends done; the stored v2 openings are rebuilt from the v3 windows and doors', async () => {
    await temp.sql`UPDATE ai_prompts SET active = false WHERE capability = 'room_analysis'`;
    const fileId = crypto.randomUUID();
    await temp.sql`
      INSERT INTO files (id, owner_user_id, purpose, visibility, storage_key, mime, size_bytes, width, height, sha256,
                         variants, scan_status, moderation_status, exif_stripped, upload_completed_at, source_kind)
      VALUES (${fileId}, ${owner}, 'ai_input', 'private', ${`files/${fileId}/display.png`}, 'image/png', 100, 16, 16,
              ${ok.sha256}, ${JSON.stringify({ display: `files/${fileId}/display.png` })}::jsonb, 'clean',
              'pending', true, now(), 'user_upload')`;
    const runId = await newRun(temp.sql, owner, 'room_analysis', { inputs: [fileId] });
    await temp.sql`UPDATE ai_runs SET prompt_version = 'p3' WHERE id = ${runId}`;
    const deps: RunDeps = {
      sql: temp.sql,
      storage: new MemoryStorage().asStorage(),
      registry: new AiRegistry([new VentCountingFake()]),
      log,
      sleep: () => Promise.resolve(),
      allowTestHooks: true,
    };
    expect(await runAiJob(deps, runId)).toMatchObject({ status: 'done' });
    const [f] = await temp.sql<{ details: unknown }[]>`
      SELECT details FROM room_findings WHERE run_id = ${runId}`;
    const details = RoomFindingDetails.parse(
      typeof f!.details === 'string' ? JSON.parse(f!.details) : f!.details,
    );
    expect(details.openings).toEqual(deriveRoomFindings(FAKE_ROOM_V3).openings);
    const events = await temp.sql<{ step: string; outcome: string }[]>`
      SELECT step, outcome FROM ai_run_events WHERE run_id = ${runId} ORDER BY started_at, id`;
    expect(events.find((e) => e.step === 'validate')!.outcome).toBe('ok');
  });
});
