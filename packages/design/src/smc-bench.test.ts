import { SMC_METRICS, SmcBaseline, SmcGradedQueries, SmcMetricId } from '@tatva/contracts';
import { describe, expect, it } from 'vitest';
import {
  brokenHardRules,
  filterScores,
  maskIou,
  moodboardBreaches,
  ndcgAt,
  pageSimilarity,
  precisionAt,
  recallAt,
  timing,
} from './smc-bench';

/** SMC-27: every scorer against numbers worked out by hand. */
describe('scorers', () => {
  it('nDCG: the best order is 1, and a swap costs what the formula says', () => {
    const g = { a: 3, b: 1 };
    expect(ndcgAt(['a', 'b'], g)).toBe(1);
    // Gains 7 and 1; discounts 1 and 1 / log2(3) = 0.63093. (1 + 4.41651) / (7 + 0.63093).
    expect(ndcgAt(['b', 'a'], g)).toBeCloseTo(0.70981, 4);
    expect(ndcgAt(['x'], g)).toBe(0);
    expect(ndcgAt(['a'], {})).toBe(0);
    // Only the first k places count.
    expect(ndcgAt(['x', 'a'], g, 1)).toBe(0);
  });

  it('precision and recall', () => {
    const g = { a: 3, b: 2, c: 1 };
    expect(precisionAt(['a', 'c', 'b', 'x'], g, 4)).toBe(0.5);
    // A short page is not a better page.
    expect(precisionAt(['a'], g, 10)).toBe(0.1);
    expect(recallAt(['x', 'a'], ['a', 'b'])).toBe(0.5);
    expect(recallAt(['x', 'a'], ['a'], 1)).toBe(0);
  });

  it('mask overlap', () => {
    expect(maskIou([true, true, false, false], [true, false, true, false])).toBeCloseTo(1 / 3);
    expect(maskIou([false], [false])).toBe(1);
    expect(() => maskIou([true], [])).toThrow('size');
  });

  it('near copies and the average similarity of a page', () => {
    const s = pageSimilarity([
      [1, 0],
      [2, 0],
      [0, 1],
    ]);
    expect(s.near_duplicates).toBe(1);
    expect(s.mean).toBeCloseTo(1 / 3);
  });

  it('timings give the median and the 95th percentile, and refuse an empty list', () => {
    const v = Array.from({ length: 20 }, (_, i) => i + 1);
    expect(timing(v)).toEqual({ value: 10, p95: 19, samples: 20 });
    expect(() => timing([])).toThrow('no samples');
  });

  it('filters: exact sets in any order, and values outside the lists', () => {
    const allowed = { room: ['kitchen', 'living'], style: ['japandi'] };
    const r = filterScores(
      [
        {
          expected: { room: ['kitchen', 'living'] },
          parsed: { room: ['living', 'kitchen'] },
        },
        { expected: { style: ['japandi'] }, parsed: { style: ['brutalist'] } },
      ],
      allowed,
    );
    expect(r).toEqual({ exact: 0.5, outside: 1 });
  });
});

describe('hard rules', () => {
  it('a made board with one invented item, or a price it may not show, is caught', () => {
    const ok = { offered: ['sofa', 'lamp'], prices_allowed: false };
    expect(
      moodboardBreaches([{ ...ok, placed: [{ source_id: 'sofa' }, { source_id: 'lamp' }] }]),
    ).toEqual({ invented: 0, prices: 0 });
    expect(
      moodboardBreaches([
        { ...ok, placed: [{ source_id: 'a chair nobody sells' }, { source_id: null }] },
        { ...ok, placed: [{ source_id: 'sofa', price_shown: true }] },
        { ...ok, prices_allowed: true, placed: [{ source_id: 'sofa', price_shown: true }] },
      ]),
    ).toEqual({ invented: 2, prices: 1 });
  });

  const absent = (skip: SmcMetricId[]) =>
    SmcMetricId.options
      .filter((m) => !skip.includes(m))
      .map((metric) => ({ metric, state: 'absent' as const, reason: 'not built' }));
  const row = (metric: SmcMetricId, value: number, c = 'fixture') => ({
    metric,
    state: 'measured' as const,
    case: c,
    value,
    samples: 1,
    data_set: 'fixture',
  });
  const baseline = (results: unknown[]) => ({
    version: 1,
    commit: 'a'.repeat(40),
    ran_at: '2026-12-16T00:00:00.000Z',
    environment: 'unit test',
    gate_values: 'not_recorded',
    results,
  });

  it('only a broken hard rule fails a run; a slow value does not', () => {
    const b = SmcBaseline.parse(
      baseline([
        ...absent(['moodboard_invented_items', 'editor_input_to_paint_ms', 'axe_serious']),
        row('moodboard_invented_items', 1),
        row('editor_input_to_paint_ms', 9_999),
        row('axe_serious', 0),
      ]),
    );
    expect(brokenHardRules(b.results).map((r) => r.metric)).toEqual(['moodboard_invented_items']);
    for (const m of ['filters_outside_lists', 'editor_lost_ops', 'qa_unverified_answers'] as const)
      expect(SMC_METRICS[m].must_be).toBe(0);
  });

  it('a run names every metric once: none missing, none both, no case twice, no gate value', () => {
    const all = absent([]);
    expect(SmcBaseline.safeParse(baseline(all)).success).toBe(true);
    expect(SmcBaseline.safeParse(baseline(all.slice(1))).success).toBe(false);
    expect(SmcBaseline.safeParse(baseline([...all, row('axe_serious', 0)])).success).toBe(false);
    const twice = [...absent(['axe_serious']), row('axe_serious', 0), row('axe_serious', 0)];
    expect(SmcBaseline.safeParse(baseline(twice)).success).toBe(false);
    expect(
      SmcBaseline.safeParse({ ...baseline(all), gate_values: { axe_serious: 0 } }).success,
    ).toBe(false);
  });

  it('a graded set needs two people and one grade from each', () => {
    const id = '00000000-0000-4000-8000-000000000001';
    const set = (graders: string[], grades: number[]) =>
      SmcGradedQueries.safeParse({
        set: 'smc-search/v1',
        graders: graders.map((name) => ({ name })),
        queries: [{ id: 'q1', text: 'small pooja corner', grades: { [id]: grades } }],
      }).success;
    expect(set(['Grader One', 'Grader Two'], [3, 2])).toBe(true);
    expect(set(['Grader One'], [3])).toBe(false);
    expect(set(['Grader One', 'grader one'], [3, 2])).toBe(false);
    expect(set(['Grader One', 'Grader Two'], [3])).toBe(false);
  });
});
