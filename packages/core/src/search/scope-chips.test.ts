import { describe, expect, it } from 'vitest';
import {
  bandOf,
  languagesFromText,
  pincodeFromText,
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
    expect(pincodeFromText('architect near 411001')).toBe('411001');
    expect(pincodeFromText('call 98765 43210')).toBeNull();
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

  it('keeps room, style, colour and material for boards and lists the rest', () => {
    const r = scopeChips('boards', read, 'warm modern kitchen in Pune', vocab);
    expect(r.chips.map((c) => c.key)).toEqual(['room', 'style', 'colour_family']);
    expect(r.not_used_here).toEqual(['Pune', 'Comfort']);
  });

  it('reads the directory keys for professionals: trade, budget band, language, pincode', () => {
    const sentence =
      'interior designer for a kitchen under 8 lakh in Pune 411001 who speaks Marathi';
    const r = scopeChips('professionals', read, sentence, vocab);
    expect(r.chips.map((c) => `${c.key}:${c.value}`)).toEqual([
      'style:warm-modern',
      'city:pune',
      'trade:interior-designers',
      'budget_band:5_to_15l',
      'language:mr',
      'pincode:411001',
    ]);
    expect(r.chips.find((c) => c.key === 'budget_band')?.words).toBe('under 8 lakh');
    expect(r.not_used_here).toEqual(['Kitchen', 'Beige']);
  });

  it('finds languages by name in English and Devanagari', () => {
    expect(languagesFromText('हिंदी and English please')).toEqual(['hi', 'en']);
  });
});
