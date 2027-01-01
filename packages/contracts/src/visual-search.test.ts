import { describe, expect, it } from 'vitest';
import { narrowVisualHits, visualCountLine, type VisualSearchHit } from './visual-search';

const chip = (slug: string) => ({ slug, name: slug });
const hit = (rank: number, room: string, colours: string[], materials: string[]) =>
  ({
    rank,
    design: { id: `d${rank}`, room },
    colours: colours.map(chip),
    materials: materials.map(chip),
  }) as unknown as VisualSearchHit;

const HITS = [
  hit(1, 'living', ['beige'], ['teak']),
  hit(2, 'kitchen', ['beige'], ['marble']),
  hit(3, 'living', ['blue'], ['teak']),
];
const ranks = (hits: VisualSearchHit[]) => hits.map((h) => h.rank);

describe('narrowing visual results by chip (PT-07 FR-5)', () => {
  it('keeps the same candidates and order when nothing is picked', () => {
    expect(ranks(narrowVisualHits(HITS, {}))).toEqual([1, 2, 3]);
  });

  it('keeps only the results that carry every picked value, in the server order', () => {
    expect(ranks(narrowVisualHits(HITS, { room: 'living' }))).toEqual([1, 3]);
    expect(ranks(narrowVisualHits(HITS, { colour: 'beige' }))).toEqual([1, 2]);
    expect(ranks(narrowVisualHits(HITS, { material: 'teak', colour: 'blue' }))).toEqual([3]);
    expect(ranks(narrowVisualHits(HITS, { room: 'kitchen', material: 'teak' }))).toEqual([]);
  });

  it('says how many there are', () => {
    expect(visualCountLine(1)).toBe('1 idea that looks similar');
    expect(visualCountLine(24)).toBe('24 ideas that look similar');
  });
});
