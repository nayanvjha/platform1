import { describe, expect, it } from 'vitest';
import {
  activeFilterCount,
  directoryParams,
  directoryQuery,
  directoryRequest,
  priceLine,
} from './directory-filters';

/** HZ-06 web: filters live in the URL as codes only; malformed values are dropped, never sent. */
describe('directory filters in the URL', () => {
  it('keeps valid codes and drops malformed ones', () => {
    const p = directoryParams({
      budget: '5_to_15l',
      lang: ['hi', 'en', 'xx', 'hi'],
      replies: '24',
      pincode: '560034',
    });
    expect(p).toEqual({
      budget: '5_to_15l',
      languages: ['hi', 'en'],
      replies: 24,
      pincode: '560034',
      cursor: null,
    });
    expect(activeFilterCount(p)).toBe(4);
    const bad = directoryParams({ budget: 'cheap', replies: '12', pincode: '012345' });
    expect(bad).toMatchObject({ budget: null, replies: null, pincode: null, languages: [] });
    expect(activeFilterCount(bad)).toBe(0);
  });

  it('builds the directory body and the More link with the same filters', () => {
    const p = directoryParams({ budget: 'under_5l', lang: 'ta' });
    expect(directoryRequest(p, 24)).toEqual({
      limit: 24,
      budget_band: 'under_5l',
      languages: ['ta'],
    });
    expect(directoryQuery(p, 'abc')).toBe('budget=under_5l&lang=ta&cursor=abc');
  });

  it('says the starting price in rupees with its basis', () => {
    expect(priceLine({ price_from_paise: 150000, price_basis: 'per_sqft' })).toBe(
      'From Rs 1,500 per sq ft',
    );
    expect(priceLine({ price_from_paise: null, price_basis: null })).toBeNull();
  });
});
