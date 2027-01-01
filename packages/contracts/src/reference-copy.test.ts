import { describe, expect, it } from 'vitest';
import { DESIGNER_SENTENCE_MAX, moodboardPieces, piecesIn, withPieces } from './index';

const piece = (name: string, status: 'active' | 'retired' | 'removed' = 'active') => ({
  name,
  status,
});

describe('"Use these furniture pieces" (AI-07 FR-3)', () => {
  it('names only the products still listed, each once, in the order of the moodboard', () => {
    expect(
      moodboardPieces([
        piece('Cane sofa'),
        piece('Old lamp', 'retired'),
        piece('Gone chair', 'removed'),
        piece('Oak table'),
        piece('Cane sofa'),
      ]),
    ).toEqual(['Cane sofa', 'Oak table']);
  });

  it("adds them after the member's own words, and adds nothing twice", () => {
    const names = ['Cane sofa', 'Oak table'];
    expect(withPieces('', names)).toBe('With Cane sofa, Oak table');
    const said = withPieces('Warm and calm', names);
    expect(said).toBe('Warm and calm. With Cane sofa, Oak table');
    expect(withPieces(said, names)).toBe(said);
    expect(withPieces('A cane sofa by the window.', names)).toBe(
      'A cane sofa by the window. With Oak table',
    );
    expect(piecesIn(said, names)).toBe(2);
  });

  it('keeps every name whole and the sentence within its limit', () => {
    const long = 'L'.repeat(150);
    const said = withPieces('Calm', [long, 'M'.repeat(60), 'Oak table']);
    expect(said).toBe(`Calm. With ${long}, Oak table`);
    expect(said.length).toBeLessThanOrEqual(DESIGNER_SENTENCE_MAX);
    const full = 'x'.repeat(DESIGNER_SENTENCE_MAX);
    expect(withPieces(full, ['Oak table'])).toBe(full);
  });
});
