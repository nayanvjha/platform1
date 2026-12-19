import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { BENCHMARK_HOME } from '@tatva/design';
import { goldenPlanFixtures } from '@tatva/design/dist/plan/baseline/plan-fixtures.js';
import { describe, expect, it } from 'vitest';
import { checkConsistency, type ConsistencyReport } from './export-consistency';

/**
 * PS-04 part 9 (FR-6, AC-1, AC-2): one report for GLB, IFC and DXF on the benchmark home and every
 * golden plan. `PS_CONSISTENCY_REPORT=<file>` saves the JSON (CI keeps it as an artifact). A
 * failing plan is named with the format and the id or distance that failed.
 */
const plans = [
  ['benchmark home', BENCHMARK_HOME] as const,
  ...goldenPlanFixtures()
    .filter((f) => f.scene.walls.length > 0)
    .map((f) => [f.name, f.scene] as const),
];

describe('export consistency report (PS-04 part 9)', () => {
  const reports: ConsistencyReport[] = [];

  it.each(plans)(
    '%s: GLB, IFC and DXF agree with the plan, ids and hash included',
    async (name, scene) => {
      const r = await checkConsistency(scene, name);
      reports.push(r);
      const failures = [r.glb, r.ifc, r.dxf].flatMap((f) => f.failures);
      expect(failures, name).toEqual([]);
    },
  );

  it('writes the JSON report when asked', () => {
    const file = process.env.PS_CONSISTENCY_REPORT;
    if (!file) return;
    mkdirSync(dirname(file), { recursive: true });
    const sorted = [...reports].sort((a, b) => a.plan.localeCompare(b.plan));
    writeFileSync(
      file,
      `${JSON.stringify({ plans: sorted.length, failing: sorted.filter((p) => !p.ok).map((p) => p.plan), reports: sorted }, null, 2)}\n`,
    );
    expect(sorted.length).toBe(plans.length);
  });

  it('catches a lost DXF id (mutation: the id of one wall piece is blanked) and says which', async () => {
    const dropOne = (text: string) => {
      const first = /1000\n([^\n]+)\n/.exec(text)![1]!;
      return text.split(`1000\n${first}\n`).join('1000\nblanked\n');
    };
    const r = await checkConsistency(BENCHMARK_HOME, 'benchmark home', { dxf: dropOne });
    expect(r.ok).toBe(false);
    expect(r.dxf.missing_ids.length).toBeGreaterThan(0);
    expect(r.dxf.failures.join(' ')).toContain('ids missing');
  });

  it('catches an IFC that lost its hash and a wall Tag (remove the wiring)', async () => {
    const strip = (text: string) =>
      text
        .replace(/ Tatva geometry_hash [0-9a-f]{64}[^']*/, '')
        .replace(/('[^']*',\$,\$)/, '$,$,$');
    const r = await checkConsistency(BENCHMARK_HOME, 'benchmark home', { ifc: strip });
    expect(r.ifc.hash_in_file).toBe(false);
    expect(r.ok).toBe(false);
  });
});
