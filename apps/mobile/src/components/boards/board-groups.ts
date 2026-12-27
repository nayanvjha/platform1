import type { BoardItem, BoardSections } from '@tatva/contracts';
import { BOARDS } from './copy';

/**
 * PT-04 (SCR-15): the shown items under their room sections in board order, "Unsorted" last; empty
 * sections are left out. Null (one plain grid) when sections are off, unread, or the board has none.
 */
export function groupBySection(
  items: readonly BoardItem[],
  sections: BoardSections | null,
): { key: string; name: string; items: BoardItem[] }[] | null {
  if (!sections || sections.sections.length === 0) return null;
  const byId = new Map(items.map((i) => [i.id, i]));
  const placed = new Set<string>();
  const groups = sections.sections.map((s) => {
    const list = s.item_ids.flatMap((itemId) => {
      const item = byId.get(itemId);
      if (!item || placed.has(itemId)) return [];
      placed.add(itemId);
      return [item];
    });
    return { key: s.id, name: s.name, items: list };
  });
  const rest = items.filter((i) => !placed.has(i.id));
  return [...groups, { key: 'unsorted', name: BOARDS.unsorted, items: rest }].filter(
    (g) => g.items.length > 0,
  );
}
