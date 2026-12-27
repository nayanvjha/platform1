import { DirectoryQuery } from '@tatva/contracts';
import { describe, expect, it } from 'vitest';
import {
  activeFilterCount,
  clearedQuery,
  directoryParams,
  directoryQuery,
  directoryRequest,
  priceLine,
  ratingLine,
  withoutQuery,
} from './directory-filters';

/** HZ-06 web: filters live in the URL as codes only; malformed values are dropped, never sent. */
describe('directory filters in the URL', () => {
  it('keeps valid codes and drops malformed ones', () => {
    const p = directoryParams(
      { budget: '5_to_15l', lang: ['hi', 'en', 'xx', 'hi'], replies: '24' },
      '560034',
    );
    expect(p).toEqual({
      budget: '5_to_15l',
      languages: ['hi', 'en'],
      replies: 24,
      pincode: '560034',
      cursor: null,
      trade: null,
      area: null,
      styles: [],
      rating: null,
      includeNew: false,
      project: null,
      city: null,
      anyCity: false,
    });
    expect(activeFilterCount(p)).toBe(4);
    const bad = directoryParams({ budget: 'cheap', replies: '12' }, '012345');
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

  it('carries trade, area, style and rating, and can drop one of them', () => {
    const style = '00000000-0000-4000-8000-000000000007';
    const p = directoryParams({
      trade: 'interior-designers',
      area: 'sector-56',
      style: [style, 'nope'],
      rating: '4.5',
      new: '1',
    });
    expect(directoryRequest(p, 24)).toEqual({
      limit: 24,
      category: 'interior-designers',
      locality: ['sector-56'],
      style_ids: [style],
      min_rating: 4.5,
      include_new: true,
    });
    expect(DirectoryQuery.safeParse(directoryRequest(p, 24)).success).toBe(true);
    expect(withoutQuery(p, 'min_rating')).toBe(
      `trade=interior-designers&area=sector-56&style=${style}`,
    );
    expect(directoryParams({ trade: '12 MG Road, Indiranagar' }).trade).toBeNull();
  });

  it('puts only codes in the URL: a free-text address never gets there', () => {
    const address = '14 2nd Cross, Indiranagar';
    const p = directoryParams({ area: address, trade: address, q: address }, address);
    expect(directoryQuery(p, null)).toBe('');
  });

  it('never takes a pincode from the URL or puts one into it', () => {
    expect(directoryParams({ pincode: '560034' }).pincode).toBeNull();
    const held = directoryParams({ budget: 'under_5l' }, '560034');
    expect(directoryRequest(held, 24)).toMatchObject({ pincode: '560034' });
    expect(directoryQuery(held, 'abc')).not.toMatch(/pincode|560034/);
    for (const key of ['budget_band', 'pincode'] as const)
      expect(withoutQuery(held, key)).not.toMatch(/pincode|560034/);
  });

  it('INT-01: starts in the city of a project, and remembers when the city was taken away', () => {
    const project = '00000000-0000-4000-8000-000000000009';
    const p = directoryParams({ project, city: 'indore', budget: 'under_5l' });
    expect(directoryRequest(p, 24)).toEqual({ limit: 24, budget_band: 'under_5l', city: 'indore' });
    expect(DirectoryQuery.safeParse(directoryRequest(p, 24)).success).toBe(true);
    expect(activeFilterCount(p)).toBe(2);
    expect(directoryQuery(p, null)).toBe(`budget=under_5l&project=${project}&city=indore`);

    const without = withoutQuery(p, 'city');
    expect(without).toBe(`budget=under_5l&project=${project}&city=any`);
    const any = directoryParams(Object.fromEntries(new URLSearchParams(without)));
    expect(any).toMatchObject({ project, city: null, anyCity: true });
    expect(directoryRequest(any, 24)).not.toHaveProperty('city');
    expect(directoryRequest(any, 24)).not.toHaveProperty('project');

    // Clearing the filters keeps the project, and does not choose its city again.
    expect(clearedQuery(p)).toBe(`project=${project}&city=any`);
    expect(clearedQuery(directoryParams({ budget: 'under_5l' }))).toBe('');
    // Words are never a city, and an id that is not one is dropped.
    expect(directoryParams({ project: 'mine', city: '12 MG Road' })).toMatchObject({
      project: null,
      city: null,
    });
  });

  it('states a rating only from published reviews', () => {
    expect(ratingLine({ rating_avg: 4.6, review_count: 12 })).toBe('4.6 (12 reviews)');
    // Below 3 reviews a card never shows a number (HZ-05 FR-6).
    for (const review_count of [0, 1, 2])
      expect(ratingLine({ rating_avg: null, review_count })).toBe('New on Tatva');
    // Reviews are off: the server sends no count, so the card says nothing.
    expect(ratingLine({ rating_avg: null, review_count: null })).toBeNull();
    expect(ratingLine({})).toBeNull();
  });

  it('says the starting price in rupees with its basis', () => {
    expect(priceLine({ price_from_paise: 150000, price_basis: 'per_sqft' })).toBe(
      'From Rs 1,500 per sq ft',
    );
    expect(priceLine({ price_from_paise: null, price_basis: null })).toBeNull();
  });
});
