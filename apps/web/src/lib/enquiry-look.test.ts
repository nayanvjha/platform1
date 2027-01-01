import { describe, expect, it } from 'vitest';
import { safeReturnPath } from '@/components/sharing/return-path';
import { conceptFrom, enquireHref, lookFrom, lookOf, notesFrom, projectFrom } from './enquiry-look';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const read = (href: string) =>
  lookFrom(Object.fromEntries(new URL(href, 'https://tatva.example').searchParams));

describe('the look an enquiry starts from (INT-03)', () => {
  it('goes through the page address and the sign-in return unchanged', () => {
    const look = {
      source: 'board' as const,
      portfolio_image_id: id(1),
      style_ids: [1, 2, 3, 4, 5].map(id),
    };
    const href = enquireHref('rohit-bansal', look);
    expect(read(href)).toEqual(look);
    expect(safeReturnPath(href, 'lost')).toBe(href);
    expect(enquireHref('rohit-bansal')).toBe('/professionals/rohit-bansal/enquire');
  });

  it('AI-12 FR-9: carries the concept as an id only', () => {
    const href = enquireHref('rohit-bansal', null, id(4), id(5));
    expect(href).toBe(`/professionals/rohit-bansal/enquire?project=${id(4)}&concept=${id(5)}`);
    expect(safeReturnPath(href, 'lost')).toBe(href);
    expect(conceptFrom({ concept: id(5) })).toBe(id(5));
    expect(conceptFrom({ concept: 'my study' })).toBeNull();
  });

  it('carries the home project as an id only, alone or beside a look', () => {
    const alone = enquireHref('rohit-bansal', null, id(4));
    expect(alone).toBe(`/professionals/rohit-bansal/enquire?project=${id(4)}`);
    expect(safeReturnPath(alone, 'lost')).toBe(alone);
    const look = { source: 'idea' as const, portfolio_image_id: id(1) };
    expect(read(enquireHref('rohit-bansal', look, id(4)))).toEqual(look);
    expect(projectFrom({ project: id(4) })).toBe(id(4));
    expect(projectFrom({ project: 'my flat' })).toBeNull();
    expect(projectFrom({})).toBeNull();
  });

  it('carries the moodboard whose notes start the message as an id only', () => {
    const href = enquireHref('rohit-bansal', null, id(4), null, id(5));
    expect(href).toBe(`/professionals/rohit-bansal/enquire?project=${id(4)}&notes=${id(5)}`);
    expect(safeReturnPath(href, 'lost')).toBe(href);
    expect(notesFrom({ notes: id(5) })).toBe(id(5));
    expect(notesFrom({ notes: 'Sofa: darker' })).toBeNull();
  });

  it('takes ids only, and nothing when it names nothing', () => {
    expect(lookFrom({})).toBeNull();
    expect(lookFrom({ look: 'idea' })).toBeNull();
    expect(lookFrom({ look: 'idea', image: 'a kitchen' })).toBeNull();
    expect(lookFrom({ look: 'elsewhere', image: id(1) })).toBeNull();
    expect(lookFrom({ look: 'idea', styles: [id(1), id(2)] })).toBeNull();
  });

  it('sends the photo and styles in use, or no look at all', () => {
    const applied = { trade: { slug: 't', name: 'T' }, city: null, budget_band: null };
    expect(lookOf('concept', { look_image: null, applied: { ...applied, styles: [] } })).toBeNull();
    expect(
      lookOf('concept', {
        look_image: null,
        applied: { ...applied, styles: [{ id: id(2), name: 'Warm' }] },
      }),
    ).toEqual({ source: 'concept', style_ids: [id(2)] });
  });
});
