import { describe, expect, it } from 'vitest';
import {
  bandOf,
  languagesFromText,
  proBudgetFromText,
  scopeChips,
  type ReadChip,
} from './scope-chips';

const read: ReadChip[] = [
  { kind: 'room', slug: 'kitchen', label: 'Kitchen' },
  { kind: 'style', slug: 'warm-modern', label: 'Warm modern' },
  { kind: 'colour_family', slug: 'beige', label: 'Beige' },
  { kind: 'city', slug: 'pune', label: 'Pune' },
  { kind: 'budget', slug: 'comfort', label: 'Comfort' },
];
const vocab = {
  trades: [
    { slug: 'interior-designers', name: 'Interior designers', words: ['designer'] },
    { slug: 'architects', name: 'Architects' },
    { slug: 'modular-kitchens', name: 'Modular kitchens' },
  ],
};

describe('PT-06 scope chips', () => {
  it('maps amounts, ranges and ceilings to the four HZ-01 bands, keeping the words (FR-7)', () => {
    expect(proBudgetFromText('warm modern kitchen under 8 lakh in Pune')).toEqual({
      band: '5_to_15l',
      words: 'under 8 lakh',
    });
    expect(proBudgetFromText('5 to 10 lakh')).toEqual({ band: '5_to_15l', words: '5 to 10 lakh' });
    expect(proBudgetFromText('Rs 3 lakh')?.band).toBe('under_5l');
    expect(proBudgetFromText('₹8,00,000 kitchen')?.band).toBe('5_to_15l');
    expect(proBudgetFromText('1.2 crore villa')?.band).toBe('40l_plus');
    expect(proBudgetFromText('20 lakh')?.band).toBe('15_to_40l');
    expect(bandOf(5_00_000)).toBe('under_5l');
  });

  it('reads Hindi budget phrases in 4 of 4 cases (AC-7)', () => {
    expect(proBudgetFromText('8 lakh ke andar')).toEqual({
      band: '5_to_15l',
      words: '8 lakh ke andar',
    });
    expect(proBudgetFromText('10 lakh tak kitchen')?.band).toBe('5_to_15l');
    expect(proBudgetFromText('4 lakh se kam')?.band).toBe('under_5l');
    expect(proBudgetFromText('5 se 10 lakh')?.band).toBe('5_to_15l');
  });

  it('never reads a pincode or a size as a budget', () => {
    expect(proBudgetFromText('architect near 411001')).toBeNull();
    // 'designers' ends in 'rs': that is not a rupee mark.
    expect(proBudgetFromText('interior designers 411001')).toBeNull();
    expect(proBudgetFromText('rs 50000 for paint')?.band).toBe('under_5l');
    expect(proBudgetFromText('a 1200 sq ft flat')).toBeNull();
  });

  it('keeps the Ideas chips unchanged for scope ideas', () => {
    const r = scopeChips('ideas', read, 'warm modern kitchen in Pune', vocab);
    expect(r.chips.map((c) => `${c.key}:${c.value}`)).toEqual([
      'room:kitchen',
      'style:warm-modern',
      'colour_family:beige',
      'city:pune',
      'budget:comfort',
    ]);
    expect(r.not_used_here).toEqual([]);
  });

  it('keeps the words an Ideas budget band came from, amount or word (FR-7)', () => {
    const budget = (chip: Partial<ReadChip>, sentence: string) =>
      scopeChips(
        'ideas',
        [{ kind: 'budget', slug: 'premium', label: 'Premium', ...chip }],
        sentence,
        {
          trades: [],
          budgetWords: { premium: ['high end', 'luxury', 'premium'] },
        },
      ).chips[0]?.words;
    expect(budget({ source: 'amount_band' }, 'kitchen under 8 lakh')).toBe('under 8 lakh');
    expect(budget({ source: 'amount_band' }, 'kitchen 8 lakh ke andar')).toBe('8 lakh ke andar');
    expect(budget({ source: 'amount_band' }, 'kitchen 6,50,000')).toBe('6,50,000');
    expect(budget({ source: 'synonym' }, 'a high-end kitchen')).toBe('high end');
    // The band's own name adds nothing to say.
    expect(budget({ source: 'exact' }, 'a premium kitchen')).toBeUndefined();
  });

  it('leaves out of the ideas scope a kind the answer has no key for', () => {
    const r = scopeChips(
      'ideas',
      [{ kind: 'lighting', slug: 'cove', label: 'Cove' }],
      'cove',
      vocab,
    );
    expect(r.chips).toEqual([]);
  });

  it('keeps room, style, colour and material for boards and lists the rest', () => {
    const r = scopeChips('boards', read, 'warm modern kitchen in Pune', vocab);
    expect(r.chips.map((c) => c.key)).toEqual(['room', 'style', 'colour_family']);
    expect(r.not_used_here).toEqual(['Pune', 'Comfort']);
  });

  it('reads the directory keys for professionals: trade, budget band, language', () => {
    const sentence = 'interior designer for a kitchen under 8 lakh in Pune who speaks Marathi';
    const r = scopeChips('professionals', read, sentence, vocab);
    expect(r.chips.map((c) => `${c.key}:${c.value}`)).toEqual([
      'style:warm-modern',
      'city:pune',
      'trade:interior-designers',
      'budget_band:5_to_15l',
      'language:mr',
    ]);
    expect(r.chips.find((c) => c.key === 'budget_band')?.words).toBe('under 8 lakh');
    expect(r.not_used_here).toEqual(['Kitchen', 'Beige']);
  });

  it('finds languages by name in English and Devanagari', () => {
    expect(languagesFromText('हिंदी and English please')).toEqual(['hi', 'en']);
  });
});
