import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { goldenPlanFixtures } from './plan-fixtures';
import {
  angledPlanFixtures,
  compareBaselines,
  runBaseline,
  stableJson,
  type BaselineReport,
} from './run-baseline';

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

  it('covers the benchmark home, every golden plan file and the angled plans', () => {
    const ids = (JSON.parse(first) as BaselineReport).plans.map((p) => p.plan_id);
    expect(ids).toContain('benchmark-home');
    for (const f of [...goldenPlanFixtures(), ...angledPlanFixtures()])
      expect(ids).toContain(f.name);
    // AC-2: counted against the files, so a golden plan cannot be left out of the list.
    const golden = readdirSync(join(__dirname, '..', '__golden__')).filter(
      (f) => f.endsWith('.json') && !f.endsWith('.solid-ops.json'),
    );
    expect(ids).toHaveLength(golden.length + angledPlanFixtures().length + 1);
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

  it('keeps the four phone timings of the benchmark home beside the report (FR-5)', () => {
    const { device } = JSON.parse(readFileSync(FILE, 'utf8')) as BaselineReport;
    expect(device?.plan_id).toBe('benchmark-home');
    expect(Object.keys(device!.median_ms).sort()).toEqual([
      'open_3d',
      'plan_list_open',
      'plan_open_2d',
      'wall_save',
    ]);
    for (const ms of Object.values(device!.median_ms)) expect(ms).toBeGreaterThan(0);
  });

  it('matches the committed baseline (CI gate; refresh only with a reason)', () => {
    if (process.env.PS_BASELINE_WRITE === '1') {
      // The phone timings are measured, not worked out here, so a refresh keeps them.
      const { device } = JSON.parse(readFileSync(FILE, 'utf8')) as BaselineReport;
      const made = JSON.parse(first) as BaselineReport;
      writeFileSync(FILE, stableJson(device ? { ...made, device } : made));
    }
    expect(existsSync(FILE)).toBe(true);
    // FR-3: the report as a file, with when and where it was made kept outside the compared body.
    if (process.env.PS_BASELINE_REPORT)
      writeFileSync(
        process.env.PS_BASELINE_REPORT,
        stableJson({
          commit: process.env.GITHUB_SHA ?? 'local',
          date: new Date().toISOString(),
          node: process.version,
          report: JSON.parse(first),
        }),
      );
    // FR-4: `PS_BASELINE_COMPARE=<file>` compares with another report instead of the committed one.
    const against = process.env.PS_BASELINE_COMPARE ?? FILE;
    const committed = JSON.parse(readFileSync(against, 'utf8')) as BaselineReport;
    const changes = existsSync(CHANGES) ? readFileSync(CHANGES, 'utf8') : '';
    expect(compareBaselines(committed, JSON.parse(first) as BaselineReport, changes)).toEqual([]);
  });
});
