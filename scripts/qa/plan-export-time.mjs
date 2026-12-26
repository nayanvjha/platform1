#!/usr/bin/env node
// PS-04 AC-6: what naming the geometry hash adds to exporting the benchmark home. Every round makes
// the same files without and then with the hash, in turn, so a busy machine slows both alike; the
// figure is the median of the rounds. It reports, it does not judge: timing is no pass or fail in CI.
// usage: pnpm --filter @tatva/design build && node scripts/qa/plan-export-time.mjs [rounds]
import { performance } from 'node:perf_hooks';
import {
  BENCHMARK_HOME as home,
  planDxfByLevel,
  planIfc,
  planSvg,
  planToGlb,
  sceneGeometryHash,
} from '../../packages/design/dist/index.js';

const at = { generated_at: '2026-12-26T00:00:00Z' };
const named = (h) => (h ? { geometry_hash: h } : {});
const files = {
  svg: (h) => planSvg(home, named(h)),
  dxf: (h) => planDxfByLevel(home, named(h)),
  ifc: (h) => planIfc(home, { ...at, ...named(h) }),
  glb: (h) => planToGlb(home, new Map(), new Map(), h),
};
const sets = { ...Object.fromEntries(Object.entries(files).map(([k, f]) => [k, [f]])) };
sets['all four, one hash'] = Object.values(files);

const median = (xs) => xs.sort((a, b) => a - b)[Math.floor(xs.length / 2)];
const rounds = Number(process.argv[2] ?? 400);
for (const [name, make] of Object.entries(sets)) {
  const off = [];
  const on = [];
  for (let i = -100; i < rounds; i++) {
    let t = performance.now();
    for (const f of make) f();
    const without = performance.now() - t;
    t = performance.now();
    const h = await sceneGeometryHash(home);
    for (const f of make) f(h);
    if (i >= 0) {
      off.push(without);
      on.push(performance.now() - t);
    }
  }
  const [a, b] = [median(off), median(on)];
  console.log(
    `${name}: ${a.toFixed(2)} ms, with the hash ${b.toFixed(2)} ms (+${((b / a - 1) * 100).toFixed(0)}%)`,
  );
}
