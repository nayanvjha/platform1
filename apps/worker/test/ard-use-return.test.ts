import { AiRegistry, FakeAdapter, resetFakeFailures } from '@tatva/ai';
import type { StructuredRequest, StructuredResult } from '@tatva/contracts';
import { createTempDatabase } from '@tatva/db/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { runAiReaper } from '../src/ai/reaper';
import { runAiJob, type RunDeps } from '../src/ai/run';
import { MemoryStorage, newFile, newRun, newUser, setting } from './ard-helpers';

/**
 * ARD 03C J-30 finish (D-ARD-12, debt 5): a run that ends failed, blocked, unclear or cancelled with
 * nothing stored gives its use back once, in the finish transaction, and says so in
 * `progress.use_returned`; every run releases its envelope reservation (`reserved_paise = 0`) when
 * it ends, in J-30 and in J-42. Fake adapter, in-memory object store (local SeaweedFS hangs).
 */

type TempDb = Awaited<ReturnType<typeof createTempDatabase>>;
let temp: TempDb;
let owner: string;
let storage: MemoryStorage;
const log = { info: vi.fn(), warn: vi.fn() };
const registry = new AiRegistry([new FakeAdapter()]);
const deps = (): RunDeps => ({
  sql: temp.sql,
  storage: storage.asStorage(),
  registry,
  log,
  sleep: () => Promise.resolve(),
  allowTestHooks: true,
});

async function row(id: string) {
  const [r] = await temp.sql<
    {
      status: string;
      error_code: string | null;
      progress: Record<string, unknown> | string;
      output: Record<string, unknown> | string | null;
      reserved_paise: number;
    }[]
  >`SELECT status::text, error_code, progress, output, reserved_paise FROM ai_runs WHERE id = ${id}`;
  const parse = (v: unknown) =>
    typeof v === 'string' ? (JSON.parse(v) as Record<string, unknown>) : v;
  return {
    ...r!,
    progress: parse(r!.progress) as Record<string, unknown>,
    output: parse(r!.output) as Record<string, unknown> | null,
  };
}

async function usage(capability = 'room_redesign'): Promise<number> {
  const [u] = await temp.sql<{ n: number }[]>`
    SELECT coalesce(sum(count), 0)::int AS n FROM ai_usage
     WHERE user_id = ${owner} AND capability = ${capability}::ai_capability`;
  return Number(u!.n);
}

async function reserved(id: string, paise: number) {
  await temp.sql`UPDATE ai_runs SET reserved_paise = ${paise} WHERE id = ${id}`;
}

beforeAll(async () => {
  temp = await createTempDatabase();
  owner = await newUser(temp.sql, '+919800006101');
});
afterAll(async () => {
  await temp?.drop();
});
beforeEach(async () => {
  storage = new MemoryStorage();
  resetFakeFailures();
  await setting(temp.sql, 'ai.routes', {
    room_redesign: { primary: 'fake', model_id: 'fake-image-1', region: 'local' },
  });
  await setting(temp.sql, 'ai.providers', { fake: { enabled: true } });
  await setting(temp.sql, 'ai.limits', {
    room_redesign: { count: 10, period_days: 7, warn_at: 2 },
  });
  await setting(temp.sql, 'ai.concurrency', { room_redesign: 4 });
  await temp.sql`UPDATE ai_runs SET status = 'done' WHERE status IN ('queued', 'running', 'partial')`;
});

describe('use returned on a failure with nothing stored (D-ARD-12)', () => {
  it('a blocked run leaves the use count where it was and says use_returned', async () => {
    const photo = await newFile(temp.sql, owner);
    const id = await newRun(temp.sql, owner, 'room_redesign', {
      inputs: [photo],
      params: { concepts: 2, test: { fail: 'policy' } },
    });
    await reserved(id, 700);
    const before = await usage();
    const out = await runAiJob(deps(), id);
    expect(out.status).toBe('blocked_policy');
    expect(await usage()).toBe(before);
    const r = await row(id);
    expect(r.progress).toMatchObject({ use_returned: true });
    expect(r.output).toMatchObject({ usage_returned: true });
    expect(r.reserved_paise).toBe(0);
  });

  it('a provider failure after the retries (failed, nothing stored) returns the use', async () => {
    const photo = await newFile(temp.sql, owner);
    const id = await newRun(temp.sql, owner, 'room_redesign', {
      inputs: [photo],
      params: { concepts: 1, test: { fail: '5xx' } },
    });
    const before = await usage();
    const out = await runAiJob(deps(), id);
    expect(out).toMatchObject({ status: 'failed', error_code: 'PROVIDER_UNAVAILABLE' });
    expect(await usage()).toBe(before);
    expect((await row(id)).progress.use_returned).toBe(true);
  });

  it('a finished run counts its one use and releases the reservation', async () => {
    const photo = await newFile(temp.sql, owner);
    const id = await newRun(temp.sql, owner, 'room_redesign', {
      inputs: [photo],
      params: { concepts: 1 },
    });
    await reserved(id, 500);
    const before = await usage();
    const out = await runAiJob(deps(), id);
    expect(out.status).toBe('done');
    expect(await usage()).toBe(before + 1);
    const r = await row(id);
    expect(r.progress.use_returned).toBeUndefined();
    expect(r.reserved_paise).toBe(0);
  });

  it('a run cancelled before it started was never counted: nothing used, use_returned true', async () => {
    const photo = await newFile(temp.sql, owner);
    const id = await newRun(temp.sql, owner, 'room_redesign', { inputs: [photo] });
    await temp.sql`UPDATE ai_runs SET cancel_requested_at = now() WHERE id = ${id}`;
    const before = await usage();
    expect((await runAiJob(deps(), id)).status).toBe('cancelled');
    expect(await usage()).toBe(before);
    expect((await row(id)).progress.use_returned).toBe(true);
  });

  // AI-10 AC-3: ten faults, across the kinds a provider can fail in and a cancel before the first
  // picture, each for one to three pictures.
  it('gives the use back in ten of ten faults', async () => {
    const faults = ['policy', '5xx', 'timeout', '429', 'cancel'] as const;
    for (let i = 0; i < 10; i += 1) {
      const fault = faults[i % faults.length]!;
      const id = await newRun(temp.sql, owner, 'room_redesign', {
        inputs: [await newFile(temp.sql, owner)],
        params: {
          concepts: 1 + (i % 3),
          ...(fault === 'cancel' ? {} : { test: { fail: fault } }),
        },
      });
      if (fault === 'cancel')
        await temp.sql`UPDATE ai_runs SET cancel_requested_at = now() WHERE id = ${id}`;
      await reserved(id, 400);
      const before = await usage();
      const out = await runAiJob(deps(), id);
      const said = `fault ${i + 1}: ${fault}`;
      expect(['failed', 'blocked_policy', 'cancelled'], said).toContain(out.status);
      expect(out.error_code, said).toBeTruthy();
      expect(await usage(), said).toBe(before);
      const r = await row(id);
      expect(r.progress.use_returned, said).toBe(true);
      expect(r.reserved_paise, said).toBe(0);
    }
  });

  it('the count never goes below zero', async () => {
    const photo = await newFile(temp.sql, owner);
    const id = await newRun(temp.sql, owner, 'room_redesign', {
      inputs: [photo],
      params: { concepts: 1, test: { fail: 'policy' } },
    });
    await temp.sql`DELETE FROM ai_usage WHERE user_id = ${owner}`;
    // The usage row is written when generation starts; deleting it mid-run is stood in for by
    // starting from no row: the start writes 1, the return brings it back to 0.
    await runAiJob(deps(), id);
    expect(await usage()).toBe(0);
  });
});

describe('a failed moodboard suggestion returns the allowance (MB-08 AC-4)', () => {
  /** Ten kinds of fault on the text call of a moodboard run, all on the fake adapter. */
  const FAULTS = [
    'policy',
    '5xx',
    'timeout',
    '429',
    'malformed',
    'oversize',
    'bad_request',
    'input_rejected',
    'crash',
    'wrong_shape',
  ] as const;
  /** Notes the use count while the call is out, so "unchanged" means returned, not never counted. */
  class FaultyFake extends FakeAdapter {
    during: number[] = [];
    fault: string | null = null;
    override async generateText(req: StructuredRequest): Promise<StructuredResult> {
      this.during.push(await usage('moodboard'));
      if (this.fault === 'crash') throw new Error('adapter crashed');
      const res = await super.generateText(req);
      return this.fault === 'wrong_shape' ? { ...res, output: { nothing: true } } : res;
    }
  }

  beforeEach(async () => {
    await setting(temp.sql, 'ai.routes', {
      moodboard: { primary: 'fake', model_id: 'fake-text-1', region: 'local' },
    });
    await setting(temp.sql, 'ai.capabilities', { moodboard: true });
    await setting(temp.sql, 'ai.limits', {
      moodboard: { count: 30, period_days: 7, warn_at: 28 },
    });
    await setting(temp.sql, 'ai.concurrency', { moodboard: 4 });
  });

  async function suggest(fake: FaultyFake, test?: { fail: string }) {
    const id = await newRun(temp.sql, owner, 'moodboard', {
      params: {
        room_type: 'living',
        user_text: 'From a moodboard brief for: living room',
        allowed_slugs: {
          material: ['oak', 'cane', 'brass'],
          furniture: ['sofa', 'armchair', 'coffee-table'],
        },
        ...(test ? { test } : {}),
      },
    });
    // The prompt version real runs carry, so the answer is checked against the moodboard schema.
    await temp.sql`UPDATE ai_runs SET prompt_version = 'p1' WHERE id = ${id}`;
    const out = await runAiJob({ ...deps(), registry: new AiRegistry([fake]) }, id);
    return { id, out };
  }

  it('a suggestion that works counts one use (the control)', async () => {
    const before = await usage('moodboard');
    expect((await suggest(new FaultyFake())).out.status).toBe('done');
    expect(await usage('moodboard')).toBe(before + 1);
  });

  it('ten of ten faults give the use back (MB-08 AC-4)', async () => {
    for (const fault of FAULTS) {
      const fake = new FaultyFake();
      fake.fault = fault;
      const before = await usage('moodboard');
      const injected = fault === 'crash' || fault === 'wrong_shape' ? undefined : { fail: fault };
      const { id, out } = await suggest(fake, injected);
      expect(['failed', 'blocked_policy'], fault).toContain(out.status);
      expect(fake.during[0], fault).toBe(before + 1);
      expect(await usage('moodboard'), fault).toBe(before);
      expect((await row(id)).progress.use_returned, fault).toBe(true);
    }
  });
});

describe('J-42 releases the reservation (debt 5)', () => {
  it('a reaped run ends with reserved_paise 0', async () => {
    const id = await newRun(temp.sql, owner, 'room_redesign', {
      status: 'running',
      startedAt: new Date(Date.now() - 3_600_000),
    });
    await reserved(id, 900);
    // Back-date after the reservation (the updated_at trigger sets now() on UPDATE).
    await temp.sql.begin(async (tx) => {
      await tx`ALTER TABLE ai_runs DISABLE TRIGGER ai_runs_set_updated_at`;
      await tx`UPDATE ai_runs SET updated_at = now() - interval '120 minutes' WHERE id = ${id}`;
      await tx`ALTER TABLE ai_runs ENABLE TRIGGER ai_runs_set_updated_at`;
    });
    const queue = { getJob: () => Promise.resolve(undefined) };
    await runAiReaper(temp.sql, queue);
    const r = await row(id);
    expect(r).toMatchObject({ status: 'failed', error_code: 'STALE_RUN', reserved_paise: 0 });
  });
});
