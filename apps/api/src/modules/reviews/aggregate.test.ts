import { describe, expect, it } from 'vitest';
import { authorLabel, computeStats, shownAverage, summaryOf } from './aggregate';

describe('HZ-05 review numbers', () => {
  it('counts, averages to two places and fills the distribution', () => {
    const s = computeStats([
      { rating: 5, answers: { on_time: true } },
      { rating: 4, answers: { on_time: true, clean_site: true } },
      { rating: 4, answers: {} },
    ]);
    expect(s.reviewCount).toBe(3);
    expect(s.ratingAvg).toBe(4.33);
    expect(s.distribution).toEqual({ '1': 0, '2': 0, '3': 0, '4': 2, '5': 1 });
    expect(s.answerCounts).toEqual({ on_time: 2, on_budget: 0, clean_site: 1 });
  });

  it('has no average with no reviews', () => {
    expect(computeStats([]).ratingAvg).toBeNull();
  });

  it('shows no number below 3 reviews (New on Tatva), one decimal from 3', () => {
    expect(shownAverage(2, 5)).toBeNull();
    expect(shownAverage(0, null)).toBeNull();
    expect(shownAverage(3, 4.33)).toBe(4.3);
    expect(shownAverage(12, 4.65)).toBe(4.7);
    expect(
      summaryOf(
        computeStats([
          { rating: 5, answers: {} },
          { rating: 5, answers: {} },
        ]),
      ).rating_avg,
    ).toBeNull();
  });

  it('names the author by initial, or "A homeowner" once the account is closed', () => {
    expect(authorLabel('ritu menon', 'active')).toBe('R.');
    expect(authorLabel(null, 'deleted')).toBe('A homeowner');
    expect(authorLabel('Ritu', 'deleted')).toBe('A homeowner');
    expect(authorLabel('  ', 'active')).toBe('A homeowner');
  });
});
