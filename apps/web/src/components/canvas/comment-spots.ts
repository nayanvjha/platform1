import type { CanvasElement } from '@tatva/contracts';
import { scene } from '@tatva/core';

/** MB-07 FR-2: one thing on a shared moodboard a comment can be about, in percent of the drawing. */
export interface CommentSpot {
  id: string;
  name: string;
  left: number;
  top: number;
  width: number;
  height: number;
  rotation: number;
}

const WORD: Partial<Record<CanvasElement['type'], string>> = {
  image: 'Picture',
  video: 'Video',
  product: 'Product',
  swatch: 'Colour',
  text: 'Text',
  sticky: 'Note',
  shape: 'Shape',
  plan_snapshot: 'Plan',
};
const line = (v: unknown) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '');

/** What the item is called: its own name, else its kind. The same order as the notes list. */
export function spotName(e: CanvasElement): string {
  const p = e.props as Record<string, unknown> & { source?: { title?: unknown } };
  return line(p.name) || line(p.title) || line(p.source?.title) || WORD[e.type] || 'Item';
}

/** The items of a drawing, back to front. Frames, groups and lines hold or join items; they are not one. */
export function commentSpots(
  elements: readonly CanvasElement[],
  rect: { x: number; y: number; w: number; h: number },
): CommentSpot[] {
  const sc = scene.sceneFrom(elements.map(({ file_id: _f, ...rest }) => rest));
  const pct = (n: number, of: number) => Math.round((n / of) * 10_000) / 100;
  return elements
    .filter((e) => WORD[e.type])
    .sort((a, b) => a.z - b.z)
    .flatMap((e) => {
      const r = scene.absoluteRect(sc, e.id);
      if (!r || rect.w <= 0 || rect.h <= 0) return [];
      return [
        {
          id: e.id,
          name: spotName(e),
          left: pct(r.x - rect.x, rect.w),
          top: pct(r.y - rect.y, rect.h),
          width: pct(r.w, rect.w),
          height: pct(r.h, rect.h),
          rotation: e.rotation,
        },
      ];
    });
}
