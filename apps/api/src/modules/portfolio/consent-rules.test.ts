import { describe, expect, it } from 'vitest';
import { consentContentSha256, type ConsentContentFacts } from './consent-rules';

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
