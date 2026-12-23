import { describe, expect, it } from 'vitest';
import { consentContentSha256, consentFactsFor, type ConsentContentFacts } from './consent-rules';

/** P2.6: the content hash that freezes what a homeowner was asked to agree to. */
const base: ConsentContentFacts = {
  title: 'Warm neutral 3BHK',
  description: 'Oak veneer and lime plaster.',
  roomType: 'living',
  year: 2026,
  localityId: null,
  aiEdited: false,
  images: [
    { id: '00000000-0000-4000-8000-000000000002', caption: null },
    { id: '00000000-0000-4000-8000-000000000001', caption: 'Sofa wall' },
  ],
};

describe('consentContentSha256', () => {
  it('is a stable hex digest that ignores photo order', () => {
    const a = consentContentSha256(base);
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(consentContentSha256({ ...base, images: [...base.images].reverse() })).toBe(a);
  });

  it('changes with any word, photo, caption or the Tatva AI mark', () => {
    const a = consentContentSha256(base);
    const changed: Partial<ConsentContentFacts>[] = [
      { title: 'Warm neutral 3BHK.' },
      { description: null },
      { roomType: 'kitchen' },
      { year: 2025 },
      { localityId: '00000000-0000-4000-8000-0000000000aa' },
      { aiEdited: true },
      { images: base.images.slice(1) },
      { images: [base.images[0]!, { ...base.images[1]!, caption: 'Other words' }] },
    ];
    for (const c of changed) expect(consentContentSha256({ ...base, ...c })).not.toBe(a);
  });
});

describe('consentFactsFor: which client reads the job facts, and how', () => {
  const p = {
    description: 'Oak and lime.',
    areaSqft: 1200,
    jobBudgetBand: '5_to_15l',
    scope: ['renovation'],
  };
  const LINE = '1,200 sq ft · 5 to 15 lakh · Renovation';
  it('sends fields to a client that names them and leaves the words alone', () => {
    expect(consentFactsFor(true, p)).toEqual({
      description: 'Oak and lime.',
      fields: { area_sqft: 1200, budget_band: '5_to_15l', scope: ['renovation'] },
      complete: true,
    });
  });
  it('writes the same facts into the words for any other client', () => {
    expect(consentFactsFor(false, p)).toEqual({
      description: `Oak and lime.\n\n${LINE}`,
      fields: {},
      complete: true,
    });
    expect(consentFactsFor(false, { ...p, description: null }).description).toBe(LINE);
    const none = { description: 'Oak.', areaSqft: null, jobBudgetBand: null, scope: [] };
    expect(consentFactsFor(false, none)).toEqual({
      description: 'Oak.',
      fields: {},
      complete: true,
    });
  });
  it('is not complete one character past the length an installed app accepts', () => {
    const room = 600 - LINE.length - 2;
    expect(consentFactsFor(false, { ...p, description: 'x'.repeat(room) }).complete).toBe(true);
    expect(consentFactsFor(false, { ...p, description: 'x'.repeat(room + 1) }).complete).toBe(
      false,
    );
  });
});
