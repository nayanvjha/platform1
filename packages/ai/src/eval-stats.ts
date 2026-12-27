import { createHash } from 'node:crypto';
import {
  EVAL_OPENING_FLAGS,
  RoomEvalCandidateRun,
  RoomEvalCaseResult,
  requestedStyle,
  type AiCandidateStats,
  type EvalImageFlag,
  type StyleSlug,
} from '@tatva/contracts';

/**
 * AI-11 (FR-5): the figures of each candidate of one comparison round, from what is stored: the
 * results of its runs (`ai_eval_runs`) and the single-picture ratings (`ai_eval_image_ratings`). The
 * console comparison and the statistics file of the report script both use this, so they agree.
 * Pure: it reads no database, calls no provider and sets no threshold.
 */

export interface EvalRunRecord {
  id: string;
  provider: string;
  model_id: string;
  results: unknown;
  summary: unknown;
}

export interface EvalImageRatingRecord {
  output_ref: string;
  rater_staff_id: string;
  quality: number;
  /** Whether the style picked was the one asked for; null when the picture had no style question. */
  style_right: boolean | null;
  flags: readonly string[];
}

/** One stored picture of a round. */
export interface EvalPicture {
  ref: string;
  /** The private storage key. Never leaves the server. */
  key: string;
  run_id: string;
  candidate: string;
  result: RoomEvalCaseResult;
  style: StyleSlug | null;
}

const parsed = (v: unknown): unknown => (typeof v === 'string' ? (JSON.parse(v) as unknown) : v);

/** An opaque, stable ref for one stored output (never the provider or the storage key). */
export function outputRef(rowId: string, caseId: string, index: number): string {
  return createHash('sha256')
    .update(`eval-output:${rowId}:${caseId}:${index}`)
    .digest('hex')
    .slice(0, 20);
}

/** The matrix id of a run, else its provider and model. One model at two sizes is two candidates. */
export function candidateName(run: Omit<EvalRunRecord, 'results'>): string {
  const summary = parsed(run.summary) as { candidate?: unknown } | null;
  const c = RoomEvalCandidateRun.safeParse(summary?.candidate);
  return c.success ? c.data.id : `${run.provider}:${run.model_id}`;
}

/** The case results of a run that still parse; older rows with another shape are left out. */
export function caseResults(run: Pick<EvalRunRecord, 'results'>): RoomEvalCaseResult[] {
  const rows = parsed(run.results);
  if (!Array.isArray(rows)) return [];
  return rows.flatMap((r) => {
    const p = RoomEvalCaseResult.safeParse(r);
    return p.success ? [p.data] : [];
  });
}

/** Every stored picture of a round. */
export function roundPictures(runs: readonly EvalRunRecord[]): EvalPicture[] {
  return runs.flatMap((run) => {
    const candidate = candidateName(run);
    return caseResults(run)
      .filter((r) => r.status === 'done')
      .flatMap((result) =>
        result.output_refs.map((key, i) => ({
          ref: outputRef(run.id, result.case_id, i),
          key,
          run_id: run.id,
          candidate,
          result,
          style:
            result.style === undefined
              ? requestedStyle({ kind: result.kind, brief: result.brief })
              : result.style,
        })),
      );
  });
}

/** The middle value; the mean of the middle two for an even count. */
export function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
}

/** The nearest-rank percentile, as the harness summary counts it. */
function rank(values: readonly number[], q: number): number | null {
  if (values.length === 0) return null;
  const s = [...values].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.ceil(q * s.length) - 1)]!;
}

const round = (n: number, places: number) => Math.round(n * 10 ** places) / 10 ** places;
const shareOf = (n: number, of: number) => (of === 0 ? null : round(n / of, 4));

function statsOf(
  candidate: string,
  runs: readonly EvalRunRecord[],
  byRef: ReadonlyMap<string, readonly EvalImageRatingRecord[]>,
): AiCandidateStats {
  const cases = runs.flatMap((r) => caseResults(r));
  const done = cases.filter((c) => c.status === 'done');
  const pictures = roundPictures(runs);
  const ratingsOf = (p: EvalPicture) => byRef.get(p.ref) ?? [];
  const all = pictures.flatMap((p) => [...ratingsOf(p)]);
  // A finished case with no stored picture cannot be rated, so it counts as a picture with no rater.
  const unstored = done.some((c) => c.output_refs.length === 0);
  const raters = pictures.map((p) => new Set(ratingsOf(p).map((r) => r.rater_staff_id)).size);
  const styled = pictures
    .filter((p) => p.style !== null)
    .map((p) => ratingsOf(p).filter((r) => r.style_right !== null));
  const answered = styled.filter((r) => r.length > 0);
  // The edge overlap of a conceptual case is not a structure figure: it may change the whole room.
  const edges = done
    .filter((c) => c.preservation !== 'conceptual')
    .map((c) => c.preservation_checks?.verdict.i01)
    .filter((v) => v === 'pass' || v === 'below');
  const openings = done.map((c) => c.openings?.result).filter((r) => r && r !== 'not_checked');
  const explained = cases.filter((c) => c.status === 'done' || c.error_code !== null).length;
  const latency = done.map((c) => c.image_latency_ms ?? c.latency_ms);
  const cost = done.map((c) => c.image_cost_paise ?? c.cost_paise);
  const opening = (r: EvalImageRatingRecord) =>
    r.flags.some((f) => EVAL_OPENING_FLAGS.includes(f as EvalImageFlag));
  return {
    candidate,
    median_rating: median(all.map((r) => r.quality)),
    rated_one_by_two: pictures.filter((p) => ratingsOf(p).filter((r) => r.quality === 1).length > 1)
      .length,
    openings_moved: pictures.filter((p) => ratingsOf(p).some(opening)).length,
    structure_pass_rate: shareOf(edges.filter((v) => v === 'pass').length, edges.length),
    style_identified_rate: shareOf(
      answered.filter((r) => r.filter((x) => x.style_right).length * 2 > r.length).length,
      answered.length,
    ),
    reliability_rate: shareOf(explained, cases.length),
    silent_failures: cases.length - explained,
    p50_ms: median(latency),
    p95_ms: rank(latency, 0.95),
    mean_cost_paise: cost.length ? round(cost.reduce((a, b) => a + b, 0) / cost.length, 2) : null,
    outputs: done.length,
    min_raters: unstored || raters.length === 0 ? 0 : Math.min(...raters),
    min_style_raters: styled.length
      ? Math.min(...styled.map((r) => new Set(r.map((x) => x.rater_staff_id)).size))
      : 0,
    style_pictures: styled.length,
    ratings: all.length,
    failed: cases.length - done.length,
    openings_checked: openings.length,
    openings_changed: openings.filter((r) => r === 'changed').length,
  };
}

/** One entry per candidate of the round, in name order, so two runs give the same file (AC-8). */
export function candidateStats(
  runs: readonly EvalRunRecord[],
  ratings: readonly EvalImageRatingRecord[],
): AiCandidateStats[] {
  const byRef = new Map<string, EvalImageRatingRecord[]>();
  for (const r of ratings) byRef.set(r.output_ref, [...(byRef.get(r.output_ref) ?? []), r]);
  const groups = new Map<string, EvalRunRecord[]>();
  for (const run of runs) {
    const name = candidateName(run);
    groups.set(name, [...(groups.get(name) ?? []), run]);
  }
  return [...groups.entries()]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([name, rows]) => statsOf(name, rows, byRef));
}
