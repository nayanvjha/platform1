import { REVIEW_RATING_MIN_COUNT, type ReviewAnswers, type ReviewSummary } from '@tatva/contracts';

/**
 * HZ-05: the review numbers, computed only from stored published reviews (P8: no invented rating).
 * Pure, so the rounding and the below-threshold rule are tested without a database.
 */
export interface StoredStats {
  reviewCount: number;
  /** Two decimals, or null with no reviews. */
  ratingAvg: number | null;
  distribution: ReviewSummary['distribution'];
  answerCounts: ReviewSummary['answer_counts'];
}

export function computeStats(
  rows: readonly { rating: number; answers: ReviewAnswers }[],
): StoredStats {
  const distribution = { '1': 0, '2': 0, '3': 0, '4': 0, '5': 0 };
  const answerCounts = { on_time: 0, on_budget: 0, clean_site: 0 };
  let sum = 0;
  for (const r of rows) {
    distribution[String(r.rating) as keyof typeof distribution] += 1;
    sum += r.rating;
    if (r.answers.on_time) answerCounts.on_time += 1;
    if (r.answers.on_budget) answerCounts.on_budget += 1;
    if (r.answers.clean_site) answerCounts.clean_site += 1;
  }
  const n = rows.length;
  return {
    reviewCount: n,
    ratingAvg: n === 0 ? null : Math.round((sum / n) * 100) / 100,
    distribution,
    answerCounts,
  };
}

/** The average a person may see: one decimal, and only from the threshold (else "New on Tatva"). */
export function shownAverage(count: number, avg: number | null): number | null {
  if (avg === null || count < REVIEW_RATING_MIN_COUNT) return null;
  return Math.round(avg * 10) / 10;
}

/** A card's stored average, unrounded, held back below the same threshold. */
export function cardAverage(count: number | null | undefined, avg: number | null | undefined) {
  return avg != null && (count ?? 0) >= REVIEW_RATING_MIN_COUNT ? avg : null;
}

export function summaryOf(s: StoredStats): ReviewSummary {
  return {
    review_count: s.reviewCount,
    rating_avg: shownAverage(s.reviewCount, s.ratingAvg),
    distribution: s.distribution,
    answer_counts: s.answerCounts,
  };
}

/** "R." from a name; "A homeowner" when the account is closed or there is no name (FR-8). */
export function authorLabel(name: string | null, status: string): string {
  const first = name?.trim().charAt(0);
  if (status === 'deleted' || !first) return 'A homeowner';
  return `${first.toUpperCase()}.`;
}
