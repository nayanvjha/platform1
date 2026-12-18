import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { goldenPlanFixtures } from './plan-fixtures';
import { compareBaselines, runBaseline, stableJson, type BaselineReport } from './run-baseline';

/**
 * PS-01: the Plan Studio regression baseline. The committed report is
 * `packages/design/benchmark/baseline-ps/baseline.json`; this test fails a pull request that
 * changes plan results without a reason (see the README there). Refresh, only in a pull request that
 * names the reason: `PS_BASELINE_WRITE=1 pnpm --filter @tatva/design exec vitest run
 * src/plan/baseline/run-baseline.test.ts`.
 */
const DIR = join(__dirname, '..', '..', '..', 'benchmark', 'baseline-ps');
const FILE = join(DIR, 'baseline.json');
const CHANGES = join(DIR, 'CHANGES.md');

describe('PS-01 baseline report', () => {
  const first = stableJson(runBaseline());

  it('is byte-identical across two runs, with sorted keys', () => {
    expect(stableJson(runBaseline())).toBe(first);
    const parsed = JSON.parse(first) as BaselineReport;
    expect(Object.keys(parsed)).toEqual([...Object.keys(parsed)].sort());
  });

  it('covers the benchmark home and every golden plan', () => {
    const ids = (JSON.parse(first) as BaselineReport).plans.map((p) => p.plan_id);
    expect(ids).toContain('benchmark-home');
    for (const f of goldenPlanFixtures()) expect(ids).toContain(f.name);
  });

  it('compare: passes on identical input and lists a deleted wall, a new rule and an export change', () => {
    const before = JSON.parse(first) as BaselineReport;
    expect(compareBaselines(before, before)).toEqual([]);
    const after = JSON.parse(first) as BaselineReport;
    const p = after.plans.find((x) => x.plan_id === 'one-room')!;
    p.walls -= 1;
    p.rule_ids = [...p.rule_ids, 'PL-NEW-01'];
    p.exports.dxf.sha256 = '0'.repeat(64);
    const listed = compareBaselines(before, after);
    expect(listed).toEqual([
      'one-room: gains finding rule PL-NEW-01',
      'one-room: loses 1 wall(s)',
      'one-room: dxf export changed with no reason in CHANGES.md',
    ]);
    // A CHANGES.md line naming the plan and the format accepts that export change only.
    expect(compareBaselines(before, after, 'one-room dxf: header tidy (PR 999)')).toHaveLength(2);
  });

  it('matches the committed baseline (CI gate; refresh only with a reason)', () => {
    if (process.env.PS_BASELINE_WRITE === '1') writeFileSync(FILE, first);
    expect(existsSync(FILE)).toBe(true);
    const committed = JSON.parse(readFileSync(FILE, 'utf8')) as BaselineReport;
    const changes = existsSync(CHANGES) ? readFileSync(CHANGES, 'utf8') : '';
    expect(compareBaselines(committed, JSON.parse(first) as BaselineReport, changes)).toEqual([]);
  });
});
