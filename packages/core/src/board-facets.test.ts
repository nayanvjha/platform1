import { describe, expect, it } from 'vitest';
import { deriveBoardFacets, type BoardFacetItem } from './board-facets';

const item = (item_id: string, o: Partial<BoardFacetItem> = {}): BoardFacetItem => ({
  item_id,
  styles: [],
  rooms: [],
  colour_families: [],
  materials: [],
  ...o,
});

describe('deriveBoardFacets (SMC-01)', () => {
  const board = [
    item('b', { styles: ['japandi', 'modern'], rooms: ['bedroom'] }),
    item('a', { styles: ['japandi'], rooms: ['living'], materials: ['teak', 'teak'] }),
    item('c', { colour_families: ['sage'] }),
    item('d'),
  ];

  it('counts each item once per value, most first, then by name', () => {
    expect(deriveBoardFacets(board)).toEqual({
      styles: [
        { slug: 'japandi', count: 2, item_ids: ['a', 'b'] },
        { slug: 'modern', count: 1, item_ids: ['b'] },
      ],
      rooms: [
        { slug: 'bedroom', count: 1, item_ids: ['b'] },
        { slug: 'living', count: 1, item_ids: ['a'] },
      ],
      colour_families: [{ slug: 'sage', count: 1, item_ids: ['c'] }],
      materials: [{ slug: 'teak', count: 1, item_ids: ['a'] }],
    });
  });

  it('gives the same answer whatever order the items come in', () => {
    expect(deriveBoardFacets([...board].reverse())).toEqual(deriveBoardFacets(board));
  });

  it('an empty board is about nothing', () => {
    expect(Object.values(deriveBoardFacets([])).flat()).toEqual([]);
  });
});
