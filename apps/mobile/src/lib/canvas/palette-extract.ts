import { MoodboardPalette, MoodboardPalettes, type CanvasOp } from '@tatva/contracts';
import type { scene } from '@tatva/core';
import { api } from '../api';

/**
 * MB-05 (`mvx_moodboard_palette`): "Colours from this photo". The server measures up to five colours
 * (never Tatva AI); the phone lays them out as a row of swatches just under the picture, in the same
 * frame, as one change (one undo step).
 */
const enc = encodeURIComponent;
export const GAP = 8;

export const paletteApi = {
  /** The ready palettes; the last answer stays readable offline (`keptReads`). */
  ready: () => api.request('/canvas/palettes', { schema: MoodboardPalettes, screenId: 'B-04' }),
  extract: (docId: string, elementId: string) =>
    api.request(`/canvas/documents/${enc(docId)}/elements/${enc(elementId)}/palette`, {
      method: 'POST',
      body: {},
      schema: MoodboardPalette,
      screenId: 'B-04',
    }),
};

type Colour = { hex: string; family: string };

/** A row of square swatches as one group, so it moves and is shared as one thing. */
export function paletteRowOps(
  at: { x: number; y: number; side: number; parent_id: string | null },
  colours: readonly Colour[],
  newId: () => string,
  topZ: number,
): CanvasOp[] {
  const n = colours.length;
  if (!n) return [];
  const { side } = at;
  const base = { rotation: 0, locked: false };
  const group = n > 1 ? newId() : null;
  const swatches = colours.map((c, i) => ({
    op: 'create' as const,
    element: {
      ...base,
      id: newId(),
      type: 'swatch' as const,
      parent_id: group ?? at.parent_id,
      z: group ? i + 1 : topZ + 1,
      x: group ? i * (side + GAP) : at.x,
      y: group ? 0 : at.y,
      w: side,
      h: side,
      props: { hex: c.hex, name: c.family, family: c.family },
    },
  }));
  if (!group) return swatches;
  return [
    {
      op: 'create' as const,
      element: {
        ...base,
        id: group,
        type: 'group' as const,
        parent_id: at.parent_id,
        z: topZ + 1,
        x: at.x,
        y: at.y,
        w: n * side + (n - 1) * GAP,
        h: side,
        props: { name: 'Palette' },
      },
    },
    ...swatches,
  ];
}

/** The swatch row for a picture: as wide as the picture, square swatches, just below it. */
export function swatchRowOps(
  el: Pick<scene.SceneElement, 'x' | 'y' | 'w' | 'h' | 'parent_id'>,
  colours: MoodboardPalette['colours'],
  newId: () => string,
  topZ: number,
): CanvasOp[] {
  const n = colours.length;
  const side = Math.max(24, Math.floor((el.w - GAP * (n - 1)) / Math.max(1, n)));
  const at = { x: Math.round(el.x), y: Math.round(el.y + el.h + GAP * 2), side };
  return paletteRowOps({ ...at, parent_id: el.parent_id }, colours, newId, topZ);
}

/** The colours to share: the row a chosen colour is in, else the chosen one, else every colour. */
export function swatchesToShare(
  sc: Map<string, scene.SceneElement>,
  selected: readonly string[],
): string[] {
  const all = [...sc.values()].filter((e) => e.type === 'swatch' && !e.hidden);
  const chosen = selected.map((id) => sc.get(id)).filter((e) => !!e);
  const groups = new Set(
    chosen.flatMap((e) =>
      e.type === 'group'
        ? [e.id]
        : e.type === 'swatch' && e.parent_id && sc.get(e.parent_id)?.type === 'group'
          ? [e.parent_id]
          : [],
    ),
  );
  const near = all.filter(
    (e) => selected.includes(e.id) || (e.parent_id !== null && groups.has(e.parent_id)),
  );
  return (near.length ? near : all).map((e) => e.id);
}
