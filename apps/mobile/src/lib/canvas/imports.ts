import {
  CanvasImportList,
  CanvasOpResult,
  type CanvasImport,
  type CanvasImportCandidate,
  type CanvasImportTab,
} from '@tatva/contracts';
import { api } from '../api';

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
  candidates: (docId: string, tab: CanvasImportTab, words = '') =>
    api.request(
      `/canvas/documents/${enc(docId)}/import-candidates?tab=${enc(tab)}${words ? `&q=${enc(words)}` : ''}`,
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
