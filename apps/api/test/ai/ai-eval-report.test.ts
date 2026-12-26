import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { describe, expect, it } from 'vitest';
import {
  chooseCandidate,
  judgeCandidate,
  reportText,
  type CandidateStats,
} from '../../scripts/ai-eval-report';

/** AI-11 (FR-5): verdicts against AI-Q1 to AI-Q8, cheapest PASS chosen, report only. */
const good = (over: Partial<CandidateStats> = {}): CandidateStats => ({
  candidate: 'nano-banana-2.1-1k',
  median_rating: 4,
  rated_one_by_two: 0,
  openings_moved: 0,
  structure_pass_rate: 0.9,
  style_identified_rate: 0.85,
  reliability_rate: 0.97,
  silent_failures: 0,
  p50_ms: 20_000,
  p95_ms: 40_000,
  mean_cost_paise: 345,
  outputs: 90,
  ...over,
});

describe('AI-11 eval report', () => {
  it('passes a candidate that meets every judged criterion', () => {
    expect(judgeCandidate(good()).pass).toBe(true);
  });

  it.each([
    ['AI-Q1', { median_rating: 3.5 }],
    ['AI-Q1', { rated_one_by_two: 1 }],
    ['AI-Q2', { openings_moved: 1 }],
    ['AI-Q3', { style_identified_rate: 0.79 }],
    ['AI-Q6', { silent_failures: 1 }],
    ['AI-Q7', { p95_ms: 45_001 }],
    ['AI-Q8', { mean_cost_paise: 501 }],
  ] as const)('%s fails on %o', (q, over) => {
    const r = judgeCandidate(good(over));
    expect(r.verdicts[q]).toBe('FAIL');
    expect(r.pass).toBe(false);
  });

  it('missing figures are NO DATA, never a pass', () => {
    const r = judgeCandidate(good({ median_rating: null, p50_ms: null }));
    expect(r.verdicts['AI-Q1']).toBe('NO DATA');
    expect(r.verdicts['AI-Q7']).toBe('NO DATA');
    expect(r.pass).toBe(false);
  });

  it('chooses the cheapest PASS, a tie going to the lower 95th percentile', () => {
    const { chosen } = chooseCandidate([
      good({ candidate: 'pro-2k', mean_cost_paise: 480 }),
      good({ candidate: 'flash-2k', mean_cost_paise: 345, p95_ms: 44_000 }),
      good({ candidate: 'nano-1k', mean_cost_paise: 345, p95_ms: 30_000 }),
      good({ candidate: 'cheap-bad', mean_cost_paise: 100, median_rating: 3 }),
    ]);
    expect(chosen).toBe('nano-1k');
  });

  it('says report only and never changes routing itself', () => {
    const text = reportText([good()]);
    expect(text).toContain('REPORT ONLY until D-AIB-10');
    expect(text).toContain('staff change of ai.routes');
    expect(reportText([good({ median_rating: 2 })])).toContain('keep the current route');
  });

  it('AC-8: the script run twice on the same stored results prints an identical table', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'ai-eval-report-'));
    try {
      const path = join(dir, 'stats.json');
      const candidates = [
        good({ candidate: 'pro-2k', mean_cost_paise: 480 }),
        good({ candidate: 'nano-1k', p95_ms: 30_000 }),
        good({ candidate: 'no-ratings', median_rating: null }),
      ];
      await writeFile(path, JSON.stringify({ candidates }));
      const print = async () =>
        (
          await promisify(execFile)(process.execPath, [
            join(__dirname, '../../scripts/ai-eval-report.ts'),
            path,
          ])
        ).stdout;
      const [first, second] = [await print(), await print()];
      expect(first).toContain('Chosen (cheapest PASS): nano-1k');
      expect(first).toBe(`${reportText(candidates)}\n`);
      const hash = (t: string) => createHash('sha256').update(t).digest('hex');
      expect(hash(second)).toBe(hash(first));
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }, 60_000);
});
