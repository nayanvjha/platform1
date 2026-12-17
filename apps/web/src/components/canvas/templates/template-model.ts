import type { CanvasOpResult } from '@tatva/contracts';
import { scene } from '@tatva/core';
import { toScene, type DocState } from '../doc-state';

/** SMC-02: the gallery's words and rules are shared with the phone (`packages/core`, template-words). */
export const CATEGORY_LABEL = scene.TEMPLATE_CATEGORY_LABEL;
export const {
  NO_FILTER,
  cardName,
  filterOptions,
  filterTemplates,
  hasPlaces,
  matchWords,
  placeWords,
  roomWords,
} = scene;
export type TemplateFilter = scene.TemplateFilter;

/**
 * The server filled some places and answered the rows it wrote: each place, and the one new piece in
 * it. What stood in those places goes. It is one undo step, so one undo brings the template back.
 */
export function filled(s: DocState, places: readonly string[], result: CanvasOpResult): DocState {
  const redo = scene.filledOps(s.scene, places, result.elements.map(toScene));
  if (!redo.length) return s;
  const unsent = s.pending.length > 0 || s.sending.length > 0;
  return {
    ...s,
    scene: scene.applyOps(s.scene, redo),
    // A change made here meanwhile was made before the fill: its version stays, so the server still
    // sees a clash on the same item instead of letting it write over the fill.
    version: unsent ? s.version : Math.max(s.version, result.version),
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
