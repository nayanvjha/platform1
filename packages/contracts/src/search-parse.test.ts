import { describe, expect, it } from 'vitest';
import { IdeasSearchBody } from './ideas';
import {
  ideasSearchOf,
  SearchParseBody,
  SearchParseModelOutput,
  SearchParseResult,
  studioFindOf,
  type ParsedChip,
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
