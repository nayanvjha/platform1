// AI-11 (FR-5): the Tatva AI model decision report. For each candidate route it prints the figures
// the acceptance criteria name (`15-MVP-ACCEPTANCE-CRITERIA.md`, AI-Q1 to AI-Q8) and PASS or FAIL
// against each, then the chosen route: the cheapest candidate that passes every judged criterion,
// with a tie going to the lower 95th percentile latency. Until the founder records D-AIB-10 every
// verdict is labelled "report only": nothing here gates a merge or changes routing. Routing changes
// only through a staff change of `ai.routes` with a reason (FR-6).
//
// usage: pnpm --filter @tatva/api ai:eval:report <stats.json>
// where stats.json is the file `ai:eval:stats` writes from the stored runs and ratings. The verdicts
// come from `@tatva/contracts` (`ai-acceptance.ts`), the same ones the console comparison shows. The
// script reads no secret and calls no provider.
import { readFileSync } from 'node:fs';
import {
  AI_ACCEPTANCE,
  AiEvalStatsFile,
  EVAL_MIN_RATERS,
  chooseCandidate,
  judgeCandidate,
  type AiCandidateOutcome,
  type AiCandidateStats,
} from '@tatva/contracts';

export { chooseCandidate, judgeCandidate };
export type CandidateStats = AiCandidateStats;

/** AI-Q8 planning ceiling (Rs 5 per standard image, an estimate) until D-MVX-02 is recorded. */
export const COST_CEILING_PAISE = AI_ACCEPTANCE['AI-Q8'].mean_cost_paise_max;

const OUTCOME: Record<AiCandidateOutcome, string> = {
  pass: 'PASS',
  fail: 'FAIL',
  not_enough_ratings: 'NOT ENOUGH RATINGS',
  not_measured: 'NOT MEASURED',
};

const fmt = (v: number | null, f: (n: number) => string) => (v === null ? '-' : f(v));

export function reportText(stats: readonly CandidateStats[]): string {
  const { results, chosen, waiting } = chooseCandidate(stats);
  const lines = ['Tatva AI model decision report (REPORT ONLY until D-AIB-10 is recorded)', ''];
  stats.forEach((s, i) => {
    const r = results[i]!;
    lines.push(
      `${s.candidate}: ${OUTCOME[r.outcome]}  outputs ${s.outputs}${s.failed === undefined ? '' : `, failed ${s.failed}`}`,
      `  median rating ${fmt(s.median_rating, (n) => n.toFixed(1))}, rated 1 by two raters ${s.rated_one_by_two}`,
      `  structure pass ${fmt(s.structure_pass_rate, (n) => `${Math.round(n * 100)}%`)}, openings moved ${s.openings_moved}`,
      ...(s.min_raters === undefined
        ? []
        : [
            `  raters at least ${s.min_raters} a picture (${EVAL_MIN_RATERS} needed), ratings ${s.ratings ?? 0}`,
            `  windows and doors compared by code on ${s.openings_checked ?? 0} of ${s.outputs} pictures, changed ${s.openings_changed ?? 0}`,
          ]),
      `  style identified ${fmt(s.style_identified_rate, (n) => `${Math.round(n * 100)}%`)}`,
      `  reliability ${fmt(s.reliability_rate, (n) => `${Math.round(n * 100)}%`)}, silent failures ${s.silent_failures}`,
      `  latency median ${fmt(s.p50_ms, (n) => `${(n / 1000).toFixed(1)} s`)}, p95 ${fmt(s.p95_ms, (n) => `${(n / 1000).toFixed(1)} s`)}`,
      `  mean cost ${fmt(s.mean_cost_paise, (n) => `Rs ${(n / 100).toFixed(2)}`)}`,
      `  ${Object.entries(r.verdicts)
        .map(([q, v]) => `${q} ${v}`)
        .join(', ')}`,
      '',
    );
  });
  lines.push(
    chosen
      ? `Chosen (cheapest PASS): ${chosen}. Apply only by a staff change of ai.routes with a reason.`
      : waiting
        ? 'Some candidates still need raters: nothing is chosen yet, keep the current route.'
        : 'No candidate passes every criterion: keep the current route.',
  );
  return lines.join('\n');
}

const isMain = process.argv[1]?.endsWith('ai-eval-report.ts');
if (isMain) {
  const path = process.argv[2];
  if (!path) {
    process.stderr.write('usage: ai-eval-report.ts <stats.json>\n');
    process.exit(2);
  }
  let json: unknown = null;
  try {
    json = JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    // Falls through to the message below.
  }
  const parsed = AiEvalStatsFile.safeParse(json);
  if (!parsed.success) {
    process.stderr.write('stats.json needs a non-empty "candidates" array (see ai:eval:stats)\n');
    process.exit(2);
  }
  process.stdout.write(`${reportText(parsed.data.candidates)}\n`);
}
