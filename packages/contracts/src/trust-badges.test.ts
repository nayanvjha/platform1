import { describe, expect, it } from 'vitest';
import {
  type BadgeFacts,
  evaluateBadge,
  evaluateBadges,
  TRUST_BADGE_CODES,
  type TrustBadgeCode,
} from './trust-badges';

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

  it('gives each of the six held badges a meaning and a filled-in basis (AC-5)', () => {
    const all = evaluateBadges({
      verified: true,
      coaChecked: true,
      ...quick,
      jobs: 3,
      ...rated,
      completeDays: 45,
    });
    expect(all.map((b) => b.code)).toEqual([...TRUST_BADGE_CODES]);
    expect(all).toHaveLength(6);
    for (const b of all) {
      expect(b.held, b.code).toBe(true);
      expect(b.meaning.trim(), b.code).not.toBe('');
      expect(b.basis.length, b.code).toBeGreaterThan(0);
      for (const line of b.basis) {
        expect(line.label.trim(), b.code).not.toBe('');
        expect(line.value.trim(), b.code).not.toMatch(/^(|0|none|Not .*)$/);
      }
    }
  });

  it('also needs the sample for a quick reply and the average for reviews', () => {
    expect(held('responds_quickly', { ...quick, replySample: 9 })).toBe(false);
    expect(held('well_reviewed', { ...rated, reviewAverage: 4.49 })).toBe(false);
    expect(held('complete_profile', {})).toBe(false);
  });
});
