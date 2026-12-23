import { scene } from '@tatva/core';
import { itemName, kindOf } from './arrange';

/**
 * MB-04 FR-4: the layers list of the phone editor, top of the pile first, each page or group followed
 * by what is on it. Pure, so the order and the drag are proven without a screen.
 */
export interface LayerRow {
  id: string;
  parent: string | null;
  depth: number;
  name: string;
  kind: string;
  type: scene.ElementType;
  /** Who or what it came from ("Studio Meera"); null when it is the member's own. */
  from: string | null;
  locked: boolean;
  /** Hidden itself, or on a hidden page. */
  hidden: boolean;
  ownHidden: boolean;
  ai: boolean;
  canUp: boolean;
  canDown: boolean;
}

export function layerRows(sc: scene.Scene): LayerRow[] {
  const out: LayerRow[] = [];
  const walk = (parent: string | null, depth: number, above: boolean) => {
    const pile = scene.childrenOf(sc, parent).reverse();
    pile.forEach((e, i) => {
      const own = e.hidden === true;
      const source = e.props.source as { by?: unknown } | undefined;
      const by = source?.by ?? e.props.credit;
      out.push({
        id: e.id,
        parent,
        depth,
        name: itemName(e),
        kind: kindOf(e),
        type: e.type,
        from: typeof by === 'string' && by.trim() ? by.trim() : null,
        locked: e.locked,
        hidden: above || own,
        ownHidden: own,
        ai: e.props.made_with_ai === true,
        canUp: i > 0,
        canDown: i < pile.length - 1,
      });
      walk(e.id, depth + 1, above || own);
    });
  };
  walk(null, 0, false);
  return out;
}

/**
 * A row dragged `by` rows down the list (negative: up), as places in its own pile: rows that belong to
 * another page, or to what lies on a neighbour, are passed over.
 */
export function placesMoved(rows: readonly LayerRow[], id: string, by: number): number {
  const at = rows.findIndex((r) => r.id === id);
  if (at < 0 || !by) return 0;
  const to = Math.max(0, Math.min(rows.length - 1, at + by));
  const passed = rows
    .slice(Math.min(at, to), Math.max(at, to) + 1)
    .filter((r) => r.id !== id && r.parent === rows[at]!.parent).length;
  return by < 0 ? -passed : passed;
}
