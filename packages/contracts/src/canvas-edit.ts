import { CanvasElement, CanvasElementCreate } from './canvas-documents';
import { z } from './zod';

/**
 * SMC-04 (F-45, F-48, F-62): what the canvas needs for crop, flip, opacity and a paste between
 * canvases, behind `features.smc_canvas_edit`. Crop, flip and opacity are props on existing elements
 * (`CANVAS_PROPS`); only the paste and the suggested crop have routes.
 */
const id = z.uuid();
const share = z.number().min(0).max(1);

/** The part of a picture worth keeping, as shares of it. Worked out by code from the pixels. */
export const CanvasFocusBox = z.object({ x: share, y: share, w: share, h: share }).strict();
export type CanvasFocusBox = z.infer<typeof CanvasFocusBox>;

/** `GET /canvas/documents/{id}/files/{fileId}/focus`: null while it has not been worked out. */
export const CanvasFocus = z.object({ focus_box: CanvasFocusBox.nullable() }).strict();
export type CanvasFocus = z.infer<typeof CanvasFocus>;

/**
 * `POST /canvas/documents/{id}/paste`: elements copied from another canvas, with the new ids and
 * places the client gave them. What the client says about a picture's rights is never believed: the
 * server looks each one up again.
 */
export const CanvasPasteBody = z
  .object({ from_document_id: id, elements: z.array(CanvasElementCreate).min(1).max(500) })
  .strict();
export type CanvasPasteBody = z.infer<typeof CanvasPasteBody>;

export const CanvasPasteRefusal = z.enum([
  'file_not_available',
  'licence_withdrawn',
  'generated_not_allowed',
]);
export type CanvasPasteRefusal = z.infer<typeof CanvasPasteRefusal>;

export const CanvasPasteResult = z
  .object({
    version: z.number().int().min(1),
    elements: z.array(CanvasElement),
    ops_applied: z.number().int().min(0),
    refused: z.array(z.object({ element_id: id, reason: CanvasPasteRefusal }).strict()),
  })
  .strict();
export type CanvasPasteResult = z.infer<typeof CanvasPasteResult>;

/** One set of words for the web and the phone. */
export const CANVAS_EDIT_WORDS = {
  crop: 'Crop',
  flipX: 'Flip horizontally',
  flipY: 'Flip vertically',
  opacity: 'Opacity',
  apply: 'Apply',
  cancel: 'Cancel',
  shape: 'Shape',
  whole: 'Whole picture',
  suggested: 'Suggested crop',
  useSuggested: 'Use suggested crop',
  keeps: 'The original picture is always kept.',
  copied: 'Copied',
  pasted: 'Pasted',
  pasteFailed: 'This could not be pasted. Try again.',
  pictureFailed: 'This picture could not be opened. Try again.',
} as const;

export const CANVAS_CROP_SHAPES = [
  { aspect: 'free', label: 'Free' },
  { aspect: '1:1', label: '1:1' },
  { aspect: '4:5', label: '4:5' },
  { aspect: '3:2', label: '3:2' },
  { aspect: '16:9', label: '16:9' },
] as const;
export type CanvasCropShape = (typeof CANVAS_CROP_SHAPES)[number]['aspect'];

const REFUSED: Record<CanvasPasteRefusal, string> = {
  file_not_available: 'you can only use it on the canvas it came from',
  licence_withdrawn: 'it is no longer offered',
  generated_not_allowed: 'a Tatva AI concept stays on the canvas it was made for',
};

/** Names what was left out of a paste and why; null when everything was pasted. */
export function pasteRefusedLine(
  refused: readonly { element_id: string; reason: CanvasPasteRefusal }[],
  nameOf: (elementId: string) => string,
): string | null {
  const first = refused[0];
  if (!first) return null;
  if (refused.length === 1)
    return `${nameOf(first.element_id)} was not pasted: ${REFUSED[first.reason]}.`;
  const same = refused.every((r) => r.reason === first.reason);
  return same
    ? `${refused.length} items were not pasted: ${REFUSED[first.reason]
        .replace(/\bit came\b/, 'they came')
        .replace(/\bit is\b/, 'they are')
        .replace(/\buse it\b/, 'use them')}.`
    : `${refused.length} items were not pasted, because you do not have the rights to use them here.`;
}

const KIND: Record<string, string> = {
  image: 'A picture',
  product: 'A product',
  plan_snapshot: 'A plan',
  video: 'A video',
  frame: 'A frame',
};
/** What a person calls a pasted item: its own words first. */
export function pasteName(e: Pick<CanvasElementCreate, 'type' | 'props'> | undefined): string {
  const p = e?.props ?? {};
  const words = [p.name, p.title, p.alt].find(
    (v): v is string => typeof v === 'string' && v.trim().length > 0,
  );
  return words ? words.trim().slice(0, 60) : (KIND[e?.type ?? ''] ?? 'An item');
}
