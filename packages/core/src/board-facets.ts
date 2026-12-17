/**
 * SMC-01: what one board is about, counted by code from its own items. Never from saves, views or
 * anything else a person did (OD-07), and never by a model. The same board always gives the same
 * answer in the same order: most items first, then by name.
 */
export const BOARD_FACET_KINDS = ['styles', 'rooms', 'colour_families', 'materials'] as const;
export type BoardFacetKind = (typeof BOARD_FACET_KINDS)[number];

/** What one item says about itself; an item that says nothing has four empty lists. */
export type BoardFacetItem = { item_id: string } & Record<BoardFacetKind, readonly string[]>;

export interface BoardFacet {
  slug: string;
  count: number;
  item_ids: string[];
}
export type BoardFacetCounts = Record<BoardFacetKind, BoardFacet[]>;

export function deriveBoardFacets(items: readonly BoardFacetItem[]): BoardFacetCounts {
  const of = (kind: BoardFacetKind): BoardFacet[] => {
    const found = new Map<string, Set<string>>();
    for (const item of items)
      for (const slug of item[kind])
        found.set(slug, (found.get(slug) ?? new Set()).add(item.item_id));
    return [...found]
      .map(([slug, ids]) => ({ slug, count: ids.size, item_ids: [...ids].sort() }))
      .sort((a, b) => b.count - a.count || (a.slug < b.slug ? -1 : 1));
  };
  return {
    styles: of('styles'),
    rooms: of('rooms'),
    colour_families: of('colour_families'),
    materials: of('materials'),
  };
}
