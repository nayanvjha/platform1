import {
  CatalogueCategory,
  CatalogueProductList,
  type PlanFurniture,
  type PlanScene,
  type RoomType,
} from '@tatva/contracts';
import {
  catalogueEntries,
  catalogueItem,
  catalogueLabel,
  furnishRoom,
  furnitureBadge,
  genericFurnitureFor,
  GENERIC_FURNITURE,
  FURNITURE_RESIZE_MAX_MM,
  FURNITURE_RESIZE_MIN_MM,
  FURNITURE_SNAP_MM,
  isFixedSize,
  isLayerLocked,
  nextQuarterTurn,
  pieceRoom,
  pieceSide,
  placeFurniture,
  sideVector,
  type CatalogueFurnitureEntry,
  type FurniturePlacement,
  type GenericFurnitureItem,
  type PlanCommand,
  type SimpleUnits,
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

// ---------------------------------------------------------------------------------------------
// AHS-P08.3: what a person does to one selected piece, in the engine's own furniture commands.

/** The nudge a piece takes: 50 mm, the plan's own snap step (`FURNITURE_SNAP_MM`, in millimetres). */
export const PIECE_NUDGE_MM = FURNITURE_SNAP_MM;
export const PIECE_SIZE_RANGE_MM = { min: FURNITURE_RESIZE_MIN_MM, max: FURNITURE_RESIZE_MAX_MM };

/** The piece, by id, on this plan. */
export const pieceById = (plan: PlanScene, id: string): PlanFurniture | undefined =>
  plan.furniture.find((f) => f.id === id);

/** `move_furniture` by a relative step: the engine keeps it inside its room and off other pieces. */
export function pieceNudgeCommand(id: string, dx_mm: number, dy_mm: number): PlanCommand {
  return { type: 'move_furniture', id, by: { dx_mm, dy_mm } };
}

/** `rotate_furniture` to the next quarter turn clockwise. */
export function pieceTurnCommand(f: PlanFurniture): PlanCommand {
  return { type: 'rotate_furniture', id: f.id, rotation_deg: nextQuarterTurn(f.rotation_deg) };
}

export const pieceSizeCommand = (
  f: PlanFurniture,
  width_mm: number,
  depth_mm: number,
): PlanCommand => ({
  type: 'resize_furniture',
  id: f.id,
  width_mm,
  depth_mm,
});

export const pieceRemoveCommand = (id: string): PlanCommand => ({ type: 'remove_furniture', id });

/**
 * Why the size cannot be typed: a maker's size or a measurement is a fact the plan keeps, and a
 * piece made of parts changes its size through its parts (web). Null when width and depth can be
 * typed. The engine refuses the same cases with its own words; this says so before the attempt.
 */
export function sizeLock(f: PlanFurniture): 'catalogue' | 'measured' | 'parts' | null {
  if (f.part_spec) return 'parts';
  if (!isFixedSize(f)) return null;
  return f.size.source === 'site_verified' ? 'measured' : 'catalogue';
}

/** A piece that can be copied from what the plan holds: a generic piece or the person's own item. */
export const canDuplicate = (f: PlanFurniture): boolean =>
  !f.part_spec && (f.item.kind === 'generic' || f.item.kind === 'own');

/** A new piece id that is not on the plan. Chosen once and kept in the log, so a redo repeats it. */
export function newPieceId(plan: PlanScene, random: () => number = Math.random): string {
  for (;;) {
    const id = `cp-${Math.floor(random() * 36 ** 6)
      .toString(36)
      .padStart(6, '0')}`;
    if (!plan.furniture.some((f) => f.id === id)) return id;
  }
}

/**
 * The copy of a piece: `add_furniture` in the same room with a fresh id; the engine finds free
 * floor near it (`no_space` and `no_room` come back as words). Null for a piece that cannot be
 * copied from what the plan holds (a catalogue product, a template, a piece made of parts).
 */
export function pieceDuplicateCommand(
  plan: PlanScene,
  f: PlanFurniture,
  id: string,
): PlanCommand | null {
  const room = pieceRoom(plan, f);
  if (!room || !canDuplicate(f)) return null;
  if (f.item.kind === 'generic')
    return { type: 'add_furniture', key: f.item.ref, room_id: room, id };
  return {
    type: 'add_furniture',
    own: {
      label: f.item.label,
      category: f.category,
      width_mm: f.size.width_mm,
      depth_mm: f.size.depth_mm,
      height_mm: f.size.height_mm,
    },
    room_id: room,
    id,
  };
}

/** What can be added to a room: the pieces for its kind first, then every other; `query` narrows. */
export function addablePieces(roomType: RoomType, query = ''): GenericFurnitureItem[] {
  const { first, other } = genericFurnitureFor(roomType);
  const q = query.trim().toLowerCase();
  return [...first, ...other].filter((i) => !q || i.label.toLowerCase().includes(q));
}

/** A new piece at the first free spot the engine finds in the room, or its own words for why not. */
export function addPieceCommand(
  plan: PlanScene,
  roomId: string,
  item: GenericFurnitureItem,
  id: string,
): { ok: true; command: PlanCommand } | { ok: false; message: string } {
  const at = placeFurniture(plan, item, roomId);
  if (!at.ok) return { ok: false, message: at.message };
  return {
    ok: true,
    command: {
      type: 'add_furniture',
      key: item.key,
      room_id: roomId,
      id,
      at: { x_mm: at.x_mm, y_mm: at.y_mm, rotation_deg: at.rotation_deg },
    },
  };
}

/**
 * "Furnish this room": the engine's basic set for the kind of room, each piece where it fits
 * (`furnishRoom`, as on the web). `note` says in words what could not stand there, or why nothing
 * was added.
 */
export function furnishCommands(
  plan: PlanScene,
  roomId: string,
  units: SimpleUnits,
): { commands: PlanCommand[]; placed: string[]; note: string | null } {
  const res = furnishRoom(plan, roomId, 'standard', units);
  return {
    commands: res.commands,
    placed: res.placed.map((p) => p.item.label),
    note:
      res.no_set ??
      (res.unplaced.length
        ? res.unplaced.map((u) => `${u.item.label}: ${u.reason}`).join(' ')
        : null),
  };
}
