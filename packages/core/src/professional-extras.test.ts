import { describe, expect, it } from 'vitest';
import {
  PROFESSIONAL_DECLARATION,
  PROFESSIONAL_DECLARATION_VERSIONS,
  PROFESSIONAL_RATE_BASES,
  PROFESSIONAL_RATE_BASIS_LABEL,
  rateBasesFor,
} from './professional-extras';

describe('price bases by trade', () => {
  it('gives each trade its own bases, in list order', () => {
    expect(rateBasesFor(['painters'])).toEqual(['per_sqft', 'per_room']);
    expect(rateBasesFor(['electricians'])).toEqual(['per_point', 'per_visit', 'per_day']);
    expect(rateBasesFor(['architects'])).toEqual(['design_fee_sqft', 'per_visit', 'per_project']);
    expect(rateBasesFor(['furniture'])).toEqual(['per_sqft', 'per_piece', 'per_project']);
  });

  it('joins the bases of every trade held, without repeats', () => {
    expect(rateBasesFor(['painters', 'plumbers'])).toEqual([
      'per_sqft',
      'per_room',
      'per_point',
      'per_visit',
      'per_day',
    ]);
    expect(rateBasesFor([])).toEqual([]);
  });

  it('allows every basis for Other Specialist and for a trade staff added later', () => {
    for (const slug of ['other-specialists', 'waterproofing', 'constructor'])
      expect(rateBasesFor([slug]), slug).toEqual([...PROFESSIONAL_RATE_BASES]);
  });

  it('names every basis', () => {
    expect(Object.keys(PROFESSIONAL_RATE_BASIS_LABEL).sort()).toEqual(
      [...PROFESSIONAL_RATE_BASES].sort(),
    );
  });
});

describe('the declaration', () => {
  it('accepts its own version and has no dash punctuation', () => {
    expect(PROFESSIONAL_DECLARATION_VERSIONS).toContain(PROFESSIONAL_DECLARATION.version);
    expect(PROFESSIONAL_DECLARATION.text).not.toMatch(/\p{Pd}/u);
  });
});
