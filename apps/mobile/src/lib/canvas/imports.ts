import {
  CanvasImportList,
  CanvasOpResult,
  type CanvasImport,
  type CanvasImportCandidate,
  type CanvasImportTab,
  type RoomType,
} from '@tatva/contracts';
import { cropToAspect, scene } from '@tatva/core';
import { api } from '../api';
import { canvasDocsApi } from './api';

/**
 * MB-03 (`mvx_moodboard_imports`): the phone's Add sheet over the canvas import routes the web panel
 * already uses (`GET /canvas/documents/{id}/import-candidates`, `POST /canvas/documents/{id}/import`).
 * The server checks every right again on import; the phone only says where to put it.
 */
const enc = encodeURIComponent;
const S = 'B-04' as const;

/** At most this many picked at once (MB-03 FR-3). */
export const MULTI_MAX = 12;
/** One picked item's box in the cluster, in canvas units, and the gap between boxes. */
const CELL = 220;
const GAP = 16;
const COLUMNS = 3;

export const importsApi = {
  /** `room` (MB-08): on the saved tab, that room's saves in this project first, newest first. */
  candidates: (docId: string, tab: CanvasImportTab, words = '', room?: RoomType) =>
    api.request(
      `/canvas/documents/${enc(docId)}/import-candidates?tab=${enc(tab)}${words ? `&q=${enc(words)}` : ''}${room ? `&room=${enc(room)}` : ''}`,
      {
        schema: CanvasImportList,
        screenId: S,
      },
    ),
  add: (docId: string, body: CanvasImport, key: string) =>
    api.request(`/canvas/documents/${enc(docId)}/import`, {
      method: 'POST',
      idempotencyKey: key,
      body,
      schema: CanvasOpResult,
      screenId: S,
    }),
};

export interface AddTab {
  id: CanvasImportTab;
  label: string;
}

/**
 * The phone tabs, in order: Saved (board items), Products, My photos, Project. Saved and Products
 * need the interior tools switch on the server; Project needs the moodboard to be in a project.
 */
export function addTabs(interior: boolean, inProject: boolean): AddTab[] {
  return [
    ...(interior ? [{ id: 'boards' as const, label: 'Saved' }] : []),
    ...(interior ? [{ id: 'catalogue' as const, label: 'Products' }] : []),
    { id: 'uploads', label: 'My photos' },
    ...(inProject ? [{ id: 'project_assets' as const, label: 'Project' }] : []),
  ];
}

/** The import body for a candidate; a plan needs a drawn file first, so it is not offered here. */
export function importBody(
  c: CanvasImportCandidate,
  at: { x: number; y: number },
): CanvasImport | null {
  switch (c.source) {
    case 'upload':
      return { source: 'file', file_id: c.id, ...at };
    case 'project_asset':
      return { source: 'project_asset', asset_id: c.id, ...at };
    case 'collection_item':
      return { source: 'collection_item', item_id: c.id, ...at };
    case 'redesign_version':
      return { source: 'redesign_version', version_id: c.id, ...at };
    case 'board_item':
      return { source: 'board_item', item_id: c.id, ...at };
    case 'catalogue_product':
      return { source: 'catalogue_product', product_id: c.id, ...at };
    case 'catalogue_finish':
      return { source: 'catalogue_finish', finish_id: c.id, ...at };
    case 'plan':
      return null;
  }
}

/**
 * Where each of `n` picked items lands: a tidy cluster of three columns centred on `centre` (the
 * middle of what the member sees), top-left corners in canvas units.
 */
export function clusterPositions(n: number, centre: { x: number; y: number }) {
  const count = Math.min(n, MULTI_MAX);
  const cols = Math.min(COLUMNS, count);
  const rows = Math.ceil(count / COLUMNS);
  const width = cols * CELL + (cols - 1) * GAP;
  const height = rows * CELL + (rows - 1) * GAP;
  return Array.from({ length: count }, (_, i) => ({
    x: Math.round(centre.x - width / 2 + (i % COLUMNS) * (CELL + GAP)),
    y: Math.round(centre.y - height / 2 + Math.floor(i / COLUMNS) * (CELL + GAP)),
  }));
}

/** A box, in canvas units. */
export type Area = scene.Rect;
const EDGE = 24;
const MAX_COL = 320;
/** How finely, and on an open moodboard how far, a free place is looked for. */
const STEP = 40;
const REACH = 1600;

/** Where new things go: into the page the view is over, or onto the open moodboard. */
export interface Space {
  /** The page new things belong to; null on an open moodboard. */
  parent_id: string | null;
  page: Area | null;
  centre: { x: number; y: number };
  /** What is there already, in the same units. */
  taken: Area[];
  /** The highest layer there. */
  z: number;
}

/**
 * The page under `at`, else the only page there is. What is added becomes part of it, so it is on the
 * page when it is presented, shared or made into a file, and it moves with the page.
 */
export function spaceAt(
  sc: Map<string, scene.SceneElement>,
  at: { x: number; y: number },
  without: ReadonlySet<string> = new Set(),
): Space {
  const pages = scene
    .childrenOf(sc, null)
    .filter((e) => e.type === 'frame' && !!e.props.artboard && !e.hidden);
  const page =
    pages.find((p) => at.x >= p.x && at.x <= p.x + p.w && at.y >= p.y && at.y <= p.y + p.h) ??
    (pages.length === 1 ? pages[0]! : null);
  const there = scene.childrenOf(sc, page?.id ?? null);
  const loose = page ? scene.childrenOf(sc, null).filter((e) => e.type !== 'frame') : [];
  const [dx, dy] = page ? [page.x, page.y] : [0, 0];
  const box = (e: scene.SceneElement, x = 0, y = 0) => ({ x: e.x - x, y: e.y - y, w: e.w, h: e.h });
  const seen = (e: scene.SceneElement) => !e.hidden && !without.has(e.id);
  return {
    parent_id: page?.id ?? null,
    page: page ? { x: 0, y: 0, w: page.w, h: page.h } : null,
    centre: { x: at.x - dx, y: at.y - dy },
    taken: [
      ...there.filter(seen).map((e) => box(e)),
      ...loose.filter(seen).map((e) => box(e, dx, dy)),
    ],
    z: there.at(-1)?.z ?? 0,
  };
}

/** The free place nearest the middle of the view for a `w` by `h` box; else the least covered one. */
export function freePlace(s: Space, w: number, h: number): { x: number; y: number } {
  const clamp = (at: number, size: number, room: number) =>
    Math.max(EDGE, Math.min(at, room - EDGE - size));
  const fit = (x: number, y: number) =>
    s.page ? { x: clamp(x, w, s.page.w), y: clamp(y, h, s.page.h) } : { x, y };
  const covered = (at: { x: number; y: number }) =>
    s.taken.reduce((n, t) => {
      const across = Math.min(at.x + w, t.x + t.w) - Math.max(at.x, t.x);
      const down = Math.min(at.y + h, t.y + t.h) - Math.max(at.y, t.y);
      return n + (across > 0 && down > 0 ? across * down : 0);
    }, 0);
  const x0 = s.centre.x - w / 2;
  const y0 = s.centre.y - h / 2;
  const reach = s.page ? Math.max(s.page.w, s.page.h) : REACH;
  let best = fit(x0, y0);
  let least = covered(best);
  for (let ring = STEP; ring <= reach && least > 0; ring += STEP)
    for (let d = -ring; d <= ring && least > 0; d += STEP)
      for (const [dx, dy] of [
        [d, ring],
        [d, -ring],
        [ring, d],
        [-ring, d],
      ] as const) {
        const at = fit(x0 + dx, y0 + dy);
        const n = covered(at);
        if (n < least) [best, least] = [at, n];
      }
  return { x: Math.round(best.x), y: Math.round(best.y) };
}

/**
 * Where the things just added really go, once their true sizes are known: side by side, none over
 * another or over what is there while there is room, inside the page when there is one. A picture
 * wider or taller than its column is made smaller, keeping its shape; anything else keeps its size.
 */
export function layOut(
  added: readonly (Area & { id: string; type: string })[],
  space: Space,
): (Area & { id: string })[] {
  if (!added.length) return [];
  const { page } = space;
  const cols = added.length === 1 ? 1 : added.length <= 4 ? 2 : COLUMNS;
  const room = page ? page.w - EDGE * 2 - GAP * (cols - 1) : Infinity;
  const colW = Math.min(MAX_COL, room / cols);
  const boxes = added.map((e) => {
    const k = e.type === 'image' ? Math.min(1, colW / e.w, (colW * 1.5) / e.h) : 1;
    return { id: e.id, w: e.w * k, h: e.h * k, image: e.type === 'image' };
  });
  const rows: (typeof boxes)[] = [];
  for (let i = 0; i < boxes.length; i += cols) rows.push(boxes.slice(i, i + cols));
  const tall = (r: typeof boxes) => Math.max(...r.map((b) => b.h));
  const broad = (r: typeof boxes) => r.reduce((n, b) => n + b.w, 0) + GAP * (r.length - 1);
  const gaps = GAP * (rows.length - 1);
  const height = () => rows.reduce((n, r) => n + tall(r), 0);
  // Too many rows for the page: every picture shrinks by the same share.
  const k = page ? Math.min(1, (page.h - EDGE * 2 - gaps) / height()) : 1;
  if (k < 1) for (const b of boxes) if (b.image) Object.assign(b, { w: b.w * k, h: b.h * k });
  const width = Math.max(...rows.map(broad));
  const at = freePlace(space, width, height() + gaps);
  const out: (Area & { id: string })[] = [];
  let y = at.y;
  for (const r of rows) {
    let x = at.x + (width - broad(r)) / 2;
    for (const b of r) {
      out.push({
        id: b.id,
        x: Math.round(x),
        y: Math.round(y),
        w: Math.round(b.w),
        h: Math.round(b.h),
      });
      x += b.w + GAP;
    }
    y += tall(r) + GAP;
  }
  return out;
}

/** The kinds of place a thing of each type goes into, when several are added at once. */
const GOES_IN: Readonly<Record<string, readonly string[]>> = {
  image: ['image'],
  product: ['product'],
  swatch: ['colour_swatch', 'material_swatch'],
};
type Place = Area & { id: string };

/**
 * A template's empty places for what was just added: the first thing goes into the place under `at`
 * (the one tapped), the others into the empty places of their own kind on the same page, in order.
 */
export function placesFor(
  added: readonly { id: string; type: string }[],
  sc: Map<string, scene.SceneElement>,
  at: { x: number; y: number },
): Map<string, Place> {
  const out = new Map<string, Place>();
  const over = (e: Area) => at.x >= e.x && at.x <= e.x + e.w && at.y >= e.y && at.y <= e.y + e.h;
  const empty = [...sc.values()].filter((e) => scene.emptyPlace(sc, e.id));
  const first = empty.find((e) => {
    const r = scene.absoluteRect(sc, e.id);
    return !!r && over(r);
  });
  if (!first || !added.length) return out;
  out.set(added[0]!.id, first);
  const order = (e: scene.SceneElement) => (e.props.slot as { order?: number }).order ?? 0;
  const left = empty
    .filter((e) => e.id !== first.id && e.parent_id === first.parent_id)
    .sort((a, b) => order(a) - order(b));
  for (const x of added.slice(1)) {
    const i = left.findIndex((p) => GOES_IN[x.type]?.includes(scene.emptyPlace(sc, p.id) ?? ''));
    if (i >= 0) out.set(x.id, left.splice(i, 1)[0]!);
  }
  return out;
}

/** A thing this much of the page is its background: what is added may lie on it. */
const GROUND = 0.8;
const over = (a: Area, b: Area) =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/**
 * Where something of `size` goes when the page has no room for it: to the right of the page, so it
 * never covers what is there. Null while `laid` fits on the page, or on an open moodboard.
 */
function besidePage(
  sc: Map<string, scene.SceneElement>,
  space: Space,
  laid: readonly Area[],
  size: { w: number; h: number },
  without: ReadonlySet<string> = new Set(),
): Space | null {
  const page = space.parent_id ? sc.get(space.parent_id) : undefined;
  if (!page) return null;
  const things = space.taken.filter((t) => t.w * t.h < page.w * page.h * GROUND);
  if (!laid.some((a) => things.some((t) => over(a, t)))) return null;
  const roots = scene.childrenOf(sc, null).filter((e) => !without.has(e.id));
  return {
    parent_id: null,
    page: null,
    z: roots.at(-1)?.z ?? 0,
    centre: { x: page.x + page.w + GAP + size.w / 2, y: page.y + size.h / 2 },
    taken: roots.filter((e) => !e.hidden).map(({ x, y, w, h }) => ({ x, y, w, h })),
  };
}

/** One new box: free space on the page the view is over, else beside that page. */
export function newPlace(
  sc: Map<string, scene.SceneElement>,
  space: Space,
  w: number,
  h: number,
): { x: number; y: number; parent_id: string | null; z: number; beside: boolean } {
  const at = freePlace(space, w, h);
  const to = besidePage(sc, space, [{ ...at, w, h }], { w, h });
  return {
    ...(to ? freePlace(to, w, h) : at),
    parent_id: (to ?? space).parent_id,
    z: (to ?? space).z,
    beside: !!to,
  };
}

/** How many of what was just added went beside the page because it was full. */
export function leftBeside(
  results: readonly CanvasOpResult[],
  sc: Map<string, scene.SceneElement> | undefined,
): number {
  const pages = sc ? scene.childrenOf(sc, null).filter((e) => e.props.artboard && !e.hidden) : [];
  if (!pages.length) return 0;
  // One that could not be moved is still where it landed, over the page.
  return (mergeResults(results)?.elements ?? []).filter(
    (e) => !e.parent_id && !pages.some((p) => over(e, p)),
  ).length;
}

/** A picture fills its place, its edges cut to fit; anything else sits whole in the middle of it. */
function fillPlace(e: CanvasOpResult['elements'][number], place: Place) {
  const inside = { parent_id: place.id, z: 1, rotation: 0 };
  return e.type === 'image'
    ? {
        ...inside,
        x: 0,
        y: 0,
        w: place.w,
        h: place.h,
        props: { ...e.props, crop: cropToAspect(e.w / e.h, place.w / place.h) },
      }
    : { ...inside, ...scene.fitInside(place, e) };
}

/**
 * Puts what the server just placed where it belongs (`placesFor`, `spaceAt`, `layOut`), in one change. Still one
 * result for each thing placed. If the change fails they stay where they landed, still on the board.
 */
export async function settleIn(
  docId: string,
  results: CanvasOpResult[],
  sc: Map<string, scene.SceneElement> | undefined,
  centre: { x: number; y: number },
): Promise<CanvasOpResult[]> {
  const all = mergeResults(results);
  if (!all || !sc) return results;
  const ids = new Set(all.elements.map((e) => e.id));
  const roots = all.elements.filter((e) => !ids.has(e.parent_id ?? ''));
  if (!roots.length) return results;
  const space = spaceAt(sc, centre, ids);
  const places = placesFor(roots, sc, centre);
  const rest = roots.filter((e) => !places.has(e.id));
  let to = space;
  let laid = layOut(rest, space);
  const open = { parent_id: null, page: null, z: 0, centre: { x: 0, y: 0 }, taken: [] };
  const size = scene.unionRect(layOut(rest, open));
  const beside = size ? besidePage(sc, space, laid, size, ids) : null;
  if (beside) [to, laid] = [beside, layOut(rest, beside)];
  try {
    const r = await canvasDocsApi.ops(docId, all.version, [
      ...roots.flatMap((e) => {
        const place = places.get(e.id);
        return place ? [{ op: 'update' as const, id: e.id, fields: fillPlace(e, place) }] : [];
      }),
      ...laid.map(({ id, ...box }, i) => ({
        op: 'update' as const,
        id,
        fields: { ...box, parent_id: to.parent_id, z: to.z + 1 + i },
      })),
    ]);
    const now = new Map(r.elements.map((e) => [e.id, e]));
    return results.map((x) => ({
      ...x,
      version: Math.max(x.version, r.version),
      elements: x.elements.map((e) => now.get(e.id) ?? e),
    }));
  } catch {
    return results;
  }
}

/** Where a candidate's small picture is read; null when it has none (a finish is a colour). */
export const thumbPath = (docId: string, c: CanvasImportCandidate): string | null =>
  c.file_id && c.source !== 'catalogue_finish' && c.source !== 'plan'
    ? `/canvas/documents/${enc(docId)}/import-candidates/${c.source}/${enc(c.id)}/thumb`
    : null;

/** Several adds as one: every new item, at the last version, so they are one undo step. */
export function mergeResults(
  results: readonly CanvasOpResult[],
): Pick<CanvasOpResult, 'version' | 'elements'> | null {
  if (!results.length) return null;
  return {
    version: Math.max(...results.map((r) => r.version)),
    elements: results.flatMap((r) => r.elements),
  };
}
