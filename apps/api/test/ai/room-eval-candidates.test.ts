import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  FakeAdapter,
  GEMINI_FEATURES,
  candidateProblems,
  estimateCandidate,
  type StoredOpenings,
} from '@tatva/ai';
import {
  RoomEvalCandidateMatrix,
  RoomEvalSummary,
  type AiProvider,
  type ImageEditRequest,
  type RoomEvalCandidate,
  type RoomEvalCase,
} from '@tatva/contracts';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  CANDIDATES_FILE,
  main,
  parseCandidates,
  runCase,
  sharpImaging,
  type EvalRunRow,
  type RoomEvalDeps,
} from '../../scripts/room-eval';

/**
 * AI-11 (FR-2, FR-3): the candidate matrix. It is configuration, checked against the repository's
 * own registry and prices, with a dry run that calls nothing. A real run keeps the old gate.
 */
const text = readFileSync(join(__dirname, 'eval', CANDIDATES_FILE), 'utf8');
const matrix = RoomEvalCandidateMatrix.parse(JSON.parse(text));
const byId = (id: string) => matrix.candidates.find((c) => c.id === id)!;

const kase: RoomEvalCase = {
  id: 'syn-a',
  kind: 'redesign',
  input: { source: 'synthetic', ref: 'synthetic:living_box:1' },
  room_type: 'living',
  brief: 'Calm Japandi living room.',
  preservation: 'strict',
  expected_keep: [],
};

const run = async (argv: string[], over: Partial<Parameters<typeof main>[1]> = {}) => {
  const lines: string[] = [];
  const code = await main(argv, {
    out: (s) => lines.push(s),
    env: { APP_ENV: 'test' },
    cwd: join(__dirname, '../..'),
    ...over,
  });
  return { code, text: lines.join('\n') };
};

afterEach(() => vi.unstubAllGlobals());

describe('candidate matrix', () => {
  it('holds the routes of the prompt; a model the registry does not record is unknown, not guessed', () => {
    expect(matrix.candidates.map((c) => c.id)).toEqual([
      'standard-1k',
      'standard-2k',
      'lite-1k',
      'flash-image-2k',
      'pro-image-2k',
      'gpt-image-2-medium',
    ]);
    for (const id of ['standard-1k', 'standard-2k', 'lite-1k', 'gpt-image-2-medium'])
      expect(candidateProblems(byId(id)), id).toEqual([]);
    for (const id of ['flash-image-2k', 'pro-image-2k']) {
      expect(byId(id).model_id).toBeNull();
      expect(candidateProblems(byId(id)).join(), id).toContain('unknown');
      expect(estimateCandidate(byId(id), [kase]).images_paise).toBeNull();
    }
    // Prices belong to the adapters' tables, never to this file.
    expect(text).not.toMatch(/"(?:price|usd|paise|cost)[^"]*"\s*:/i);
  });

  it('refuses a price nobody read, a size or option the route has not, and a segmenter', () => {
    const c = byId('standard-1k');
    const bad = (over: Partial<RoomEvalCandidate>) => candidateProblems({ ...c, ...over }).join();
    expect(bad({ model_id: 'gemini-made-up' })).toContain('no price table lists it');
    expect(bad({ model_id: 'gemini-3.1-flash-lite-image', long_edge: 2048 })).toContain('unknown');
    expect(bad({ model_id: 'gemini-3.1-flash-lite-image' })).toBe('');
    expect(bad({ long_edge: 4096 })).toContain('at most 2048');
    expect(bad({ quality: 'high' })).toContain('no quality setting');
    expect(bad({ provider: 'fal' })).toContain('makes no pictures');
    expect(bad({ provider: 'nobody' })).toContain('no adapter');
  });

  it('a matrix with a repeated id is invalid', () => {
    const twice = { ...matrix, candidates: [byId('standard-1k'), byId('standard-1k')] };
    expect(parseCandidates(JSON.stringify(twice))).toEqual({
      issues: [': duplicate_candidate_id'],
    });
    expect(parseCandidates('{')).toEqual({ issues: ['not JSON'] });
  });
});

describe('--dry-run', () => {
  it('prints an estimate for each candidate and calls nothing, with no key and no spend flag', async () => {
    const calls = vi.fn(() => Promise.reject(new Error('called')));
    vi.stubGlobal('fetch', calls);
    const spend = vi.fn();
    const write = vi.fn();
    const r = await run(['--dry-run', '--max-cases', '3'], { spend, write });
    expect(r.code).toBe(0);
    for (const c of matrix.candidates) expect(r.text).toContain(`${c.id}: ${c.label}`);
    expect(r.text).toContain('Nothing was called');
    expect(r.text).toMatch(/pro-image-2k[\s\S]*?model unknown[\s\S]*?per picture unknown/);
    expect(calls).not.toHaveBeenCalled();
    expect(spend).not.toHaveBeenCalled();
    expect(write).not.toHaveBeenCalled();
  });

  it('2K costs more than 1K on the recorded lines', () => {
    const cost = (id: string) => estimateCandidate(byId(id), [kase]).images_paise!;
    expect(cost('standard-2k')).toBeGreaterThan(cost('standard-1k'));
    expect(estimateCandidate(byId('standard-1k'), [kase, kase]).images_paise).toBe(
      cost('standard-1k') * 2,
    );
  });
});

describe('--candidate', () => {
  it('a real run still needs the flags and the key, and an unknown candidate can never run', async () => {
    const calls = vi.fn(() => Promise.reject(new Error('called')));
    vi.stubGlobal('fetch', calls);
    const env = { APP_ENV: 'staging', GEMINI_API_KEY: 'test-only' };
    const plain = await run(['--candidate', 'standard-1k', '--max-cases', '1'], { env });
    expect(plain.code).toBe(1);
    expect(plain.text).toContain('--real');
    expect(plain.text).toContain('--confirm-spend');
    const paid = ['--real', '--confirm-spend', '--max-cases', '1'];
    const noKey = await run(['--candidate', 'standard-1k', ...paid], {
      env: { APP_ENV: 'staging' },
    });
    expect(noKey.code).toBe(1);
    expect(noKey.text).toContain('GEMINI_API_KEY is not set');
    const unknown = await run(['--candidate', 'pro-image-2k', ...paid], { env });
    expect(unknown.code).toBe(1);
    expect(unknown.text).toContain('cannot run');
    expect((await run(['--candidate', 'nope'])).code).toBe(2);
    expect((await run(['--candidate', 'standard-1k', '--provider', 'openai-image'])).code).toBe(2);
    expect(calls).not.toHaveBeenCalled();
  });

  it('a rehearsal on the fake stores the settings, and a round refuses the same candidate twice', async () => {
    const rows: EvalRunRow[] = [];
    const write = (row: EvalRunRow) => {
      rows.push(row);
      return Promise.resolve('id');
    };
    const argv = ['--candidate', 'standard-2k', '--provider', 'fake', '--group', 'round-1'];
    const inRound = vi.fn(() => Promise.resolve(false));
    const r = await run([...argv, '--max-cases', '1'], { write, inRound });
    expect(r.code).toBe(0);
    expect(r.text).toContain('Comparison round: round-1');
    expect(inRound).toHaveBeenCalledWith('round-1', 'standard-2k');
    const summary = RoomEvalSummary.parse(rows[0]!.summary);
    expect(summary).toMatchObject({
      group: 'round-1',
      real: false,
      candidate: { id: 'standard-2k', long_edge: 2048, orchestration_model: 'claude-haiku-5-5' },
    });
    const again = await run([...argv, '--max-cases', '1'], {
      write,
      inRound: () => Promise.resolve(true),
    });
    expect(again.code).toBe(1);
    expect(again.text).toContain('already ran');
    expect(rows).toHaveLength(1);
  }, 60_000);
});

describe('one case', () => {
  /** The fake adapter under a real route's name, so the request the route would get is seen. */
  const deps = async (over: Partial<RoomEvalDeps> = {}) => {
    const sent: ImageEditRequest[] = [];
    const keys: string[] = [];
    const fake = new FakeAdapter();
    const adapter: AiProvider = {
      name: 'gemini',
      safety: fake.safety,
      features: GEMINI_FEATURES,
      analyseImage: (req) => fake.analyseImage(req),
      generateText: (req) => fake.generateText(req),
      editImage: (req) => {
        sent.push(req);
        return fake.editImage(req);
      },
      estimate: (op, req) => fake.estimate(op, req),
      health: () => fake.health(),
    };
    const d: RoomEvalDeps = {
      adapter,
      modelId: 'test-model',
      judge: null,
      judgeModelId: 'none',
      imaging: await sharpImaging(),
      readSample: () => Promise.reject(new Error('no samples here')),
      group: 'g',
      put: (key) => {
        keys.push(key);
        return Promise.resolve(`https://example.invalid/${key}`);
      },
      ...over,
    };
    return { d, sent, keys };
  };

  it('sends the size of the candidate, and two sizes never share a picture key', async () => {
    const a = await deps({ candidate: byId('standard-1k') });
    const b = await deps({ candidate: byId('standard-2k') });
    const [ra, rb] = [await runCase(a.d, kase), await runCase(b.d, kase)];
    expect(a.sent[0]!.output?.long_edge).toBe(1024);
    expect(b.sent[0]!.output?.long_edge).toBe(2048);
    expect(ra.output_refs[0]).toBeTruthy();
    expect(ra.output_refs).not.toEqual(rb.output_refs);
    for (const k of [...a.keys, ...b.keys]) expect(k).not.toMatch(/standard|gemini|2k/);
    expect(ra.style).toBe('japandi');
    expect(ra.image_cost_paise).toBeDefined();
  });

  it('windows and doors are not checked without elements for the new picture, never passed', async () => {
    const r = await runCase((await deps()).d, kase);
    expect(r.openings).toMatchObject({
      result: 'not_checked',
      reason: 'no_output_elements',
      windows: { before: 1, after: null },
    });
    expect(r.failures.map((f) => f.code)).not.toContain('missing_window');
  });

  it('elements that lack the window make it a failure of the case', async () => {
    const none: StoredOpenings = { openings: [], sure: true };
    const r = await runCase((await deps({ outputOpenings: () => Promise.resolve(none) })).d, kase);
    expect(r.openings).toMatchObject({ result: 'changed', windows: { before: 1, after: 0 } });
    expect(r.failures).toContainEqual({ code: 'missing_window', source: 'segmentation' });
    expect(r.failures).toContainEqual({ code: 'changed_door', source: 'segmentation' });
  });
});
