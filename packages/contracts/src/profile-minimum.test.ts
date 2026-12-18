import { describe, expect, it } from 'vitest';
import {
  PROFILE_BIO_CHARS,
  PROFILE_HEADLINE_CHARS,
  ProfileMinimumCode,
  profileMinimum,
  type ProfileMinimumFacts,
} from './professionals';

/** HZ-02 (AC-2): every code of the profile minimum, with its boundaries. TEST FIXTURES. */

const complete: ProfileMinimumFacts = {
  headline: 'TEST Interiors for Gurugram homes',
  bio: 'x'.repeat(PROFILE_BIO_CHARS.min),
  serviceAreas: 1,
  budgetBands: 1,
  languages: 1,
  hasCoverOrLogo: true,
  bestProjectPhotos: 3,
};
const codes = (f: Partial<ProfileMinimumFacts>) =>
  profileMinimum({ ...complete, ...f }).map((m) => m.code);

describe('profileMinimum (HZ-02)', () => {
  it('a complete profile needs nothing', () => {
    expect(profileMinimum(complete)).toEqual([]);
  });

  it('each of the 7 codes appears alone when only its fact is short', () => {
    const cases: [Partial<ProfileMinimumFacts>, string][] = [
      [{ headline: null }, 'headline'],
      [{ bio: 'too short' }, 'bio'],
      [{ serviceAreas: 0 }, 'service_area'],
      [{ budgetBands: 0 }, 'budget_band'],
      [{ languages: 0 }, 'language'],
      [{ hasCoverOrLogo: false }, 'cover'],
      [{ bestProjectPhotos: 2 }, 'project_photos'],
    ];
    expect(new Set(cases.map(([, c]) => c))).toEqual(new Set(ProfileMinimumCode.options));
    for (const [f, code] of cases) expect(codes(f)).toEqual([code]);
  });

  it('length limits are inclusive and count trimmed characters', () => {
    const { min: hMin, max: hMax } = PROFILE_HEADLINE_CHARS;
    expect(codes({ headline: 'x'.repeat(hMin) })).toEqual([]);
    expect(codes({ headline: 'x'.repeat(hMax) })).toEqual([]);
    expect(codes({ headline: 'x'.repeat(hMin - 1) })).toEqual(['headline']);
    expect(codes({ headline: 'x'.repeat(hMax + 1) })).toEqual(['headline']);
    expect(codes({ headline: `   ${'x'.repeat(hMin - 1)}   ` })).toEqual(['headline']);
    expect(codes({ bio: 'x'.repeat(PROFILE_BIO_CHARS.max) })).toEqual([]);
    expect(codes({ bio: 'x'.repeat(PROFILE_BIO_CHARS.max + 1) })).toEqual(['bio']);
  });

  it('every item says what to add, why, and where to go', () => {
    const all = profileMinimum({
      headline: null,
      bio: null,
      serviceAreas: 0,
      budgetBands: 0,
      languages: 0,
      hasCoverOrLogo: false,
      bestProjectPhotos: 0,
    });
    expect(all).toHaveLength(7);
    for (const m of all) {
      expect(m.label.length).toBeGreaterThan(5);
      expect(m.reason).toMatch(/\.$/);
      expect(m.jump_to).toMatch(/^[a-z.]+$/);
      expect(`${m.label} ${m.reason}`).not.toMatch(/—/);
    }
  });
});
