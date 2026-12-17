import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import contracts from '../packages/contracts/dist/index.js';
import { REASONS, main, renderMarkdown, buildBaseline } from './smc-bench-report.mjs';

const row = (metric, value, c = 'fixture') => ({
  metric,
  state: 'measured',
  case: c,
  value,
  samples: 3,
  data_set: 'fixture',
});
const run = (results) => {
  const dir = mkdtempSync(join(tmpdir(), 'smc-bench-'));
  try {
    writeFileSync(join(dir, 'smc-one.json'), JSON.stringify({ suite: 'smc-one', results }));
    const code = main([dir, 'unit test']);
    return {
      code,
      json: JSON.parse(readFileSync(join(dir, 'baseline.json'), 'utf8')),
      md: readFileSync(join(dir, 'baseline.md'), 'utf8'),
    };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

test('a slow value is reported and passes; every other metric is absent with a reason', () => {
  const r = run([row('editor_input_to_paint_ms', 9999, '300 elements')]);
  assert.equal(r.code, 0);
  assert.equal(r.json.gate_values, 'not_recorded');
  const absent = r.json.results.filter((x) => x.state === 'absent');
  assert.equal(absent.length, contracts.SmcMetricId.options.length - 1);
  assert.ok(absent.every((x) => x.reason.length > 5 && !('value' in x)));
  assert.match(r.md, /300 elements \| 9999 ms .*gate value: not recorded/);
});

test('a broken hard rule fails the run and is named', () => {
  const r = run([row('moodboard_invented_items', 1)]);
  assert.equal(r.code, 1);
  assert.match(r.md, /moodboard_invented_items.*BROKEN/);
  assert.equal(run([row('moodboard_invented_items', 0)]).code, 0);
});

test('no suite, or no environment, is an error and not an empty baseline', () => {
  const dir = mkdtempSync(join(tmpdir(), 'smc-bench-'));
  assert.equal(main([dir, 'unit test']), 2);
  assert.equal(main([dir]), 2);
  rmSync(dir, { recursive: true, force: true });
});

test('the founder table lists every metric without a hard rule, and leaves it empty', () => {
  const b = buildBaseline([{ suite: 'smc-one', results: [row('axe_serious', 0)] }], {
    commit: 'a'.repeat(40),
    ranAt: '2026-12-16T00:00:00.000Z',
    environment: 'unit test',
  });
  const table = renderMarkdown(b).split('## For the founder')[1];
  assert.match(table, /\| `search_ndcg_at_10` \| {2}\| {2}\|/);
  assert.doesNotMatch(table, /axe_serious/);
});

test('a reason is kept only for a metric that exists', () => {
  for (const m of Object.keys(REASONS)) assert.ok(contracts.SmcMetricId.options.includes(m), m);
});
