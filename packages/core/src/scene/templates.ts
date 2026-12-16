/**
 * SMC-02: the two decisions a template needs, made by code and never by a model. The same board and
 * the same templates always give the same order and the same fill.
 */
export const SLOT_HINTS = [
  'image',
  'product',
  'colour_swatch',
  'material_swatch',
  'text',
  'plan_snapshot',
] as const;
export type SlotHint = (typeof SLOT_HINTS)[number];

export interface RankableTemplate {
  id: string;
  styles: readonly string[];
  rooms: readonly string[];
}
export interface RankedTemplate {
  id: string;
  matched_styles: string[];
  matched_rooms: string[];
}

/** Most shared styles first, then most shared rooms, then by id. */
export function rankTemplates(
  board: { styles: readonly string[]; rooms: readonly string[] },
  templates: readonly RankableTemplate[],
): RankedTemplate[] {
  const styles = new Set(board.styles);
  const rooms = new Set(board.rooms);
  return templates
    .map((t) => ({
      id: t.id,
      matched_styles: t.styles.filter((s) => styles.has(s)),
      matched_rooms: t.rooms.filter((r) => rooms.has(r)),
    }))
    .sort(
      (a, b) =>
        b.matched_styles.length - a.matched_styles.length ||
        b.matched_rooms.length - a.matched_rooms.length ||
        (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
    );
}

export interface FillSlot {
  id: string;
  hint: SlotHint;
  order: number;
  /** True when nothing but a placeholder is in it. */
  empty: boolean;
}
export interface FillItem {
  id: string;
  hint: SlotHint;
}
export interface SlotAssignment {
  slot_id: string;
  item_id: string;
}

/**
 * Empty slots in their order, each given the next board item of its own kind. A slot with no item
 * of its kind stays empty; an item is used once; text slots are the member's to write.
 */
export function fillSlots(
  slots: readonly FillSlot[],
  items: readonly FillItem[],
): SlotAssignment[] {
  const left = [...items];
  const out: SlotAssignment[] = [];
  const open = slots
    .filter((s) => s.empty && s.hint !== 'text')
    .sort((a, b) => a.order - b.order || (a.id < b.id ? -1 : 1));
  for (const slot of open) {
    const i = left.findIndex((x) => x.hint === slot.hint);
    if (i < 0) continue;
    out.push({ slot_id: slot.id, item_id: left[i]!.id });
    left.splice(i, 1);
  }
  return out;
}

/** A piece shrunk or grown to sit whole and centred inside a slot. */
export function fitInside(
  slot: { w: number; h: number },
  piece: { w: number; h: number },
): { x: number; y: number; w: number; h: number } {
  const k = Math.min(slot.w / Math.max(piece.w, 1), slot.h / Math.max(piece.h, 1));
  const w = piece.w * k;
  const h = piece.h * k;
  return { x: (slot.w - w) / 2, y: (slot.h - h) / 2, w, h };
}
