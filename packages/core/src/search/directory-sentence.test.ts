import { describe, expect, it } from 'vitest';
import { directorySentence } from './directory-sentence';

const unknown = (...words: string[]) => words.map((text) => ({ text, reason: 'unknown' }));

describe('PT-06 FR-4: a sentence for the directory', () => {
  it('gives the trade and language as filters and keeps a place it has no filter for as words', () => {
    // The staging answer to "carpenter in Delhi who speaks Hindi", 27 Dec 2026.
    const s = directorySentence({
      chips: [{ kind: 'trade', slug: 'carpenters', label: 'Carpenter' }],
      not_understood: unknown('delhi', 'who', 'speaks', 'hindi'),
      scope_chips: [
        { key: 'trade', value: 'carpenters', label: 'Carpenter' },
        { key: 'language', value: 'hi', label: 'Hindi' },
      ],
    });
    expect(s).toMatchObject({ languages: ['hi'], rest: 'delhi', city: null, notUsed: [] });
    expect(s?.trade?.slug).toBe('carpenters');
  });

  it('gives the city, the budget with the words it came from, the area, and says what is not used', () => {
    const s = directorySentence({
      chips: [
        { kind: 'city', slug: 'gurugram', label: 'Gurugram' },
        { kind: 'area', slug: 'sector-56', label: 'Sector 56' },
        { kind: 'room', slug: 'kitchen', label: 'Kitchen' },
      ],
      not_understood: [{ text: '8 lakh', reason: 'amount' }],
      scope_chips: [
        { key: 'city', value: 'gurugram', label: 'Gurugram' },
        { key: 'budget_band', value: '5_to_15l', label: '5 to 15 lakh', words: 'under 8 lakh' },
      ],
    });
    expect(s).toEqual({
      trade: null,
      areas: [{ slug: 'sector-56', label: 'Sector 56' }],
      styles: [],
      city: 'gurugram',
      budget: { band: '5_to_15l', words: 'under 8 lakh' },
      languages: [],
      rest: '',
      notUsed: ['Kitchen'],
    });
  });

  it('is a plain search when the words name no filter, as a person’s name does', () => {
    expect(
      directorySentence({
        chips: [],
        not_understood: unknown('kavya', 'malhotra'),
        scope_chips: [],
      }),
    ).toBeNull();
    expect(
      directorySentence({
        chips: [{ kind: 'room', slug: 'kitchen', label: 'Kitchen' }],
        not_understood: [],
      }),
    ).toBeNull();
  });
});
