#!/usr/bin/env node
// AHS-P10.5 report joiner (built in AHS-P11.2). Reads files only: it makes no request.
//
// It joins the load harness results (`scripts/ahs-load.mjs`, one JSON file) with query 3 of
// `infra/load/sql/ahs-geom-load.sql` (one row per harness job, exported by the person who ran it as
// CSV from `psql --csv` or as a JSON array), then writes a JSON and a Markdown report that put the
// measured p50 and p95 beside the doc 30 section 6 estimates, each with a verdict: met, not met, or
// not measured. Every estimate below is an estimate (doc 30 section 6), not a measurement.
//
// Usage (from tatva-platform):
//   node scripts/ahs-load-report.mjs --results <ahs-load-S1-...json> --jobs <query3.csv|json> \
//        --out <folder outside the repository>
// The results hold job ids and timings only (no phone, code or token); the report keeps it so.
// Exit codes: 0 written, 2 usage or input error.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { UsageError, percentile, resolveOut } from './ahs-load.mjs';

/** Doc 30 section 6 estimates (milliseconds), as the AHS-P10.5 report states them. */
export const ESTIMATES = Object.freeze({
  queue_wait: { label: 'Queue wait', p50: 100, p95: 1_000 },
  geometry_eval: { label: 'Geometry eval (10 s kill)', p50: 50, p95: 600 },
  message_to_preview: { label: 'Message to preview', p50: 8_000, p95: 20_000 },
});

const num = (v) => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};
const bool = (v) => v === true || v === 't' || v === 'true' || v === 'TRUE' || v === '1';
const round = (v) => (v === null || v === undefined ? null : Math.round(v));

/** One CSV line set (RFC 4180 quotes) into an array of arrays. */
export function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  const src = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < src.length; i += 1) {
    const c = src[i];
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') {
        field += '"';
        i += 1;
      } else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') {
      row.push(field);
      field = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i += 1;
      row.push(field);
      field = '';
      if (row.length > 1 || row[0] !== '') rows.push(row);
      row = [];
    } else field += c;
  }
  if (field !== '' || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

/** The server rows (query 3) from CSV or JSON text, with numbers and booleans typed. */
export function parseJobRows(text) {
  const t = text.trim();
  if (!t) throw new UsageError('The jobs file is empty.');
  let raw;
  if (t.startsWith('[') || t.startsWith('{')) {
    let parsed;
    try {
      parsed = JSON.parse(t);
    } catch {
      throw new UsageError('The jobs file is not valid JSON.');
    }
    raw = Array.isArray(parsed) ? parsed : parsed.rows;
    if (!Array.isArray(raw)) throw new UsageError('The jobs JSON must be an array of rows.');
  } else {
    const [head, ...body] = parseCsv(t);
    if (!head || !head.includes('job_id'))
      throw new UsageError('The jobs CSV needs a header row with a job_id column.');
    raw = body.map((r) => Object.fromEntries(head.map((h, i) => [h.trim(), r[i] ?? ''])));
  }
  return raw.map((r) => {
    if (!r || typeof r.job_id !== 'string' || !r.job_id)
      throw new UsageError('Every jobs row needs a job_id.');
    return {
      job_id: r.job_id.toLowerCase(),
      status: r.status ?? null,
      error_code: r.error_code === '' ? null : (r.error_code ?? null),
      executor_id: r.executor_id === '' ? null : (r.executor_id ?? null),
      // Nothing ran for a cache copy, so it keeps no run time at all. A `ts-box` build keeps its
      // run time but never a CPU time, and older query results flagged it as a copy: the row's own
      // times decide, not the flag.
      cache_copy: bool(r.cache_copy) && num(r.wall_ms) === null && num(r.cpu_ms) === null,
      queue_ms: num(r.queue_ms),
      wall_ms: num(r.wall_ms),
      cpu_ms: num(r.cpu_ms),
      peak_rss_kb: num(r.peak_rss_kb),
      total_ms: num(r.total_ms),
      cancel_asked: bool(r.cancel_asked),
    };
  });
}

/** p50 and p95 (nearest rank, as Postgres `percentile_disc`) of a list, with its count. */
export function pair(values) {
  const v = values.filter((x) => Number.isFinite(x));
  return { n: v.length, p50: percentile(v, 50), p95: percentile(v, 95) };
}

/** met when both measured values are within the estimates; not measured with no data. */
export function verdict(measured, est) {
  if (!measured.n || measured.p50 === null || measured.p95 === null) return 'not measured';
  return measured.p50 <= est.p50 && measured.p95 <= est.p95 ? 'met' : 'not met';
}

/**
 * Joins the two inputs (pure). `results` is the harness JSON; `rows` are the typed query 3 rows.
 * Only jobs the harness started count: a server row with no matching sample is "extra".
 */
export function buildReport(results, rows) {
  if (!results || !Array.isArray(results.samples))
    throw new UsageError('The results file is not a harness results file (no samples).');
  const byJob = new Map(rows.map((r) => [r.job_id, r]));
  const outcomes = results.samples.filter(
    (s) => (s.kind === 'to_done_fresh' || s.kind === 'to_done_cached') && s.job_id,
  );
  const joined = [];
  const missing = [];
  for (const s of outcomes) {
    const row = byJob.get(String(s.job_id).toLowerCase());
    if (row) joined.push({ step: s.step, kind: s.kind, client_ms: s.ms, client_ok: s.ok, row });
    else missing.push(s.job_id);
  }
  const seen = new Set(outcomes.map((s) => String(s.job_id).toLowerCase()));
  const extra = rows.filter((r) => !seen.has(r.job_id)).length;

  // A built job: finished done, not a cache copy. Cache copies and failures are counted apart.
  const built = joined.filter((j) => j.row.status === 'done' && !j.row.cache_copy);
  const failed = joined.filter((j) => j.row.status === 'failed');
  const cancelled = joined.filter((j) => j.row.status === 'cancelled');
  const copies = joined.filter((j) => j.row.status === 'done' && j.row.cache_copy);

  const measure = (key, pick, list) => {
    const m = pair(list.map(pick).filter((x) => x !== null));
    return { key, ...ESTIMATES[key], measured: m, verdict: verdict(m, ESTIMATES[key]) };
  };
  const steps = [...new Set(results.samples.map((s) => s.step))].sort((a, b) => a - b);
  const maxErr = results.limits?.maxErrorRate ?? 0.01;
  const perStep = steps.map((step) => {
    const mine = built.filter((j) => j.step === step);
    const q = measure('queue_wait', (j) => j.row.queue_ms, mine);
    const w = measure('geometry_eval', (j) => j.row.wall_ms, mine);
    const reqs = results.samples.filter((s) => s.step === step);
    const errors = reqs.filter((s) => !s.ok).length;
    const errorRate = reqs.length ? errors / reqs.length : null;
    const within = q.verdict === 'met' && w.verdict === 'met';
    return {
      step,
      requests: reqs.length,
      errors,
      error_rate: errorRate,
      built: mine.length,
      queue_wait: { ...q.measured, verdict: q.verdict },
      geometry_eval: { ...w.measured, verdict: w.verdict },
      client_to_done_fresh: pair(
        joined
          .filter((j) => j.step === step && j.kind === 'to_done_fresh' && j.client_ok)
          .map((j) => j.client_ms),
      ),
      capacity_ok: errorRate !== null && errorRate <= maxErr && within && mine.length > 0,
    };
  });
  // Capacity: the highest step reached whose own numbers pass (every step up to it ran in order).
  const okSteps = perStep.filter((s) => s.capacity_ok).map((s) => s.step);
  const executors = [...new Set(joined.map((j) => j.row.executor_id).filter(Boolean))].sort();

  return {
    part: 'AHS-P10.5 report (joiner built in AHS-P11.2)',
    labels: {
      estimates: 'doc 30 section 6 estimates; not measured values',
      percentile: 'nearest rank, the same rule as Postgres percentile_disc',
      client_time:
        'client time to done is at poll resolution; server queue and wall come from geometry_jobs',
    },
    run: {
      scenario: results.scenario ?? null,
      host: results.host ?? null,
      started_at: results.started_at ?? null,
      finished_at: results.finished_at ?? null,
      stopped: results.stopped ?? null,
    },
    counts: {
      harness_jobs: outcomes.length,
      joined: joined.length,
      missing_on_server: missing.length,
      server_rows_not_from_this_run: extra,
      built: built.length,
      cache_copies: copies.length,
      failed: failed.length,
      cancelled: cancelled.length,
    },
    executors,
    simplified_builds: built.filter((j) => j.row.executor_id === 'ts-box').length,
    failed_codes: tally(failed.map((j) => j.row.error_code ?? 'none')),
    rows: [
      measure('queue_wait', (j) => j.row.queue_ms, built),
      measure('geometry_eval', (j) => j.row.wall_ms, built),
      {
        key: 'message_to_preview',
        ...ESTIMATES.message_to_preview,
        measured: pair([]),
        verdict: 'not measured',
        note: 'The Tatva AI message path calls a model; this harness never does. Measured in AHS-P11.2 W2 or the live sample.',
      },
    ],
    informational: {
      server_request_to_done_built: pair(
        built.map((j) => j.row.total_ms).filter((x) => x !== null),
      ),
      client_to_done_fresh: pair(
        joined.filter((j) => j.kind === 'to_done_fresh' && j.client_ok).map((j) => j.client_ms),
      ),
      client_to_done_cached: pair(
        joined.filter((j) => j.kind === 'to_done_cached' && j.client_ok).map((j) => j.client_ms),
      ),
      peak_rss_kb: pair(built.map((j) => j.row.peak_rss_kb).filter((x) => x !== null)),
      cpu_ms: pair(built.map((j) => j.row.cpu_ms).filter((x) => x !== null)),
    },
    steps: perStep,
    capacity: {
      rule: `error rate at most ${100 * maxErr} % and server queue wait and geometry eval within the estimates at that step`,
      highest_passing_step: okSteps.length ? Math.max(...okSteps) : null,
    },
    missing_job_ids: missing.slice(0, 20),
  };
}

function tally(list) {
  const out = {};
  for (const k of list) out[k] = (out[k] ?? 0) + 1;
  return out;
}

const ms = (v) => (v === null || v === undefined ? 'n/a' : `${round(v)} ms`);
const pct = (v) => (v === null ? 'n/a' : `${(100 * v).toFixed(1)} %`);

/** The Markdown report (pure). */
export function renderMarkdown(r) {
  const L = [];
  L.push('# AHS load report', '');
  L.push(
    `Scenario ${r.run.scenario ?? '?'} on ${r.run.host ?? '?'}, ${r.run.started_at ?? '?'} to ${r.run.finished_at ?? '?'}.`,
    r.run.stopped ? `Stopped: ${r.run.stopped.reason}.` : 'Every planned step finished.',
    '',
    'Estimates are doc 30 section 6 estimates, not measurements. Percentiles use the nearest rank.',
    '',
  );
  L.push('## Measured beside the estimates', '');
  L.push('| Step | n | p50 | est p50 | p95 | est p95 | Verdict |', '|---|---|---|---|---|---|---|');
  for (const x of r.rows)
    L.push(
      `| ${x.label} | ${x.measured.n} | ${ms(x.measured.p50)} | ${ms(x.p50)} | ${ms(x.measured.p95)} | ${ms(x.p95)} | ${x.verdict} |`,
    );
  const noted = r.rows.filter((x) => x.note);
  if (noted.length) L.push('', ...noted.map((x) => `- ${x.label}: ${x.note}`));
  L.push('', '## Jobs', '');
  const c = r.counts;
  L.push(
    `- Harness jobs: ${c.harness_jobs}; joined to the server: ${c.joined}; missing on the server: ${c.missing_on_server}; server rows not from this run: ${c.server_rows_not_from_this_run}.`,
    `- Built: ${c.built}; cache copies: ${c.cache_copies}; failed: ${c.failed}; cancelled: ${c.cancelled}.`,
    `- Executors seen: ${r.executors.length ? r.executors.join(', ') : 'none'}.`,
  );
  if (r.simplified_builds > 0)
    L.push(
      `- ${r.simplified_builds} built job(s) used the ts-box executor: that is simplified 3D, not a Manifold measurement.`,
    );
  if (c.failed) L.push(`- Failure codes: ${JSON.stringify(r.failed_codes)}.`);
  L.push('', '## By step', '');
  L.push(
    '| Step | Requests | Errors | Error rate | Built | Queue p50 / p95 | Eval p50 / p95 | Passes |',
    '|---|---|---|---|---|---|---|---|',
  );
  for (const s of r.steps)
    L.push(
      `| ${s.step} | ${s.requests} | ${s.errors} | ${pct(s.error_rate)} | ${s.built} | ${ms(s.queue_wait.p50)} / ${ms(s.queue_wait.p95)} | ${ms(s.geometry_eval.p50)} / ${ms(s.geometry_eval.p95)} | ${s.capacity_ok ? 'yes' : 'no'} |`,
    );
  L.push(
    '',
    `Capacity (${r.capacity.rule}): ${r.capacity.highest_passing_step === null ? 'no step passed' : `highest passing step is ${r.capacity.highest_passing_step} virtual users`}.`,
    '',
  );
  L.push('## For information (no verdict)', '');
  const i = r.informational;
  for (const [name, p] of [
    ['Server request to done, built jobs', i.server_request_to_done_built],
    ['Client time to done, fresh builds', i.client_to_done_fresh],
    ['Client time to done, cache hits', i.client_to_done_cached],
  ])
    L.push(`- ${name}: n ${p.n}, p50 ${ms(p.p50)}, p95 ${ms(p.p95)}.`);
  L.push(
    `- Peak memory of a build: n ${i.peak_rss_kb.n}, p50 ${i.peak_rss_kb.p50 ?? 'n/a'} kB, p95 ${i.peak_rss_kb.p95 ?? 'n/a'} kB.`,
    `- CPU time of a build: n ${i.cpu_ms.n}, p50 ${ms(i.cpu_ms.p50)}, p95 ${ms(i.cpu_ms.p95)}.`,
    '',
  );
  return `${L.join('\n')}\n`;
}

export function parseArgs(argv) {
  const o = { results: null, jobs: null, out: null };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    const next = () => {
      const v = argv[(i += 1)];
      if (v === undefined) throw new UsageError(`${a} needs a value.`);
      return v;
    };
    if (a === '--results') o.results = next();
    else if (a === '--jobs') o.jobs = next();
    else if (a === '--out') o.out = next();
    else throw new UsageError(`Unknown argument ${a}.`);
  }
  if (!o.results || !o.jobs || !o.out)
    throw new UsageError('Needs --results <file>, --jobs <file> and --out <folder>.');
  return o;
}

function readFile(file, what) {
  try {
    return readFileSync(file, 'utf8');
  } catch {
    throw new UsageError(`Cannot read the ${what} file.`);
  }
}

export function main(argv = process.argv.slice(2), out = console) {
  try {
    const opts = parseArgs(argv);
    const outDir = resolveOut(opts.out);
    let results;
    try {
      results = JSON.parse(readFile(opts.results, 'results'));
    } catch (e) {
      if (e instanceof UsageError) throw e;
      throw new UsageError('The results file is not valid JSON.');
    }
    const report = buildReport(results, parseJobRows(readFile(opts.jobs, 'jobs')));
    mkdirSync(outDir, { recursive: true });
    const stamp = String(results.started_at ?? 'run').replace(/[:.]/g, '-');
    const base = path.join(outDir, `ahs-load-report-${results.scenario ?? 'run'}-${stamp}`);
    writeFileSync(`${base}.json`, `${JSON.stringify(report, null, 2)}\n`);
    writeFileSync(`${base}.md`, renderMarkdown(report));
    for (const x of report.rows)
      out.log(
        `${x.label}: p50 ${ms(x.measured.p50)} p95 ${ms(x.measured.p95)} (n ${x.measured.n}) ${x.verdict}`,
      );
    out.log(`Report: ${base}.json and ${base}.md`);
    return 0;
  } catch (error) {
    if (error instanceof UsageError) {
      out.error(error.message);
      return 2;
    }
    throw error;
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exit(main());
