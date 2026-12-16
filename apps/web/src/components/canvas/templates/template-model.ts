import type {
  CanvasElement,
  CanvasOpResult,
  CanvasTemplate,
  CanvasTemplateCategory,
  RoomType,
} from '@tatva/contracts';
import { CanvasSlot } from '@tatva/contracts';
import { ROOM_LABEL, scene } from '@tatva/core';
import { toScene, type DocState } from '../doc-state';

/** SMC-02: the words and small rules behind the template gallery, kept apart from React to be tested. */
export const CATEGORY_LABEL: Readonly<Record<CanvasTemplateCategory, string>> = {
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
};

export interface TemplateFilter {
  category: CanvasTemplateCategory | null;
  room: RoomType | null;
  style: string | null;
  text: string;
}
export const NO_FILTER: TemplateFilter = { category: null, room: null, style: null, text: '' };

/** Only what the list can answer, so no choice leads to an empty page on its own. */
export function filterOptions(list: readonly CanvasTemplate[]) {
  const styles = new Map(list.flatMap((t) => t.styles.map((s) => [s.slug, s.name] as const)));
  const has = new Set<string>(list.map((t) => t.category));
  const rooms = new Set<string>(list.flatMap((t) => t.room_types));
  return {
    categories: (Object.keys(CATEGORY_LABEL) as CanvasTemplateCategory[]).filter((c) => has.has(c)),
    rooms: (Object.keys(ROOM_LABEL) as RoomType[]).filter((r) => rooms.has(r)),
    styles: [...styles].sort((a, b) => a[1].localeCompare(b[1])),
  };
}

/** Keeps the order the server gave. */
export function filterTemplates(
  list: readonly CanvasTemplate[],
  f: TemplateFilter,
): CanvasTemplate[] {
  const words = f.text.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return list.filter((t) => {
    if (f.category && t.category !== f.category) return false;
    if (f.room && !t.room_types.includes(f.room)) return false;
    if (f.style && !t.styles.some((s) => s.slug === f.style)) return false;
    const hay = [
      t.title,
      CATEGORY_LABEL[t.category],
      ...t.styles.map((s) => s.name),
      ...t.room_types.map((r) => ROOM_LABEL[r]),
    ]
      .join(' ')
      .toLowerCase();
    return words.every((w) => hay.includes(w));
  });
}

export const roomWords = (t: Pick<CanvasTemplate, 'room_types' | 'category'>) =>
  t.room_types.length
    ? t.room_types.map((r) => ROOM_LABEL[r]).join(', ')
    : CATEGORY_LABEL[t.category];

/** "{name}, {room}, {page size}", the name a screen reader says for a card. */
export const cardName = (t: CanvasTemplate) =>
  [t.title, roomWords(t), t.page ? scene.pageWords(t.page) : null].filter(Boolean).join(', ');

/** What it shares with the chosen board, in words, or null. */
export function matchWords(t: CanvasTemplate): string | null {
  const names = [
    ...(t.matches?.styles ?? []).map((s) => t.styles.find((x) => x.slug === s)?.name ?? s),
    ...(t.matches?.rooms ?? []).map((r) => ROOM_LABEL[r]),
  ];
  return names.length ? `Like your board: ${names.join(', ')}` : null;
}

const SLOT_WORDS: Readonly<Record<scene.SlotHint, [string, string]>> = {
  image: ['picture', 'pictures'],
  product: ['product', 'products'],
  colour_swatch: ['colour', 'colours'],
  material_swatch: ['material', 'materials'],
  text: ['text', 'texts'],
  plan_snapshot: ['plan', 'plans'],
};

/** "Places for 4 pictures, 2 colours and 1 text", or null when it has no places. */
export function placeWords(elements: readonly CanvasElement[]): string | null {
  const counts = new Map<scene.SlotHint, number>();
  for (const e of elements) {
    const slot = CanvasSlot.safeParse(e.props.slot);
    if (e.type === 'frame' && slot.success)
      counts.set(slot.data.kind_hint, (counts.get(slot.data.kind_hint) ?? 0) + 1);
  }
  const parts = scene.SLOT_HINTS.flatMap((h) => {
    const n = counts.get(h);
    return n ? [`${n} ${SLOT_WORDS[h][n === 1 ? 0 : 1]}`] : [];
  });
  if (!parts.length) return null;
  return `Places for ${parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}` : parts[0]}`;
}

export const hasPlaces = (sc: scene.Scene) =>
  [...sc.values()].some((e) => e.type === 'frame' && CanvasSlot.safeParse(e.props.slot).success);

/**
 * The server filled some places and answered the rows it wrote: each place, and the one new piece in
 * it. What stood in those places goes. It is one undo step, so one undo brings the template back.
 */
export function filled(s: DocState, places: readonly string[], result: CanvasOpResult): DocState {
  const redo: scene.SceneOp[] = [];
  for (const id of places)
    if (s.scene.has(id))
      for (const c of scene.childrenOf(s.scene, id)) redo.push({ op: 'delete', id: c.id });
  for (const e of result.elements) {
    const { version: _v, ...element } = toScene(e);
    if (s.scene.has(e.id)) redo.push({ op: 'update', id: e.id, fields: { props: e.props } });
    else redo.push({ op: 'create', element });
  }
  if (!redo.length) return s;
  return {
    ...s,
    scene: scene.applyOps(s.scene, redo),
    version: Math.max(s.version, result.version),
    history: scene.record(s.history, { undo: scene.inverseOps(s.scene, redo), redo }),
  };
}

/** Cuts a frame to a page size. Only the frame changes; what is inside it keeps its place. */
export function pageOps(frame: scene.SceneElement, page: scene.Artboard): scene.SceneOp[] {
  return [
    {
      op: 'update',
      id: frame.id,
      fields: { ...scene.artboardBox(page), props: { ...frame.props, artboard: page } },
    },
  ];
}

/** An empty page, for "Start blank". */
export const blankPage = (id: string, page: scene.Artboard): scene.SceneOp => ({
  op: 'create',
  element: {
    id,
    type: 'frame',
    parent_id: null,
    z: 1,
    x: 0,
    y: 0,
    ...scene.artboardBox(page),
    rotation: 0,
    props: { name: 'Page 1', clip: true, fill: 'white', artboard: page },
    locked: false,
  },
});

/** A typed custom size, or what is wrong with it. */
export function customPage(
  width: string,
  height: string,
): { page: scene.Artboard } | { error: string; field: 'width' | 'height' } {
  const range = `between ${scene.ARTBOARD_MIN_MM} and ${scene.ARTBOARD_MAX_MM} mm`;
  const read = (v: string) => {
    const n = Number(v.trim());
    return v.trim() && n >= scene.ARTBOARD_MIN_MM && n <= scene.ARTBOARD_MAX_MM ? n : null;
  };
  const w = read(width);
  const h = read(height);
  if (w === null) return { error: `Width must be ${range}`, field: 'width' };
  if (h === null) return { error: `Height must be ${range}`, field: 'height' };
  return { page: { preset: 'custom', width_mm: w, height_mm: h } };
}
