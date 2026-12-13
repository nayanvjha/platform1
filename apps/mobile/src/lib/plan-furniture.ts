import {
  CatalogueCategory,
  CatalogueProductList,
  type PlanFurniture,
  type PlanScene,
} from '@tatva/contracts';
import {
  catalogueEntries,
  catalogueItem,
  catalogueLabel,
  furnitureBadge,
  GENERIC_FURNITURE,
  isLayerLocked,
  pieceRoom,
  pieceSide,
  placeFurniture,
  sideVector,
  type CatalogueFurnitureEntry,
  type FurniturePlacement,
  type GenericFurnitureItem,
  type PlanCommand,
} from '@tatva/design';
import { api } from './api';

/**
 * Design parity P2.13 (066): replace a piece of furniture on the phone, as pure helpers.
 *
 * There is no `replace_furniture` plan command; the engine's own replace (the Tatva AI tool
 * `replace_furniture` in `@tatva/design` `tool-ops.ts`, BF-091) is a batch of two commands,
 * `remove_furniture` then `add_furniture` with the same id, at a spot `placeFurniture` found near
 * the old piece and against the same wall. This file builds exactly that batch, so a replace on
 * the phone is one undo step through `applyPlanCommand` (the furniture lock and the layer lock
 * still refuse) and is saved with the one `PUT /plans/:id`. Its only request is the catalogue
 * read, `GET /catalogue/products` (verified products of one category, no price, D-BF-0920).
 */

const enc = encodeURIComponent;

/** One choice in the Replace list: a generic piece, or a verified catalogue product. */
export type ReplaceOption =
  | { kind: 'generic'; key: string; label: string; item: GenericFurnitureItem }
  | { kind: 'catalogue'; key: string; label: string; entry: CatalogueFurnitureEntry };

export const optionSize = (o: ReplaceOption) =>
  o.kind === 'generic'
    ? { width_mm: o.item.width_mm, depth_mm: o.item.depth_mm }
    : { width_mm: o.entry.width_mm, depth_mm: o.entry.depth_mm };

/** The pieces on one floor, in plan order. */
export const piecesOnLevel = (plan: PlanScene, levelId: string): PlanFurniture[] =>
  plan.furniture.filter((f) => f.level_id === levelId);

/** The pieces standing in one room (the engine's own room-of-a-piece test). */
export const piecesInRoom = (plan: PlanScene, roomId: string): PlanFurniture[] =>
  plan.furniture.filter((f) => pieceRoom(plan, f) === roomId);

/** A piece may be replaced: neither its own lock nor the furniture layer's lock is set. */
export const canReplace = (plan: PlanScene, f: PlanFurniture): boolean =>
  !f.locked && !isLayerLocked(plan, 'furniture');

/** The badge every piece shows (BF-092: generic, verified product or own item). */
export const pieceBadge = (f: PlanFurniture): string => furnitureBadge(f);

/**
 * What a piece may become: the generic pieces of the same kind, then the verified catalogue
 * products of the same kind, each without the piece it already is. `query` narrows by name or
 * maker (no request per keystroke).
 */
export function replaceOptions(
  f: PlanFurniture,
  catalogue: readonly CatalogueFurnitureEntry[],
  query = '',
): ReplaceOption[] {
  const q = query.trim().toLowerCase();
  const generic: ReplaceOption[] = GENERIC_FURNITURE.filter(
    (g) => g.category === f.category && !(f.item.kind === 'generic' && f.item.ref === g.key),
  ).map((item) => ({ kind: 'generic', key: `generic:${item.key}`, label: item.label, item }));
  const products: ReplaceOption[] = catalogue
    .filter(
      (e) =>
        e.verified &&
        e.category === f.category &&
        !(f.item.kind === 'catalogue' && f.item.variant_ref === e.catalogue_id),
    )
    .map((entry) => ({
      kind: 'catalogue',
      key: `catalogue:${entry.catalogue_id}`,
      label: catalogueLabel(entry),
      entry,
    }));
  const all = [...generic, ...products];
  if (!q) return all;
  return all.filter((o) =>
    `${o.label} ${o.kind === 'catalogue' ? `${o.entry.brand} ${o.entry.variant_label}` : ''}`
      .toLowerCase()
      .includes(q),
  );
}

/**
 * Where the new piece would stand: near the old one and against the same wall, else anywhere
 * near it in the room (the engine's replace, `tool-ops.ts`). The old piece is left out of the
 * obstacles. `ok: false` carries the engine's plain message ("There is not enough free floor ...").
 */
export function replaceFit(
  plan: PlanScene,
  f: PlanFurniture,
  roomId: string,
  o: ReplaceOption,
): FurniturePlacement {
  const item = o.kind === 'generic' ? o.item : catalogueItem(o.entry);
  const back = sideVector(plan, pieceSide(plan, f.rotation_deg)) ?? undefined;
  const near = { x: f.x_mm, y: f.y_mm };
  const first = placeFurniture(plan, item, roomId, undefined, {
    ignore: f.id,
    near,
    ...(back ? { against: back } : {}),
  });
  return first.ok ? first : placeFurniture(plan, item, roomId, undefined, { ignore: f.id, near });
}

/** The replace batch: one undo step, the same id, at the spot `replaceFit` found. */
export function replaceCommands(
  f: PlanFurniture,
  roomId: string,
  o: ReplaceOption,
  at: { x_mm: number; y_mm: number; rotation_deg: number },
): PlanCommand[] {
  const spot = { x_mm: at.x_mm, y_mm: at.y_mm, rotation_deg: at.rotation_deg };
  return [
    { type: 'remove_furniture', id: f.id },
    o.kind === 'generic'
      ? { type: 'add_furniture', key: o.item.key, room_id: roomId, id: f.id, at: spot }
      : { type: 'add_furniture', catalogue: o.entry, room_id: roomId, id: f.id, at: spot },
  ];
}

/**
 * `GET /catalogue/products` for one category, verified sizes only (the web picker's "Real
 * products"), as the engine reads them. 404 while the catalogue is off; the caller only asks while
 * the `catalogue` feature is on. A kind the catalogue does not list asks nothing.
 */
export async function readCatalogueFurniture(
  category: PlanFurniture['category'],
): Promise<CatalogueFurnitureEntry[]> {
  if (!CatalogueCategory.safeParse(category).success) return [];
  const res = await api.request(`/catalogue/products?category=${enc(category)}&verified=true`, {
    schema: CatalogueProductList,
  });
  return catalogueEntries(res.data);
}
