import { describe, expect, it } from 'vitest';
import { IdeasSearchBody } from './ideas';
import {
  ideasSearchOf,
  ParsedChip,
  SearchBudgetAmountBandsSetting,
  SearchParseBody,
  SearchParseModelOutput,
  SearchParseResult,
  studioFindOf,
} from './search-parse';

/** SMC-10: what the "Show results" button sends, and what Tatva AI is allowed to answer. */
const chip = (kind: string, slug: string, label = slug) =>
  ({ kind, slug, label, source: 'exact' }) as ParsedChip;

describe('ideasSearchOf', () => {
  it('turns each chip into its own filter, and words only where no filter exists', () => {
    const sent = ideasSearchOf(
      [
        chip('room', 'kitchen'),
        chip('style', 'minimal'),
        chip('trade', 'carpenters'),
        chip('area', 'sector-56'),
        chip('colour_family', 'beige'),
        chip('material', 'teak'),
        chip('budget', 'premium'),
        chip('city', 'gurugram'),
        chip('furniture', 'sofa', 'Sofa'),
      ],
      'the sentence',
    );
    expect(sent).toEqual({
      q: 'Sofa',
      filters: {
        room: ['kitchen'],
        style: ['minimal'],
        category: 'carpenters',
        locality: ['sector-56'],
        colour_family: ['beige'],
        material: ['teak'],
        budget: 'premium',
        city: 'gurugram',
      },
    });
    expect(IdeasSearchBody.safeParse(sent).success).toBe(true);
  });

  it('sends no words when every chip is a filter, and the sentence when there are no chips', () => {
    const only = ideasSearchOf([chip('material', 'teak')], 'teak and zzyzx');
    expect(only).toEqual({ filters: { material: ['teak'] } });
    expect(IdeasSearchBody.safeParse(only).success).toBe(true);
    expect(ideasSearchOf([], 'zzyzx')).toEqual({ q: 'zzyzx' });
    expect(IdeasSearchBody.safeParse({}).success).toBe(false);
    expect(IdeasSearchBody.safeParse({ filters: {} }).success).toBe(false);
  });
});

describe('studioFindOf', () => {
  it('leaves out a band and a city, which Studio cannot filter by', () => {
    expect(
      studioFindOf([chip('room', 'kitchen'), chip('budget', 'premium'), chip('city', 'x')], 's'),
    ).toEqual({ chips: [{ kind: 'room', slug: 'kitchen' }] });
    expect(studioFindOf([chip('budget', 'premium')], 'the words')).toEqual({ q: 'the words' });
  });
});

describe('the shapes', () => {
  it('has no place for a band, a price or a city in what Tatva AI answers', () => {
    const ok = {
      room: [],
      style: [],
      colour_family: [],
      material: [],
      unknown_words: [],
      flags: { injection_suspected: false },
    };
    expect(SearchParseModelOutput.safeParse(ok).success).toBe(true);
    for (const extra of [{ budget: ['premium'] }, { city: ['delhi'] }, { price: 3 }])
      expect(SearchParseModelOutput.safeParse({ ...ok, ...extra }).success).toBe(false);
  });

  it('refuses an empty sentence, an unknown surface and an unknown answer key', () => {
    expect(SearchParseBody.safeParse({ q: ' ', surface: 'ideas' }).success).toBe(false);
    expect(SearchParseBody.safeParse({ q: 'teak', surface: 'shop' }).success).toBe(false);
    const answer = { chips: [], not_understood: [], mode: 'words_only', reason: 'guest' };
    expect(SearchParseResult.safeParse(answer).success).toBe(true);
    expect(SearchParseResult.safeParse({ ...answer, q: 'teak' }).success).toBe(false);
  });
});

describe('a band from an amount', () => {
  const band = { kind: 'budget', slug: 'comfort', label: 'Comfort', source: 'amount_band' };
  const basis = { quotation_count: 2, as_of: '2026-12-01T00:00:00.000Z' };
  it('always says what it rests on, and never which quotations', () => {
    expect(ParsedChip.safeParse({ ...band, basis }).success).toBe(true);
    expect(ParsedChip.safeParse(band).success).toBe(false);
    expect(ParsedChip.safeParse({ ...band, source: 'exact', basis }).success).toBe(false);
    expect(ParsedChip.safeParse({ ...band, basis: { ...basis, source_ids: [] } }).success).toBe(
      false,
    );
  });

  it('is published only with its date, its windows and its quotations', () => {
    const id = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;
    const comfort = {
      min_paise: 1,
      max_paise: 2,
      quotation_count: 2,
      source_ids: [id(1), id(2)],
    };
    const ok = {
      computed_at: basis.as_of,
      source: 'project_estimates',
      windows: {
        essential: { from: 0, to: 25 },
        comfort: { from: 25, to: 50 },
        premium: { from: 50, to: 90 },
        luxury: { from: 90, to: 100 },
      },
      min_sample: 2,
      bands: { bedroom: { comfort } },
    };
    const allows = (v: object) => SearchBudgetAmountBandsSetting.safeParse(v).success;
    expect(allows(ok)).toBe(true);
    for (const key of Object.keys(ok)) expect(allows({ ...ok, [key]: undefined })).toBe(false);
    const wrong = (over: object) => ({
      ...ok,
      bands: { bedroom: { comfort: { ...comfort, ...over } } },
    });
    expect(allows(wrong({ quotation_count: 3 }))).toBe(false);
    expect(allows(wrong({ source_ids: [id(1), id(1)] }))).toBe(false);
    expect(allows(wrong({ min_paise: 3 }))).toBe(false);
    expect(allows({ ...ok, bands: { garage_roof: { comfort } } })).toBe(false);
    expect(allows({ ...ok, windows: { ...ok.windows, comfort: { from: 20, to: 50 } } })).toBe(
      false,
    );
  });
});
