#!/usr/bin/env node
// SMC-27: joins the suites of one benchmark run into baseline.json and baseline.md.
// usage: node scripts/smc-bench-report.mjs <folder of smc-*.json> "<environment in words>"
// Needs `@tatva/contracts` and `@tatva/design` built. A metric no suite measured is listed as absent
// with its reason, never as zero. Exits 1 only when a hard rule is broken: measured values have no
// gate until the founder records one (D-SMC-09), and this script never writes one.
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import contracts from '../packages/contracts/dist/index.js';
import design from '../packages/design/dist/index.js';

const { SMC_METRICS, SmcBaseline, SmcMetricId, SmcSuiteResult } = contracts;

const NO_SUITE = 'its suite wrote no result in this run';
const WALK = 'needs a person with the phone (SMC-27 section 13)';
const LIVE = 'comes from real use, after launch and with consent';
/** Why a metric has no suite yet. Remove a line in the change that adds the suite. */
export const REASONS = {
  search_ndcg_at_10: 'the 100 graded queries are not written (people must grade them)',
  search_precision_at_10: 'the 100 graded queries are not written (people must grade them)',
  filters_exact_match: 'SMC-10 is not on main',
  filters_dropped_words: 'SMC-10 is not on main',
  filters_outside_lists: 'SMC-10 is not on main',
  visual_recall_at_10: 'visual search (VD-5 with A1) is not on main',
  visual_false_exact: 'visual search (VD-5 with A1) is not on main',
  feed_near_duplicates: 'SMC-24 is not on main',
  feed_mean_similarity: 'SMC-24 is not on main',
  moodboard_invented_items: 'SMC-12 is not on main',
  moodboard_prices_shown: 'SMC-12 is not on main',
  moodboard_valid_schema: 'SMC-12 is not on main',
  moodboard_first_canvas_ms: 'SMC-12 is not on main',
  cutout_mean_iou: 'SMC-05 is not on main, and the 50 hand masks are not drawn',
  cutout_originals_lost: 'SMC-05 is not on main',
  editor_op_round_trip_ms: 'needs the real API; against the stub it would time the stand-in',
  phone_crashes: WALK,
  phone_memory_peak_mb: WALK,
  worker_cpu_ms: 'no worker model (SMC-05, SMC-23, SMC-24) is on main',
  worker_memory_peak_mb: 'no worker model (SMC-05, SMC-23, SMC-24) is on main',
  qa_unverified_answers: 'questions and answers (TC-07A to TC-09) have no suite yet',
  report_to_queue_ms: 'questions and answers (TC-07A to TC-09) have no suite yet',
  board_to_project: LIVE,
  mislabel_reports_per_1000: LIVE,
};

export function buildBaseline(suites, { commit, ranAt, environment }) {
  const measured = suites.flatMap((s) => SmcSuiteResult.parse(s).results);
  const have = new Set(measured.map((r) => r.metric));
  const absent = SmcMetricId.options
    .filter((m) => !have.has(m))
    .map((metric) => ({ metric, state: 'absent', reason: REASONS[metric] ?? NO_SUITE }));
  return SmcBaseline.parse({
    version: 1,
    commit,
    ran_at: ranAt,
    environment,
    gate_values: 'not_recorded',
    results: [...measured, ...absent],
  });
}

const UNIT = { ms: ' ms', mb: ' MB', ratio: '', count: '' };

export function renderMarkdown(b) {
  const measured = b.results.filter((r) => r.state === 'measured');
  const absent = b.results.filter((r) => r.state === 'absent');
  const row = (cells) => `| ${cells.join(' | ')} |`;
  return [
    '# SMC benchmark run',
    '',
    `Commit \`${b.commit}\`, ${b.ran_at}. Environment: ${b.environment}.`,
    '',
    'Times are the middle value of the samples, with the 95th percentile beside it.',
    '',
    '## Measured',
    '',
    row(['Metric', 'Case', 'Value', '95th', 'Samples', 'Data set', 'Rule or gate value']),
    row(Array(7).fill('---')),
    ...measured.map((r) => {
      const m = SMC_METRICS[r.metric];
      return row([
        `\`${r.metric}\``,
        r.case,
        `${r.value}${UNIT[m.unit]}`,
        r.p95 === undefined ? '' : `${r.p95}${UNIT[m.unit]}`,
        r.samples,
        r.data_set,
        m.must_be === undefined
          ? 'gate value: not recorded'
          : `hard rule: must be ${m.must_be}, ${r.value === m.must_be ? 'holds' : 'BROKEN'}`,
      ]);
    }),
    '',
    '## Not measured',
    '',
    row(['Metric', 'Why']),
    row(['---', '---']),
    ...absent.map((r) => row([`\`${r.metric}\``, r.reason])),
    '',
    '## For the founder',
    '',
    'Write a gate value, or leave it open. Nothing is judged against a value that is not written.',
    '',
    row(['Metric', 'Gate value', 'Date']),
    row(['---', '---', '---']),
    ...SmcMetricId.options
      .filter((m) => SMC_METRICS[m].must_be === undefined)
      .map((m) => row([`\`${m}\``, '', ''])),
    '',
  ].join('\n');
}

export function main([dir, environment]) {
  if (!dir || !environment) {
    console.error('usage: node scripts/smc-bench-report.mjs <folder> "<environment in words>"');
    return 2;
  }
  const suites = readdirSync(dir)
    .filter((f) => /^smc-[a-z-]+\.json$/.test(f))
    .map((f) => JSON.parse(readFileSync(join(dir, f), 'utf8')));
  if (suites.length === 0) {
    console.error(`no smc-*.json in ${dir}: no suite ran`);
    return 2;
  }
  const b = buildBaseline(suites, {
    commit: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
    ranAt: new Date().toISOString(),
    environment,
  });
  writeFileSync(join(dir, 'baseline.json'), `${JSON.stringify(b, null, 2)}\n`);
  writeFileSync(join(dir, 'baseline.md'), renderMarkdown(b));
  const broken = design.brokenHardRules(b.results);
  const measured = b.results.filter((r) => r.state === 'measured').length;
  console.log(`${measured} values measured, ${b.results.length - measured} metrics absent`);
  for (const r of broken) console.error(`hard rule broken: ${r.metric} (${r.case}) is ${r.value}`);
  return broken.length > 0 ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  process.exit(main(process.argv.slice(2)));
