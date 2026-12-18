import { MoodboardPalette, type CanvasOp } from '@tatva/contracts';
import type { scene } from '@tatva/core';
import { api } from '../api';

/**
 * MB-05 (`mvx_moodboard_palette`): "Colours from this photo". The server measures up to five colours
 * (never Tatva AI); the phone lays them out as a row of swatches just under the picture, in the same
 * frame, as one change (one undo step).
 */
const enc = encodeURIComponent;
const GAP = 8;

export const paletteApi = {
  extract: (docId: string, elementId: string) =>
    api.request(`/canvas/documents/${enc(docId)}/elements/${enc(elementId)}/palette`, {
      method: 'POST',
      body: {},
      schema: MoodboardPalette,
      screenId: 'B-04',
    }),
};

/** The swatch row for a picture: as wide as the picture, square swatches, just below it. */
export function swatchRowOps(
  el: Pick<scene.SceneElement, 'x' | 'y' | 'w' | 'h' | 'parent_id'>,
  colours: MoodboardPalette['colours'],
  newId: () => string,
  topZ: number,
): CanvasOp[] {
  const n = colours.length;
  if (!n) return [];
  const side = Math.max(24, Math.floor((el.w - GAP * (n - 1)) / n));
  return colours.map((c, i) => ({
    op: 'create' as const,
    element: {
      id: newId(),
      type: 'swatch' as const,
      parent_id: el.parent_id,
      z: topZ + 1 + i,
      x: Math.round(el.x + i * (side + GAP)),
      y: Math.round(el.y + el.h + GAP * 2),
      w: side,
      h: side,
      rotation: 0,
      props: { hex: c.hex, name: c.family, family: c.family },
      locked: false,
    },
  }));
}
