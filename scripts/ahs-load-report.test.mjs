import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import {
  ESTIMATES,
  buildReport,
  main,
  pair,
  parseArgs,
  parseCsv,
  parseJobRows,
  renderMarkdown,
  verdict,
} from './ahs-load-report.mjs';
import { UsageError } from './ahs-load.mjs';

const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const sample = (step, n, kind = 'to_done_fresh', ms = 900, ok = true) => ({
  step,
  vu: 0,
  kind,
  ms,
  status: 200,
  ok,
  job_id: id(n),
});
const row = (n, over = {}) => ({
  job_id: id(n),
  status: 'done',
  error_code: null,
  executor_id: 'manifold',
  cache_copy: false,
  queue_ms: 50,
  wall_ms: 30,
  cpu_ms: 25,
  peak_rss_kb: 90_000,
  total_ms: 300,
  cancel_asked: false,
  ...over,
});
const results = (samples, extra = {}) => ({
  scenario: 'S1',
  host: 'edge-staging-32ac.up.railway.app',
  started_at: '2026-12-14T10:00:00.000Z',
  finished_at: '2026-12-14T10:30:00.000Z',
  limits: { maxErrorRate: 0.01 },
  samples,
  stopped: null,
  ...extra,
});

test('CSV: quotes, doubled quotes, CRLF and a blank last line', () => {
  assert.deepEqual(parseCsv('a,b\r\n"x,1","he said ""hi"""\r\n\r\n'), [
    ['a', 'b'],
    ['x,1', 'he said "hi"'],
  ]);
});

test('a simplified build is a build, even when an older query flagged it as a cache copy', () => {
  const rows = parseJobRows(
    JSON.stringify([
      row(1, { executor_id: 'ts-box', cache_copy: true, wall_ms: 0, cpu_ms: null }),
      row(2, { executor_id: 'ts-box', cache_copy: true, wall_ms: null, cpu_ms: null }),
    ]),
  );
  assert.deepEqual(
    rows.map((r) => r.cache_copy),
    [false, true],
  );
  const r = buildReport(results([sample(1, 1), sample(1, 2, 'to_done_cached', 90)]), rows);
  assert.equal(r.counts.built, 1);
  assert.equal(r.counts.cache_copies, 1);
  assert.equal(r.simplified_builds, 1);
});

test('the SQL calls a job a cache copy only when it has no run time at all', () => {
  const sql = readFileSync(new URL('../infra/load/sql/ahs-geom-load.sql', import.meta.url), 'utf8');
  const flags = sql.split('\n').filter((l) => l.includes('AS cache_copy'));
  assert.equal(flags.length, 2);
  for (const l of flags) assert.match(l, /wall_ms IS NULL AND cpu_ms IS NULL AND status = 'done'/);
});

test('job rows from psql CSV: types, booleans and empty values', () => {
  const csv = [
    'job_id,status,error_code,executor_id,cache_copy,queue_ms,wall_ms,cpu_ms,peak_rss_kb,exit_code,total_ms,cancel_asked',
    `${id(1).toUpperCase()},done,,manifold,f,120,40,35,88000,0,400,f`,
    `${id(2)},done,,manifold,t,5,,,,,9,f`,
  ].join('\n');
  const [a, b] = parseJobRows(csv);
  assert.equal(a.job_id, id(1));
  assert.equal(a.queue_ms, 120);
  assert.equal(a.cache_copy, false);
  assert.equal(a.error_code, null);
  assert.equal(b.cache_copy, true);
  assert.equal(b.wall_ms, null);
});

test('job rows from JSON (array or {rows}) and refusals', () => {
  assert.equal(parseJobRows(JSON.stringify([row(1)])).length, 1);
  assert.equal(parseJobRows(JSON.stringify({ rows: [row(1), row(2)] })).length, 2);
  assert.throws(() => parseJobRows(''), UsageError);
  assert.throws(() => parseJobRows('{not json'), UsageError);
  assert.throws(() => parseJobRows('a,b\n1,2'), /job_id/);
  assert.throws(() => parseJobRows(JSON.stringify([{ status: 'done' }])), /job_id/);
  assert.throws(() => parseJobRows('{"x":1}'), /array of rows/);
});

test('pair uses the nearest rank and ignores non numbers', () => {
  assert.deepEqual(pair([]), { n: 0, p50: null, p95: null });
  const p = pair([10, 20, 30, 40, NaN, 50, 60, 70, 80, 90, 100]);
  assert.equal(p.n, 10);
  assert.equal(p.p50, 50);
  assert.equal(p.p95, 100);
});

test('verdict: met only when both p50 and p95 are within; not measured with no data', () => {
  const est = { p50: 100, p95: 1000 };
  assert.equal(verdict({ n: 3, p50: 100, p95: 1000 }, est), 'met');
  assert.equal(verdict({ n: 3, p50: 101, p95: 900 }, est), 'not met');
  assert.equal(verdict({ n: 3, p50: 50, p95: 1001 }, est), 'not met');
  assert.equal(verdict({ n: 0, p50: null, p95: null }, est), 'not measured');
});

test('join: built jobs are measured, cache copies and failures are counted apart', () => {
  const samples = [
    sample(1, 1),
    sample(1, 2),
    sample(1, 3, 'to_done_cached', 80),
    sample(1, 4, 'to_done_fresh', 30_000, false),
    sample(1, 5),
  ];
  const rows = [
    row(1, { queue_ms: 80, wall_ms: 40 }),
    row(2, { queue_ms: 120, wall_ms: 60 }),
    row(3, { cache_copy: true, queue_ms: 1, wall_ms: null }),
    row(4, { status: 'failed', error_code: 'GEOM_TIMEOUT', wall_ms: null }),
    row(99),
  ];
  const r = buildReport(results(samples), rows);
  assert.equal(r.counts.harness_jobs, 5);
  assert.equal(r.counts.joined, 4);
  assert.equal(r.counts.missing_on_server, 1);
  assert.equal(r.counts.server_rows_not_from_this_run, 1);
  assert.equal(r.counts.built, 2);
  assert.equal(r.counts.cache_copies, 1);
  assert.equal(r.counts.failed, 1);
  assert.deepEqual(r.failed_codes, { GEOM_TIMEOUT: 1 });
  const queue = r.rows.find((x) => x.key === 'queue_wait');
  assert.deepEqual([queue.measured.n, queue.measured.p50, queue.measured.p95], [2, 80, 120]);
  assert.equal(queue.verdict, 'met');
  assert.equal(queue.p50, ESTIMATES.queue_wait.p50);
  assert.deepEqual(r.informational.client_to_done_cached, { n: 1, p50: 80, p95: 80 });
});

test('verdict not met when the server p95 passes the estimate', () => {
  const samples = [sample(1, 1), sample(1, 2), sample(1, 3)];
  const rows = [row(1, { queue_ms: 90 }), row(2, { queue_ms: 95 }), row(3, { queue_ms: 4_000 })];
  const r = buildReport(results(samples), rows);
  const queue = r.rows.find((x) => x.key === 'queue_wait');
  assert.equal(queue.measured.p95, 4_000);
  assert.equal(queue.verdict, 'not met');
  assert.equal(r.capacity.highest_passing_step, null);
});

test('message to preview is never measured here and says why', () => {
  const r = buildReport(results([sample(1, 1)]), [row(1)]);
  const m = r.rows.find((x) => x.key === 'message_to_preview');
  assert.equal(m.verdict, 'not measured');
  assert.match(m.note, /calls a model/);
});

test('capacity: the highest step with an error rate at most 1 % and numbers within the estimates', () => {
  const samples = [
    sample(1, 1),
    sample(5, 2),
    sample(5, 3),
    sample(10, 4),
    sample(10, 5, 'to_done_fresh', 30_000, false),
  ];
  const rows = [row(1), row(2), row(3), row(4), row(5, { status: 'failed', wall_ms: null })];
  const r = buildReport(results(samples), rows);
  assert.deepEqual(
    r.steps.map((s) => [s.step, s.capacity_ok]),
    [
      [1, true],
      [5, true],
      [10, false],
    ],
  );
  assert.equal(r.capacity.highest_passing_step, 5);
});

test('the ts-box executor is called out as not a Manifold measurement', () => {
  const r = buildReport(results([sample(1, 1)]), [row(1, { executor_id: 'ts-box' })]);
  assert.equal(r.simplified_builds, 1);
  assert.match(renderMarkdown(r), /ts-box executor: that is simplified 3D/);
});

test('a file that is not a harness result is refused', () => {
  assert.throws(() => buildReport({}, []), UsageError);
  assert.throws(() => buildReport(null, []), UsageError);
});

test('markdown shows the table, the verdicts and the estimate label', () => {
  const r = buildReport(results([sample(1, 1)]), [row(1)]);
  const md = renderMarkdown(r);
  assert.match(md, /\| Queue wait \| 1 \| 50 ms \| 100 ms \| 50 ms \| 1000 ms \| met \|/);
  assert.match(md, /Message to preview.*not measured/);
  assert.match(md, /not measurements/);
  assert.doesNotMatch(md, /\u2014/);
});

test('flags: all three are required, nothing else is known', () => {
  assert.throws(() => parseArgs([]), /--results/);
  assert.throws(() => parseArgs(['--results', 'a', '--jobs', 'b']), UsageError);
  assert.throws(() => parseArgs(['--results', 'a', '--jobs', 'b', '--out', 'c', '--x']), /Unknown/);
  assert.deepEqual(parseArgs(['--results', 'a', '--jobs', 'b', '--out', 'c']), {
    results: 'a',
    jobs: 'b',
    out: 'c',
  });
});

test('main writes JSON and Markdown outside the repository, and refuses a folder inside it', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'ahs-report-'));
  const resFile = path.join(dir, 'results.json');
  const jobsFile = path.join(dir, 'jobs.csv');
  writeFileSync(resFile, JSON.stringify(results([sample(1, 1), sample(1, 2)])));
  writeFileSync(
    jobsFile,
    `job_id,status,error_code,executor_id,cache_copy,queue_ms,wall_ms,cpu_ms,peak_rss_kb,exit_code,total_ms,cancel_asked\n${id(1)},done,,manifold,f,70,30,20,80000,0,200,f\n${id(2)},done,,manifold,f,90,45,30,81000,0,260,f\n`,
  );
  const lines = [];
  const errors = [];
  const sink = { log: (s) => lines.push(s), error: (s) => errors.push(s) };
  const outDir = path.join(dir, 'out');
  assert.equal(main(['--results', resFile, '--jobs', jobsFile, '--out', outDir], sink), 0);
  const files = readdirSync(outDir).sort();
  assert.equal(files.length, 2);
  assert.ok(files[0].endsWith('.json') && files[1].endsWith('.md'));
  const json = JSON.parse(readFileSync(path.join(outDir, files[0]), 'utf8'));
  assert.equal(json.counts.built, 2);
  assert.ok(lines.some((l) => /Queue wait: p50 70 ms p95 90 ms \(n 2\) met/.test(l)));
  assert.doesNotMatch(readFileSync(path.join(outDir, files[1]), 'utf8'), /9000000/);

  const inside = path.resolve('scripts', 'tmp-report-out');
  assert.equal(main(['--results', resFile, '--jobs', jobsFile, '--out', inside], sink), 2);
  assert.match(errors.at(-1), /outside the repository/);
  assert.equal(
    main(['--results', path.join(dir, 'nope.json'), '--jobs', jobsFile, '--out', outDir], sink),
    2,
  );
  assert.match(errors.at(-1), /Cannot read the results file/);
});
