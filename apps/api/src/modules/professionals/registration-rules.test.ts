import { describe, expect, it } from 'vitest';
import {
  areaIssues,
  isPincode,
  nextRegistrationStep,
  registrationMissing,
  styleIssues,
} from './registration-rules';

/** HZ-01 AC-3: pincode, area, style and completeness rules as pure functions. */
describe('registration v2 rules', () => {
  const pincodes: Array<[string, boolean]> = [
    ['560034', true],
    ['110001', true],
    ['122002', true],
    ['999999', true],
    ['12345', false],
    ['1234567', false],
    ['012345', false],
    ['56003a', false],
    ['', false],
    [' 560034', false],
    ['560 034', false],
    ['५६००३४', false],
  ];
  it.each(pincodes)('pincode %j valid=%s', (code, ok) => {
    expect(isPincode(code)).toBe(ok);
  });

  it('refuses more than 30 areas across localities and pincodes, naming the field', () => {
    const localities = Array.from(
      { length: 24 },
      (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`,
    );
    const codes = ['560034', '560035', '560036', '560037', '560038', '560039', '560040'];
    expect(areaIssues(localities, codes)).toEqual([{ path: 'pincodes', rule: 'too_many_areas' }]);
    expect(areaIssues(localities, codes.slice(0, 6))).toEqual([]);
  });

  it('refuses a repeated pincode and an empty area list', () => {
    expect(areaIssues([], ['560034', '560034'])).toEqual([
      { path: 'pincodes.1', rule: 'duplicate' },
    ]);
    expect(areaIssues([], [])).toEqual([{ path: 'pincodes', rule: 'no_areas' }]);
  });

  it('allows at most five distinct styles', () => {
    const ids = ['a', 'b', 'c', 'd', 'e', 'f'];
    expect(styleIssues(ids)).toEqual([{ path: 'style_ids', rule: 'too_many_styles' }]);
    expect(styleIssues(ids.slice(0, 5))).toEqual([]);
    expect(styleIssues(['a', 'a'])).toEqual([{ path: 'style_ids.1', rule: 'duplicate' }]);
  });

  it('names what is missing and the next step in order', () => {
    const empty = { hasPrimary: true, areas: 0, bands: 0, languages: 0, stepsSeen: [] as string[] };
    expect(registrationMissing(empty)).toEqual(['service_area', 'budget_bands', 'languages']);
    expect(nextRegistrationStep(empty)).toBe('areas');
    const done = {
      hasPrimary: true,
      areas: 2,
      bands: 1,
      languages: 2,
      stepsSeen: ['styles', 'business'],
    };
    expect(registrationMissing(done)).toEqual([]);
    expect(nextRegistrationStep(done)).toBe('listing_rule');
    expect(
      nextRegistrationStep({ ...done, stepsSeen: ['styles', 'business', 'listing_rule'] }),
    ).toBeNull();
    expect(nextRegistrationStep({ ...done, languages: 0 })).toBe('languages');
  });
});
