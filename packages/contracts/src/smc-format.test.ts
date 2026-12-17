import { describe, expect, it } from 'vitest';
import { bandWords, formatAsOf, formatRupees, labelWords, provenanceKind } from './smc-format';

describe('SMC-17 shared wording', () => {
  it('formats paise in the Indian grouping and dates as "13 Dec 2026"', () => {
    expect(formatRupees(10_000_000_00)).toBe('Rs 1,00,00,000');
    expect(formatAsOf('2026-01-05')).toBe('5 Jan 2026');
    expect(formatAsOf('not a date')).toBe('not a date');
  });

  it('a band always carries "Estimate"', () => {
    expect(
      bandWords({
        state: 'shown',
        scope: 'board',
        low_paise: 100,
        high_paise: 200,
        as_of: '2026-12-13',
        basis: 'b',
      }),
    ).toMatch(/^Estimate /);
  });

  it('labels come from server fields and say Tatva AI, never bare AI', () => {
    const k = provenanceKind({ made_with_ai: true, source_kind: 'tatva_owned' });
    expect(labelWords(k)).toBe('Made with Tatva AI');
    for (const kind of ['real_project', 'licensed', 'catalogue_item', 'sample'] as const) {
      expect(labelWords(kind)).not.toMatch(/\bAI\b/);
    }
  });
});
