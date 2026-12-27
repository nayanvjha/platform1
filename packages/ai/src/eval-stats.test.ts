import {
  AiCandidateStats,
  EVAL_MIN_RATERS,
  chooseCandidate,
  judgeCandidate,
  type RoomEvalCaseResult,
} from '@tatva/contracts';
import { describe, expect, it } from 'vitest';
import {
  candidateName,
  candidateStats,
  median,
  outputRef,
  roundPictures,
  type EvalImageRatingRecord,
  type EvalRunRecord,
} from './eval-stats';

/** AI-11 (FR-5): the figures of each candidate from stored runs and ratings. */
const result = (id: string, over: Partial<RoomEvalCaseResult> = {}): RoomEvalCaseResult => ({
  case_id: id,
  kind: 'redesign',
  preservation: 'strict',
  brief: 'Calm Japandi bedroom with warm wood.',
  status: 'done',
  error_code: null,
  metrics: null,
  judge: null,
  judge_status: 'skipped',
  failures: [],
  latency_ms: 30_000,
  cost_paise: 900,
  image_latency_ms: 20_000,
  image_cost_paise: 340,
  retries: 0,
  output_refs: [`eval/${id}.png`],
  input_ref: null,
  prompt_version: 'c4',
  compiler_version: 'c4',
  instruction_hash: 'a',
  seed: null,
  ...over,
});

const run = (
  id: string,
  candidate: string | null,
  results: RoomEvalCaseResult[],
): EvalRunRecord => ({
  id,
  provider: 'gemini',
  model_id: 'gemini-nano-banana-2.1',
  results,
  summary: candidate
    ? {
        candidate: { id: candidate, label: candidate, long_edge: 1024, orchestration_model: null },
      }
    : {},
});

const rate = (
  ref: string,
  rater: string,
  quality: number,
  over: Partial<EvalImageRatingRecord> = {},
): EvalImageRatingRecord => ({
  output_ref: ref,
  rater_staff_id: rater,
  quality,
  style_right: true,
  flags: [],
  ...over,
});
const three = (ref: string, qualities = [4, 5, 4]) =>
  qualities.map((q, i) => rate(ref, `rater-${i}`, q));

describe('candidate figures', () => {
  it('one model at two sizes is two candidates; a plain run is named by provider and model', () => {
    const runs = [
      run('r1', 'standard-1k', [result('a')]),
      run('r2', 'standard-2k', [result('a')]),
      run('r3', null, [result('a')]),
    ];
    expect(candidateStats(runs, []).map((s) => s.candidate)).toEqual([
      'gemini:gemini-nano-banana-2.1',
      'standard-1k',
      'standard-2k',
    ]);
    expect(candidateName({ ...runs[0]!, summary: JSON.stringify(runs[0]!.summary) })).toBe(
      'standard-1k',
    );
  });

  it('three raters on every picture: medians, style, latency and cost of the picture alone', () => {
    const [s] = candidateStats(
      [run('r1', 'standard-1k', [result('a'), result('b', { image_latency_ms: 24_000 })])],
      [...three(outputRef('r1', 'a', 0)), ...three(outputRef('r1', 'b', 0), [3, 4, 4])],
    );
    expect(AiCandidateStats.parse(s)).toMatchObject({
      median_rating: 4,
      min_raters: EVAL_MIN_RATERS,
      min_style_raters: 3,
      style_identified_rate: 1,
      reliability_rate: 1,
      p50_ms: 22_000,
      p95_ms: 24_000,
      mean_cost_paise: 340,
      ratings: 6,
      outputs: 2,
    });
    expect(judgeCandidate(s!)).toMatchObject({ pass: true, enough_ratings: true });
  });

  it('one picture short of three raters: no rating verdict and nothing recommended', () => {
    const stats = candidateStats(
      [run('r1', 'standard-1k', [result('a'), result('b')])],
      [...three(outputRef('r1', 'a', 0)), ...three(outputRef('r1', 'b', 0)).slice(0, 2)],
    );
    const { results, chosen } = chooseCandidate(stats);
    expect(stats[0]!.min_raters).toBe(2);
    expect(results[0]).toMatchObject({ pass: false, enough_ratings: false });
    expect(results[0]!.verdicts).toMatchObject({
      'AI-Q1': 'NO DATA',
      'AI-Q2': 'NO DATA',
      'AI-Q3': 'NO DATA',
      'AI-Q8': 'PASS',
    });
    expect(chosen).toBeNull();
  });

  it('a cheaper candidate that still needs raters holds the choice back', () => {
    const cheap = run('r1', 'cheap', [result('a', { image_cost_paise: 100 })]);
    const dear = run('r2', 'dear', [result('a')]);
    const [c, d] = [three(outputRef('r1', 'a', 0)), three(outputRef('r2', 'a', 0))];
    const early = chooseCandidate(candidateStats([cheap, dear], [...c.slice(0, 2), ...d]));
    expect(early.results.map((r) => r.outcome)).toEqual(['not_enough_ratings', 'pass']);
    expect(early).toMatchObject({ chosen: null, waiting: true });
    const full = chooseCandidate(candidateStats([cheap, dear], [...c, ...d]));
    expect(full).toMatchObject({ chosen: 'cheap', waiting: false });
    // A candidate that made no picture can never be rated, so it holds nothing back.
    const failed = result('a', { status: 'failed', error_code: 'TIMEOUT', output_refs: [] });
    const without = candidateStats([run('r1', 'cheap', [failed]), dear], d);
    const alone = chooseCandidate(without);
    expect(alone.chosen).toBe('dear');
    expect(alone.results[0]!.outcome).toBe('not_measured');
  });

  it('a round with no style question is not measured: nothing failed, and nothing passes', () => {
    const plain = run('r1', 'c-one', [result('a', { style: null })]);
    const rated = three(outputRef('r1', 'a', 0)).map((r) => ({ ...r, style_right: null }));
    const [s] = candidateStats([plain], rated);
    expect(s!.style_pictures).toBe(0);
    expect(judgeCandidate(s!)).toMatchObject({ outcome: 'not_measured', pass: false });
  });

  it('the same rater twice is one rater, and a run with no stored picture has none', () => {
    const ref = outputRef('r1', 'a', 0);
    const again = [rate(ref, 'x', 5), rate(ref, 'x', 5), rate(ref, 'x', 5)];
    expect(candidateStats([run('r1', 'c-one', [result('a')])], again)[0]!.min_raters).toBe(1);
    const [bare] = candidateStats([run('r1', 'c-one', [result('a', { output_refs: [] })])], []);
    expect(bare).toMatchObject({ outputs: 1, min_raters: 0, median_rating: null });
    expect(judgeCandidate(bare!).enough_ratings).toBe(false);
  });

  it('one moved window from any rater, and one picture rated 1 twice, are counted and fail', () => {
    const [a, b] = [outputRef('r1', 'a', 0), outputRef('r1', 'b', 0)];
    const [s] = candidateStats(
      [run('r1', 'standard-1k', [result('a'), result('b')])],
      [
        ...three(a, [5, 5]),
        rate(a, 'rater-2', 5, { flags: ['window_moved', 'furniture_floating'] }),
        ...three(b, [1, 1, 5]),
      ],
    );
    expect(s).toMatchObject({ openings_moved: 1, rated_one_by_two: 1 });
    expect(judgeCandidate(s!).verdicts).toMatchObject({ 'AI-Q1': 'FAIL', 'AI-Q2': 'FAIL' });
  });

  it('a style counts as identified only when most raters picked it', () => {
    const [a, b] = [outputRef('r1', 'a', 0), outputRef('r1', 'b', 0)];
    const wrong = { style_right: false };
    const [s] = candidateStats(
      [run('r1', 'c-one', [result('a'), result('b')])],
      [
        ...three(a),
        rate(b, 'rater-0', 4),
        rate(b, 'rater-1', 4, wrong),
        rate(b, 'rater-2', 4, wrong),
      ],
    );
    expect(s!.style_identified_rate).toBe(0.5);
    expect(judgeCandidate(s!).verdicts['AI-Q3']).toBe('FAIL');
  });

  it('structure leaves conceptual cases out; failures keep their reason, a silent one is counted', () => {
    const full = (i01: 'pass' | 'below') => ({
      i01_f1: 0.5,
      i01_f1_final: null,
      i02_ssim: null,
      i02_ssim_final: null,
      i03_mad: null,
      method: { i01: 'a', i02: 'b', i03: 'c', work_width: 512, band_px: 3 },
      thresholds_version: 't',
      verdict: { i01, i02: 'not_computed' as const, i03: 'not_computed' as const },
      outside_mark: null,
      compared_with: 'input' as const,
      elapsed_ms: 1,
      computed_at: '2026-12-27T00:00:00.000Z',
    });
    const failed = { status: 'failed' as const, output_refs: [] };
    const [s] = candidateStats(
      [
        run('r1', 'c-one', [
          result('a', { preservation_checks: full('pass') }),
          result('b', { preservation_checks: full('below') }),
          result('c', { preservation: 'conceptual', preservation_checks: full('below') }),
          result('d', { ...failed, error_code: 'TIMEOUT' }),
          result('e', { ...failed, error_code: null }),
        ]),
      ],
      [],
    );
    expect(s).toMatchObject({
      structure_pass_rate: 0.5,
      failed: 2,
      silent_failures: 1,
      reliability_rate: 0.8,
      outputs: 3,
    });
  });

  it('pictures carry an opaque ref, and the style the brief names', () => {
    const [p] = roundPictures([run('r1', 'c-one', [result('a')])]);
    expect(p).toMatchObject({ style: 'japandi', candidate: 'c-one' });
    expect(p!.ref).toMatch(/^[0-9a-f]{20}$/);
    const none = roundPictures([
      run('r1', 'c-one', [
        result('a', { brief: 'Paint the wall.' }),
        result('b', { kind: 'edit' }),
      ]),
    ]);
    expect(none.map((x) => x.style)).toEqual([null, null]);
  });

  it('the median of an even count is the middle of the two', () => {
    expect(median([1, 4, 5, 3])).toBe(3.5);
    expect(median([])).toBeNull();
  });
});
