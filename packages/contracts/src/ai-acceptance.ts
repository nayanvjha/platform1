import { AI_FEEDBACK_TARGET_RATE } from './ai';
import { z } from './zod';

/**
 * AI-11 (FR-5, section 10): the acceptance figures `AI-Q1` to `AI-Q11` of the MVP acceptance
 * criteria in one place, the figures of one candidate model, and the verdict against them. The
 * report script and the console comparison both read this file, so they can never disagree.
 *
 * Report only until D-AIB-10 is recorded (FR-9): nothing here gates a merge or changes routing. A
 * figure that was not measured, or too few raters, is never a pass.
 */
export const AI_ACCEPTANCE = {
  'AI-Q1': { median_rating_min: 4, raters_per_image: 3, rated_one_by_two_max: 0 },
  'AI-Q2': { openings_moved_max: 0 },
  'AI-Q3': { style_identified_min: 0.8, choices: 4 },
  'AI-Q4': { unselected_unchanged_min: 0.9 },
  'AI-Q5': { changed_outside_mask_max: 0.05 },
  'AI-Q6': { reliability_min: 0.95, silent_failures_max: 0 },
  'AI-Q7': { p50_ms_max: 25_000, p95_ms_max: 45_000 },
  /** Rs 5 per standard image, a planning ceiling (an estimate) until D-MVX-02 is recorded. */
  'AI-Q8': { mean_cost_paise_max: 500 },
  'AI-Q9': { failed_runs_counted_max: 0 },
  'AI-Q10': { labelled_min: 1 },
  'AI-Q11': { thumbs_up_min: AI_FEEDBACK_TARGET_RATE, days: 7 },
} as const;

/** FR-4: this many different raters rate each picture before a rating verdict is given. */
export const EVAL_MIN_RATERS = AI_ACCEPTANCE['AI-Q1'].raters_per_image;

const count = z.number().int().min(0);
const share = z.number().min(0).max(1).nullable();

/** The figures of one candidate in one comparison (the rows of the report script's stats file). */
export const AiCandidateStats = z
  .object({
    candidate: z.string().min(1).max(160),
    /** Median human rating, 1 to 5 (AI-Q1). */
    median_rating: z.number().min(1).max(5).nullable(),
    /** Images rated 1 by at least two raters (AI-Q1: must be 0). */
    rated_one_by_two: count,
    /** Images a rater flagged with a moved or removed window or door (AI-Q2: must be 0). */
    openings_moved: count,
    /** Share of outputs whose structural edge overlap passed its threshold (AI-Q2, report). */
    structure_pass_rate: share,
    /** Share of outputs where most raters picked the requested style among 4 (AI-Q3). */
    style_identified_rate: share,
    /** Share of cases that returned an image or a failure with its reason (AI-Q6). */
    reliability_rate: share,
    silent_failures: count,
    /** Time to the picture in ms (AI-Q7). */
    p50_ms: z.number().min(0).nullable(),
    p95_ms: z.number().min(0).nullable(),
    /** Mean cost per picture in paise (AI-Q8). */
    mean_cost_paise: z.number().min(0).nullable(),
    outputs: count,
    /**
     * The fewest raters any of its pictures has, and the fewest who answered the style question on a
     * picture that has one. Below `EVAL_MIN_RATERS` the rating verdicts say NO DATA. Absent only in a
     * stats file written by hand.
     */
    min_raters: count.optional(),
    min_style_raters: count.optional(),
    /** Pictures that ask for one library style; with none, AI-Q3 cannot be judged in this round. */
    style_pictures: count.optional(),
    ratings: count.optional(),
    /** Failed cases, each with its reason (AC-2). */
    failed: count.optional(),
    /** `openings_v1`: pictures whose windows and doors code could compare, and how many changed. */
    openings_checked: count.optional(),
    openings_changed: count.optional(),
  })
  .strict();
export type AiCandidateStats = z.infer<typeof AiCandidateStats>;

/** The file `pnpm ai:eval:stats` writes and `pnpm ai:eval:report` reads. */
export const AiEvalStatsFile = z
  .object({
    /** The comparison round the figures come from. */
    group: z.string().max(80).optional(),
    candidates: z.array(AiCandidateStats).min(1),
  })
  .strict();
export type AiEvalStatsFile = z.infer<typeof AiEvalStatsFile>;

export const AI_JUDGED = ['AI-Q1', 'AI-Q2', 'AI-Q3', 'AI-Q6', 'AI-Q7', 'AI-Q8'] as const;
export type AiJudged = (typeof AI_JUDGED)[number];
/** The criteria that need people: without enough raters they have no verdict. */
export const AI_JUDGED_BY_RATERS: readonly AiJudged[] = ['AI-Q1', 'AI-Q2', 'AI-Q3'];

export const AiVerdict = z.enum(['PASS', 'FAIL', 'NO DATA']);
export type AiVerdict = z.infer<typeof AiVerdict>;

/**
 * One word for a candidate. `fail` always has a criterion that failed: a figure nobody could measure
 * (a round with no style question, or no picture at all) is `not_measured`, never a pass.
 */
export const AiCandidateOutcome = z.enum(['pass', 'fail', 'not_enough_ratings', 'not_measured']);
export type AiCandidateOutcome = z.infer<typeof AiCandidateOutcome>;

export interface AiCandidateResult {
  candidate: string;
  verdicts: Record<AiJudged, AiVerdict>;
  /** Every criterion passes. False with any FAIL or NO DATA. */
  pass: boolean;
  /** False until every picture has `EVAL_MIN_RATERS` raters: PASS and FAIL are not shown before that. */
  enough_ratings: boolean;
  outcome: AiCandidateOutcome;
}

const judge = (ok: boolean | null): AiVerdict => (ok === null ? 'NO DATA' : ok ? 'PASS' : 'FAIL');
const has = (v: number | null): v is number => v !== null && Number.isFinite(v);

export function judgeCandidate(
  s: AiCandidateStats,
  ceiling: number = AI_ACCEPTANCE['AI-Q8'].mean_cost_paise_max,
): AiCandidateResult {
  const Q = AI_ACCEPTANCE;
  const rated =
    s.outputs > 0 && (s.min_raters === undefined || s.min_raters >= Q['AI-Q1'].raters_per_image);
  const styled =
    rated &&
    (s.min_style_raters === undefined || s.min_style_raters >= Q['AI-Q1'].raters_per_image);
  const verdicts: AiCandidateResult['verdicts'] = {
    'AI-Q1': judge(
      rated && has(s.median_rating)
        ? s.median_rating >= Q['AI-Q1'].median_rating_min &&
            s.rated_one_by_two <= Q['AI-Q1'].rated_one_by_two_max
        : null,
    ),
    // The edge threshold is calibrated by AI-11 itself; until then only the rater check judges.
    'AI-Q2': judge(rated ? s.openings_moved <= Q['AI-Q2'].openings_moved_max : null),
    'AI-Q3': judge(
      styled && has(s.style_identified_rate)
        ? s.style_identified_rate >= Q['AI-Q3'].style_identified_min
        : null,
    ),
    'AI-Q6': judge(
      has(s.reliability_rate)
        ? s.reliability_rate >= Q['AI-Q6'].reliability_min &&
            s.silent_failures <= Q['AI-Q6'].silent_failures_max
        : null,
    ),
    'AI-Q7': judge(
      has(s.p50_ms) && has(s.p95_ms)
        ? s.p50_ms <= Q['AI-Q7'].p50_ms_max && s.p95_ms <= Q['AI-Q7'].p95_ms_max
        : null,
    ),
    'AI-Q8': judge(has(s.mean_cost_paise) ? s.mean_cost_paise <= ceiling : null),
  };
  const all = Object.values(verdicts);
  const pass = all.every((v) => v === 'PASS');
  return {
    candidate: s.candidate,
    verdicts,
    pass,
    enough_ratings: rated,
    outcome: pass
      ? 'pass'
      : s.outputs > 0 && !rated
        ? 'not_enough_ratings'
        : all.includes('FAIL')
          ? 'fail'
          : 'not_measured',
  };
}

/**
 * The cheapest candidate that passes every criterion; a tie goes to the lower 95th percentile. While
 * a candidate that made pictures still needs raters (`waiting`), none is chosen: it could turn out
 * to be the cheaper one.
 */
export function chooseCandidate(stats: readonly AiCandidateStats[]): {
  results: AiCandidateResult[];
  chosen: string | null;
  waiting: boolean;
} {
  const results = stats.map((s) => judgeCandidate(s));
  const waiting = stats.some((s, i) => s.outputs > 0 && !results[i]!.enough_ratings);
  const passing = stats
    .filter((_, i) => results[i]!.pass)
    .sort(
      (a, b) =>
        (a.mean_cost_paise ?? Infinity) - (b.mean_cost_paise ?? Infinity) ||
        (a.p95_ms ?? Infinity) - (b.p95_ms ?? Infinity),
    );
  return { results, chosen: waiting ? null : (passing[0]?.candidate ?? null), waiting };
}
