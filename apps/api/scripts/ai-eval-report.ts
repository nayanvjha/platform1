// AI-11 (FR-5): the Tatva AI model decision report. For each candidate route it prints the figures
// the acceptance criteria name (`15-MVP-ACCEPTANCE-CRITERIA.md`, AI-Q1 to AI-Q8) and PASS or FAIL
// against each, then the chosen route: the cheapest candidate that passes every judged criterion,
// with a tie going to the lower 95th percentile latency. Until the founder records D-AIB-10 every
// verdict is labelled "report only": nothing here gates a merge or changes routing. Routing changes
// only through a staff change of `ai.routes` with a reason (FR-6).
//
// usage: pnpm --filter @tatva/api ai:eval:report <stats.json>
// where stats.json is `{ "candidates": CandidateStats[] }`, exported from the eval summaries
// (`GET /admin/ai/eval-runs/:id/summary`) and the run telemetry. The script reads no secret and
// calls no provider.
import { readFileSync } from 'node:fs';

export interface CandidateStats {
  candidate: string;
  /** Median human rating, 1 to 5 (AI-Q1). */
  median_rating: number | null;
  /** Images rated 1 by at least two raters (AI-Q1: must be 0). */
  rated_one_by_two: number;
  /** Rater-confirmed moved or removed windows or doors (AI-Q2: must be 0). */
  openings_moved: number;
  /** Share of outputs whose structural edge overlap passed the calibrated threshold (AI-Q2, report). */
  structure_pass_rate: number | null;
  /** Share of outputs where raters picked the requested style among 4 (AI-Q3: at least 0.8). */
  style_identified_rate: number | null;
  /** Share of requests that returned an image or a clear refunded failure (AI-Q6: at least 0.95). */
  reliability_rate: number | null;
  silent_failures: number;
  /** Server timings in ms (AI-Q7: median at most 25 s, 95th percentile at most 45 s). */
  p50_ms: number | null;
  p95_ms: number | null;
  /** Mean cost per standard image in paise (AI-Q8: at most the ceiling). */
  mean_cost_paise: number | null;
  outputs: number;
}

export type Verdict = 'PASS' | 'FAIL' | 'NO DATA';

export interface CandidateResult {
  candidate: string;
  verdicts: Record<'AI-Q1' | 'AI-Q2' | 'AI-Q3' | 'AI-Q6' | 'AI-Q7' | 'AI-Q8', Verdict>;
  pass: boolean;
}

/** AI-Q8 planning ceiling (Rs 5 per standard image, an estimate) until D-MVX-02 is recorded. */
export const COST_CEILING_PAISE = 500;

const judge = (ok: boolean | null): Verdict => (ok === null ? 'NO DATA' : ok ? 'PASS' : 'FAIL');
const has = (v: number | null): v is number => v !== null && Number.isFinite(v);

export function judgeCandidate(s: CandidateStats, ceiling = COST_CEILING_PAISE): CandidateResult {
  const verdicts: CandidateResult['verdicts'] = {
    'AI-Q1': judge(has(s.median_rating) ? s.median_rating >= 4 && s.rated_one_by_two === 0 : null),
    // The edge threshold is calibrated by AI-11 itself; until then only the rater check judges.
    'AI-Q2': judge(s.outputs > 0 ? s.openings_moved === 0 : null),
    'AI-Q3': judge(has(s.style_identified_rate) ? s.style_identified_rate >= 0.8 : null),
    'AI-Q6': judge(
      has(s.reliability_rate) ? s.reliability_rate >= 0.95 && s.silent_failures === 0 : null,
    ),
    'AI-Q7': judge(
      has(s.p50_ms) && has(s.p95_ms) ? s.p50_ms <= 25_000 && s.p95_ms <= 45_000 : null,
    ),
    'AI-Q8': judge(has(s.mean_cost_paise) ? s.mean_cost_paise <= ceiling : null),
  };
  return {
    candidate: s.candidate,
    verdicts,
    pass: Object.values(verdicts).every((v) => v === 'PASS'),
  };
}

/** The cheapest candidate that passes every criterion; a tie goes to the lower 95th percentile. */
export function chooseCandidate(stats: readonly CandidateStats[]): {
  results: CandidateResult[];
  chosen: string | null;
} {
  const results = stats.map((s) => judgeCandidate(s));
  const passing = stats
    .filter((_, i) => results[i]!.pass)
    .sort(
      (a, b) =>
        (a.mean_cost_paise ?? Infinity) - (b.mean_cost_paise ?? Infinity) ||
        (a.p95_ms ?? Infinity) - (b.p95_ms ?? Infinity),
    );
  return { results, chosen: passing[0]?.candidate ?? null };
}

const fmt = (v: number | null, f: (n: number) => string) => (v === null ? '-' : f(v));

export function reportText(stats: readonly CandidateStats[]): string {
  const { results, chosen } = chooseCandidate(stats);
  const lines = ['Tatva AI model decision report (REPORT ONLY until D-AIB-10 is recorded)', ''];
  stats.forEach((s, i) => {
    const r = results[i]!;
    lines.push(
      `${s.candidate}: ${r.pass ? 'PASS' : 'FAIL'}  outputs ${s.outputs}`,
      `  median rating ${fmt(s.median_rating, (n) => n.toFixed(1))}, rated 1 by two raters ${s.rated_one_by_two}`,
      `  structure pass ${fmt(s.structure_pass_rate, (n) => `${Math.round(n * 100)}%`)}, openings moved ${s.openings_moved}`,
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
  const parsed = JSON.parse(readFileSync(path, 'utf8')) as { candidates?: CandidateStats[] };
  if (!Array.isArray(parsed.candidates) || parsed.candidates.length === 0) {
    process.stderr.write('stats.json needs a non-empty "candidates" array\n');
    process.exit(2);
  }
  process.stdout.write(`${reportText(parsed.candidates)}\n`);
}
