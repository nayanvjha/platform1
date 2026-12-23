import { ROOM_LABEL } from '../rooms';
import {
  type Artboard,
  PAGE_SIZE_LABEL,
  PAGE_SIZES,
  pageSizeOf,
  pageName,
  type PageSize,
} from './artboard';
import { childrenOf, type Scene, type SceneElement, type SceneOp } from './index';
import { SLOT_HINTS, type SlotHint } from './templates';

/**
 * SMC-02 and SMC-06: the words and small rules behind the template gallery and "Fill from board", one
 * copy for the web and the phone. Framework-free; the shapes are structural so either side's parsed
 * answer fits.
 */
export const TEMPLATE_CATEGORY_LABEL = {
  living: 'Living room',
  bedroom: 'Bedroom',
  kitchen: 'Kitchen',
  bathroom: 'Bathroom',
  dining: 'Dining',
  home_office: 'Home office',
  commercial: 'Commercial',
  furniture: 'Furniture',
  lighting: 'Lighting',
  material_palette: 'Material palette',
  architecture: 'Architecture',
  client_presentation: 'Client presentation',
  full_home: 'Full home',
} as const;

export type TemplateCategory = keyof typeof TEMPLATE_CATEGORY_LABEL;
type Room = keyof typeof ROOM_LABEL;

export interface TemplateCard {
  title: string;
  category: TemplateCategory;
  styles: readonly { slug: string; name: string }[];
  room_types: readonly Room[];
  page: Artboard | null;
  matches?: { styles: readonly string[]; rooms: readonly Room[] };
}

/** What a frame waits for, or null when it is not a place to fill. */
function slotHint(e: Pick<SceneElement, 'type' | 'props'>): SlotHint | null {
  const hint = (e.props.slot as { kind_hint?: unknown } | null | undefined)?.kind_hint;
  return e.type === 'frame' ? (SLOT_HINTS.find((h) => h === hint) ?? null) : null;
}

export interface TemplateFilter {
  category: TemplateCategory | null;
  room: Room | null;
  style: string | null;
  /** MB-02: one of the three page shapes. */
  size?: PageSize | null;
  text: string;
}
export const NO_FILTER: TemplateFilter = { category: null, room: null, style: null, text: '' };

/** Only what the list can answer, so no choice leads to an empty page on its own. */
export function filterOptions<T extends TemplateCard>(list: readonly T[]) {
  const styles = new Map(list.flatMap((t) => t.styles.map((s) => [s.slug, s.name] as const)));
  const has = new Set<string>(list.map((t) => t.category));
  const rooms = new Set<string>(list.flatMap((t) => t.room_types));
  const sizes = new Set(list.map((t) => pageSizeOf(t.page)));
  return {
    sizes: PAGE_SIZES.filter((s) => sizes.has(s)).map((s) => [s, PAGE_SIZE_LABEL[s]] as const),
    categories: (Object.keys(TEMPLATE_CATEGORY_LABEL) as TemplateCategory[]).filter((c) =>
      has.has(c),
    ),
    rooms: (Object.keys(ROOM_LABEL) as Room[]).filter((r) => rooms.has(r)),
    styles: [...styles].sort((a, b) => a[1].localeCompare(b[1])),
  };
}

/** Keeps the order the server gave. */
export function filterTemplates<T extends TemplateCard>(
  list: readonly T[],
  f: TemplateFilter,
): T[] {
  const words = f.text.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return list.filter((t) => {
    if (f.category && t.category !== f.category) return false;
    if (f.room && !t.room_types.includes(f.room)) return false;
    if (f.style && !t.styles.some((s) => s.slug === f.style)) return false;
    if (f.size && pageSizeOf(t.page) !== f.size) return false;
    const hay = [
      t.title,
      TEMPLATE_CATEGORY_LABEL[t.category],
      ...t.styles.map((s) => s.name),
      ...t.room_types.map((r) => ROOM_LABEL[r]),
    ]
      .join(' ')
      .toLowerCase();
    return words.every((w) => hay.includes(w));
  });
}

export const roomWords = (t: Pick<TemplateCard, 'room_types' | 'category'>) =>
  t.room_types.length
    ? t.room_types.map((r) => ROOM_LABEL[r]).join(', ')
    : TEMPLATE_CATEGORY_LABEL[t.category];

/** "{name}, {room}, {page size}", the name a screen reader says for a card. */
export const cardName = (t: TemplateCard) =>
  [t.title, roomWords(t), t.page ? pageName(t.page) : null].filter(Boolean).join(', ');

/** What it shares with the chosen board, in words, or null. */
export function matchWords(t: TemplateCard): string | null {
  const names = [
    ...(t.matches?.styles ?? []).map((s) => t.styles.find((x) => x.slug === s)?.name ?? s),
    ...(t.matches?.rooms ?? []).map((r) => ROOM_LABEL[r]),
  ];
  return names.length ? `Like your board: ${names.join(', ')}` : null;
}

const SLOT_WORDS: Readonly<Record<SlotHint, [string, string]>> = {
  image: ['picture', 'pictures'],
  product: ['product', 'products'],
  colour_swatch: ['colour', 'colours'],
  material_swatch: ['material', 'materials'],
  text: ['text', 'texts'],
  plan_snapshot: ['plan', 'plans'],
};

/** "Places for 4 pictures, 2 colours and 1 text", or null when it has no places. */
export function placeWords(
  elements: readonly Pick<SceneElement, 'type' | 'props'>[],
): string | null {
  const counts = new Map<SlotHint, number>();
  for (const e of elements) {
    const hint = slotHint(e);
    if (hint) counts.set(hint, (counts.get(hint) ?? 0) + 1);
  }
  const parts = SLOT_HINTS.flatMap((h) => {
    const n = counts.get(h);
    return n ? [`${n} ${SLOT_WORDS[h][n === 1 ? 0 : 1]}`] : [];
  });
  if (!parts.length) return null;
  return `Places for ${parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}` : parts[0]}`;
}

/** What an empty place waits for: nothing in it, neither locked nor hidden. Text is written, not added. */
export function emptyPlace(sc: Scene, id: string | undefined): SlotHint | null {
  const e = id ? sc.get(id) : undefined;
  if (!e || e.locked || e.hidden || childrenOf(sc, e.id).length) return null;
  const hint = slotHint(e);
  return hint === 'text' ? null : hint;
}

export const hasPlaces = (sc: Scene) => [...sc.values()].some((e) => slotHint(e) !== null);

/**
 * The server filled some places and answered the rows it wrote: each place, and the one new piece in
 * it. What stood in those places goes. The steps that bring a local scene level, as one undo step.
 */
export function filledOps(
  scene: Scene,
  places: readonly string[],
  written: readonly SceneElement[],
): SceneOp[] {
  const ops: SceneOp[] = [];
  for (const id of places)
    if (scene.has(id)) for (const c of childrenOf(scene, id)) ops.push({ op: 'delete', id: c.id });
  for (const e of written) {
    const { version: _v, ...element } = e;
    if (scene.has(e.id)) ops.push({ op: 'update', id: e.id, fields: { props: e.props } });
    else ops.push({ op: 'create', element });
  }
  return ops;
}
