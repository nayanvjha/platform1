import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { BENCHMARK_HOME, canonicalGeometry, sceneGeometryHash } from '@tatva/design';
import { goldenPlanFixtures } from '@tatva/design/dist/plan/baseline/plan-fixtures.js';
import {
  allCrossingPlan,
  angledHundredPlan,
  loop,
  planFrom,
  rotatedRect,
} from '@tatva/design/dist/plan/fixtures/angled-plans.js';
import { describe, expect, it } from 'vitest';
import { checkConsistency, type ConsistencyReport } from './export-consistency';

/**
 * PS-04 part 9 (FR-6, AC-1, AC-2): one report for GLB, IFC, DXF and SVG on the benchmark home and every
 * golden plan. `PS_CONSISTENCY_REPORT=<file>` saves the JSON (CI keeps it as an artifact). A
 * failing plan is named with the format and the id or distance that failed.
 */
const plans = [
  ['benchmark home', BENCHMARK_HOME] as const,
  ...goldenPlanFixtures()
    .filter((f) => f.scene.walls.length > 0)
    .map((f) => [f.name, f.scene] as const),
  ['angled hundred walls', angledHundredPlan()] as const,
  ['all crossing', allCrossingPlan(8)] as const,
  ['rotated room', planFrom(loop(rotatedRect([0, 0], 4_000, 3_000, 31)))] as const,
];

describe('export consistency report (PS-04 part 9)', () => {
  const reports: ConsistencyReport[] = [];

  it.each(plans)(
    '%s: GLB, IFC, DXF and SVG agree with the plan, ids and hash included',
    async (name, scene) => {
      const r = await checkConsistency(scene, name);
      reports.push(r);
      const failures = [r.glb, r.ifc, r.dxf, r.svg].flatMap((f) => f.failures);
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

  it('AC-7: web-ifc (MPL-2.0) is a test tool: no app or package source imports it, no package ships it', () => {
    const root = join(__dirname, '..', '..', '..');
    for (const area of ['apps', 'packages'])
      for (const name of readdirSync(join(root, area))) {
        const dir = join(root, area, name);
        if (!existsSync(join(dir, 'package.json'))) continue;
        const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as {
          dependencies?: Record<string, string>;
        };
        expect(Object.keys(pkg.dependencies ?? {}), name).not.toContain('web-ifc');
        for (const f of existsSync(join(dir, 'src'))
          ? readdirSync(join(dir, 'src'), { recursive: true, encoding: 'utf8' })
          : [])
          if (/\.(ts|tsx|mjs)$/.test(f) && !f.includes('.test.'))
            expect(readFileSync(join(dir, 'src', f), 'utf8'), `${name}/src/${f}`).not.toMatch(
              /(from|import|require)\s*\(?\s*['"]web-ifc/,
            );
      }
  });

  it('AC-4: one DXF vertex moved 5 mm is caught, and the element is named', async () => {
    const id = canonicalGeometry(BENCHMARK_HOME).find((c) => c.kind === 'wall_piece')!.id;
    const nudge = (text: string) => {
      const lines = text.split('\n');
      // The first line entity that names the piece in its extended data: its first x, 5 mm on.
      const named = lines.findIndex((l, i) => l === id && lines[i - 1] === '1000');
      const x = lines.lastIndexOf('10', named) + 1;
      lines[x] = String(Number(lines[x]) + 5);
      return lines.join('\n');
    };
    const r = await checkConsistency(BENCHMARK_HOME, 'benchmark home', { dxf: nudge });
    expect(r.dxf.failures).toEqual([expect.stringContaining(`wall_piece:${id} is `)]);
    expect(r.dxf.max_vertex_diff_mm).toBeGreaterThan(1);
  });

  it('AC-4: one SVG wall drawn 5 mm wide of its place is caught and named', async () => {
    let id = '';
    const nudge = (text: string) =>
      id
        ? text
        : text.replace(/<polygon\b[^>]*data-wall-id="([^"]+)"[^>]*>/, (tag, wall: string) => {
            id = wall;
            return tag.replace(/points="([-\d.]+)/, (_, x) => `points="${Number(x) + 5}`);
          });
    const r = await checkConsistency(BENCHMARK_HOME, 'benchmark home', { svg: nudge });
    expect(id).not.toBe('');
    expect(r.svg.failures).toEqual([expect.stringContaining(`wall:${id} is `)]);
  });

  it('a moved door is a different geometry (it was the same hash before openings counted)', async () => {
    const door = BENCHMARK_HOME.openings[0]!;
    const moved = {
      ...BENCHMARK_HOME,
      openings: BENCHMARK_HOME.openings.map((o) =>
        o.id === door.id ? { ...o, offset_mm: o.offset_mm + 50 } : o,
      ),
    };
    expect(await sceneGeometryHash(moved)).not.toBe(await sceneGeometryHash(BENCHMARK_HOME));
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
