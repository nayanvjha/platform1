import { screenPublic } from '@tatva/core';
import type { IneligibleReason, PublicItem } from '@tatva/contracts';

/** What a board's page may hold: words and colours. A concept's picture is never a board item. */
export type BoardPublicItem = Exclude<PublicItem, { kind: 'picture' }>;

/** A board item as the publish check reads it. */
export interface BoardItemRow {
  id: string;
  kind: string;
  state_ok: boolean;
  note_text: string | null;
  swatch: { hex?: string; name?: string } | null;
  label_text: string | null;
  added_by_user_id: string;
}

export interface Refusal {
  item_id: string;
  reason: IneligibleReason;
}

export interface Checked {
  eligible: { id: string; content: BoardPublicItem }[];
  refused: Refusal[];
}

/**
 * PT-08 FR-3 (pure): which ticked items may be published. Version 1 republishes only what the
 * owner wrote or chose herself on her own board: notes, colour swatches (and material swatches
 * as colours) and labels. Everything else is refused item by item with the reason. A ticked id
 * that is not on the board is refused too, so a forged id never reads another member's item.
 */
export function checkTicked(
  ticked: readonly string[],
  rows: readonly BoardItemRow[],
  ownerId: string,
): Checked {
  const byId = new Map(rows.map((r) => [r.id, r]));
  const eligible: Checked['eligible'] = [];
  const refused: Refusal[] = [];
  const seen = new Set<string>();
  for (const id of ticked) {
    if (seen.has(id)) continue;
    seen.add(id);
    const row = byId.get(id);
    if (!row) {
      refused.push({ item_id: id, reason: 'not_on_board' });
      continue;
    }
    if (!row.state_ok) {
      refused.push({ item_id: id, reason: 'gone' });
      continue;
    }
    if (row.added_by_user_id !== ownerId) {
      refused.push({ item_id: id, reason: 'not_yours' });
      continue;
    }
    const content = contentOf(row);
    if (!content) refused.push({ item_id: id, reason: 'kind_not_supported' });
    else if (screenPublic(content.kind === 'swatch' ? content.name : content.text) !== null)
      refused.push({ item_id: id, reason: 'contact_detail' });
    else eligible.push({ id, content });
  }
  return { eligible, refused };
}

function contentOf(row: BoardItemRow): BoardPublicItem | null {
  if (row.kind === 'note' && row.note_text) return { kind: 'note', text: row.note_text };
  if (row.kind === 'label' && row.label_text) return { kind: 'label', text: row.label_text };
  if (
    (row.kind === 'colour_swatch' || row.kind === 'material_swatch') &&
    row.swatch?.hex &&
    typeof row.swatch.name === 'string'
  ) {
    return { kind: 'swatch', hex: row.swatch.hex, name: row.swatch.name };
  }
  return null;
}

/** Stable text for hashing: keys in a fixed order, so the same content always hashes the same. */
export function canonicalContent(items: readonly BoardPublicItem[]): string {
  return JSON.stringify(
    items.map((i) =>
      i.kind === 'swatch'
        ? { kind: i.kind, hex: i.hex, name: i.name }
        : { kind: i.kind, text: i.text },
    ),
  );
}
