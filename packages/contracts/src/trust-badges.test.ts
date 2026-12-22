import { describe, expect, it } from 'vitest';
import { type BadgeFacts, evaluateBadge, type TrustBadgeCode } from './trust-badges';

/** HZ-11 AC-2: each rule one below its threshold, at it and one above. TEST FIXTURES only. */
const none: BadgeFacts = {
  verified: false,
  coaChecked: false,
  replySample: 0,
  medianFirstReplyS: null,
  jobs: 0,
  reviewCount: 0,
  reviewAverage: null,
  completeDays: null,
};
const held = (code: TrustBadgeCode, f: Partial<BadgeFacts>) =>
  evaluateBadge(code, { ...none, ...f }).held;
const quick = { replySample: 10, medianFirstReplyS: 4 * 3600 };
const rated = { reviewCount: 10, reviewAverage: 4.5 };

describe('badge rules at their thresholds', () => {
  it.each<[TrustBadgeCode, Partial<BadgeFacts>, Partial<BadgeFacts>, Partial<BadgeFacts>]>([
    ['verified', { verified: false }, { verified: true }, { verified: true }],
    ['coa_checked', { coaChecked: false }, { coaChecked: true }, { coaChecked: true }],
    ['jobs_on_tatva', { jobs: 0 }, { jobs: 1 }, { jobs: 2 }],
    ['complete_profile', { completeDays: 29 }, { completeDays: 30 }, { completeDays: 31 }],
    [
      'responds_quickly',
      { ...quick, medianFirstReplyS: 4 * 3600 + 1 },
      quick,
      { ...quick, medianFirstReplyS: 4 * 3600 - 1 },
    ],
    ['well_reviewed', { ...rated, reviewCount: 9 }, rated, { ...rated, reviewCount: 11 }],
  ])('%s', (code, below, at, above) => {
    expect([held(code, below), held(code, at), held(code, above)]).toEqual([false, true, true]);
  });

  it('also needs the sample for a quick reply and the average for reviews', () => {
    expect(held('responds_quickly', { ...quick, replySample: 9 })).toBe(false);
    expect(held('well_reviewed', { ...rated, reviewAverage: 4.49 })).toBe(false);
    expect(held('complete_profile', {})).toBe(false);
  });
});
