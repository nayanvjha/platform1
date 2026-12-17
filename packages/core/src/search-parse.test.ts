import { describe, expect, it } from 'vitest';
import { buildSearchDictionary } from './ideas-search';
import {
  acceptParse,
  allowedFilters,
  readSentence,
  takeAmounts,
  wordsOnly,
  type SentenceContext,
} from './search-parse';

/** SMC-10: what a sentence becomes, with and without a proposal. Sentences here are test fixtures. */
const dictionary = buildSearchDictionary([
  { kind: 'style', slug: 'japandi', name: 'Japandi' },
  { kind: 'style', slug: 'minimalist', name: 'Minimalist', synonyms: ['minimal'] },
  { kind: 'style', slug: 'warm-modern', name: 'Warm modern' },
  { kind: 'material', slug: 'teak', name: 'Teak', synonyms: ['sagwan'] },
  { kind: 'material', slug: 'teak-floor', name: 'Teak floor' },
  { kind: 'colour_family', slug: 'beige', name: 'Beige' },
  { kind: 'feature', slug: 'storage', name: 'Storage' },
]);
const ctx = (over: Partial<SentenceContext> = {}): SentenceContext => ({
  dictionary,
  surface: 'ideas',
  budgetWords: { luxury: ['high end'] },
  cities: [
    { slug: 'gurugram', name: 'Gurugram' },
    { slug: 'new-delhi', name: 'New Delhi' },
  ],
  ...over,
});
const keys = (chips: { kind: string; slug: string; source: string }[]) =>
  chips.map((c) => `${c.kind}:${c.slug}:${c.source}`);
const none = { room: [], style: [], colour_family: [], material: [], unknown_words: [] };

describe('takeAmounts', () => {
  it.each([
    ['bedroom under 3 lakh', ['3 lakh']],
    ['kitchen 2,00,000', ['2,00,000']],
    ['sofa ₹ 45000 only', ['₹ 45000']],
    ['under 50k', ['50k']],
    ['2 to 3 lakhs', ['2 to 3 lakhs']],
    ['1.5 crore villa', ['1.5 crore']],
    ['around 80000', ['80000']],
    ['3 lakh in delhi', ['3 lakh']],
    ['45000 in gurugram', ['45000']],
    ['rs. 900 lamp', ['rs. 900']],
  ])('reads money in "%s"', (s, want) => expect(takeAmounts(s).amounts).toEqual(want));

  it.each(['2 bhk flat', '3 bedroom', '1200 sq ft hall', '10 x 12 room', 'mk2000x lamp'])(
    'leaves "%s" alone where it is not money',
    (s) => expect(takeAmounts(s).amounts).toEqual([]),
  );
});

describe('readSentence', () => {
  it('reads the known words, the band, the city and the amount, and lists what it did not', () => {
    const r = readSentence(
      'I want a warm japandi bedroom with sagwan in New Delhi under 3 lakh',
      ctx(),
    );
    expect(keys(r.chips)).toEqual([
      'style:japandi:exact',
      'room:bedroom:exact',
      'material:teak:synonym',
      'city:new-delhi:exact',
    ]);
    expect(wordsOnly(r).leftOut).toEqual([
      { text: '3 lakh', reason: 'amount' },
      { text: 'warm', reason: 'unknown' },
    ]);
  });

  it('turns a band word into a band, and an amount never', () => {
    expect(keys(readSentence('luxury kitchen', ctx()).chips)).toContain('budget:luxury:exact');
    expect(keys(readSentence('high end kitchen', ctx()).chips)).toContain('budget:luxury:synonym');
    expect(readSentence('kitchen under 50 lakh', ctx()).chips.map((c) => c.kind)).toEqual(['room']);
  });

  it('keeps one band and one city, and names the second', () => {
    const r = readSentence('premium luxury kitchen gurugram new delhi', ctx());
    expect(keys(r.chips).filter((k) => /^(budget|city)/.test(k))).toEqual([
      'budget:premium:exact',
      'city:gurugram:exact',
    ]);
    expect(r.leftOut).toEqual([
      { text: 'luxury', reason: 'not_used_here' },
      { text: 'new delhi', reason: 'not_used_here' },
    ]);
  });

  it('knows no city while the city filter is off', () => {
    const r = readSentence('kitchen in gurugram', ctx({ cities: [] }));
    expect(r.chips.map((c) => c.kind)).toEqual(['room']);
    expect(r.unread).toEqual(['gurugram']);
  });

  it('says a band and a city are not used on Studio', () => {
    const r = readSentence('luxury kitchen gurugram', ctx({ surface: 'studio' }));
    expect(r.chips.map((c) => c.kind)).toEqual(['room']);
    expect(r.leftOut.map((l) => [l.text, l.reason])).toEqual([
      ['luxury', 'not_used_here'],
      ['gurugram', 'not_used_here'],
    ]);
  });

  it('never joins the words on either side of something it took out', () => {
    const r = readSentence('teak 3 lakh floor', ctx());
    expect(keys(r.chips)).toEqual(['material:teak:exact']);
    expect(r.unread).toEqual(['floor']);
  });
});

describe('acceptParse', () => {
  const read = () => readSentence('cosy calm bedroom', ctx());

  it('adds a listed value, with its source, and believes the unknown words', () => {
    const out = acceptParse(
      read(),
      { ...none, style: ['japandi'], unknown_words: ['cosy'] },
      dictionary,
    );
    expect(keys(out.chips)).toEqual(['room:bedroom:exact', 'style:japandi:tatva_ai']);
    expect(out.leftOut).toEqual([{ text: 'cosy', reason: 'unknown' }]);
    expect([out.added, out.refused]).toEqual([1, 0]);
  });

  it('refuses an invented value and then lists every unread word', () => {
    const out = acceptParse(
      read(),
      { ...none, style: ['japandi', 'hygge'], material: ['unobtainium'] },
      dictionary,
    );
    expect(keys(out.chips)).toEqual(['room:bedroom:exact', 'style:japandi:tatva_ai']);
    expect(out.refused).toBe(2);
    expect(out.leftOut.map((l) => l.text)).toEqual(['cosy', 'calm']);
  });

  it('never lists a word the person did not write', () => {
    const out = acceptParse(
      read(),
      { ...none, style: ['japandi'], unknown_words: ['secret'] },
      dictionary,
    );
    expect(out.leftOut).toEqual([]);
  });

  it('keeps what pass 1 read and the two-style cap', () => {
    const r = readSentence('japandi minimal cosy', ctx());
    const out = acceptParse(r, { ...none, style: ['warm-modern', 'japandi'] }, dictionary);
    expect(keys(out.chips)).toEqual(['style:japandi:exact', 'style:minimalist:synonym']);
    expect(out.refused).toBe(1);
  });

  it('offers only rooms, styles, colours and materials', () => {
    const a = allowedFilters(dictionary);
    expect(Object.keys(a)).toEqual(['room', 'style', 'colour_family', 'material']);
    expect(a.material.map((c) => c.slug)).toEqual(['teak', 'teak-floor']);
    expect(a.room.length).toBeGreaterThan(5);
  });
});
