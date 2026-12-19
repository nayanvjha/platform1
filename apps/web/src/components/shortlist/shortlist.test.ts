import type { ShortlistCompareColumn } from '@tatva/contracts';
import { describe, expect, it } from 'vitest';
import { canCompare, compareRows, repliesIn, SHORTLIST_COPY } from './shortlist-model';

/** HZ-08 web: the compare is facts in words, folded where everyone matches, and picks no winner. */
const col = (n: number, over: Partial<ShortlistCompareColumn> = {}): ShortlistCompareColumn => ({
  professional_id: `00000000-0000-4000-8000-00000000000${n}`,
  available: true,
  slug: `pro-${n}`,
  display_name: `Pro ${n}`,
  business_name: null,
  trade: 'Interior designer',
  areas: ['Sector 56'],
  budget_bands: ['5_to_15l'],
  languages: ['en'],
  years_experience: 8,
  first_reply_median_s: 3600,
  verified_claims: [],
  published_projects: 3,
  note: null,
  ...over,
});

describe('compare rows', () => {
  it('folds rows where every column matches and keeps differences in words', () => {
    const rows = compareRows([col(1), col(2, { languages: ['en', 'hi'], published_projects: 5 })]);
    const by = Object.fromEntries(rows.map((r) => [r.key, r]));
    expect(by.trade!.same).toBe(true);
    expect(by.languages!.same).toBe(false);
    expect(by.languages!.values).toEqual(['English', 'English, Hindi']);
    expect(by.projects!.values).toEqual(['3', '5']);
    expect(by.note!.same).toBe(false);
  });
  it('shows an unavailable column as words and never folds with it', () => {
    const rows = compareRows([col(1), col(2, { available: false, note: 'Liked the portfolio' })]);
    const by = Object.fromEntries(rows.map((r) => [r.key, r]));
    expect(by.trade!.values[1]).toBe(SHORTLIST_COPY.unavailable);
    expect(by.trade!.same).toBe(false);
    expect(by.note!.values[1]).toBe('Liked the portfolio');
  });
  it('names missing facts instead of guessing, and has no score or winner row', () => {
    const rows = compareRows([
      col(1, { years_experience: null, first_reply_median_s: null }),
      col(2),
    ]);
    expect(rows.find((r) => r.key === 'experience')!.values[0]).toBe(SHORTLIST_COPY.notStated);
    expect(rows.find((r) => r.key === 'reply')!.values[0]).toBe(SHORTLIST_COPY.notStated);
    expect(JSON.stringify(rows)).not.toMatch(/score|winner|best match|rank/i);
  });
  it('allows two or three ticks only and writes reply time in words', () => {
    expect([1, 2, 3, 4].map(canCompare)).toEqual([false, true, true, false]);
    expect(repliesIn(3600)).toBe('Usually replies in 1 hour');
    expect(repliesIn(30)).toBe('Usually replies in 1 minute');
    expect(repliesIn(null)).toBeNull();
  });
});
