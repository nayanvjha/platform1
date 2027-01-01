import type { VisualSearchCrop } from '@tatva/contracts';
import { VISUAL_SEARCH_MAX_EDGE } from '@tatva/contracts';

/** FR-1: the largest file a member may pick; what is sent is far smaller. */
export const PHOTO_MAX_BYTES = 8 * 1024 * 1024;
export const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

/** The part of the photo to cut, and the size to draw it at: at most 512 px on the long edge. */
export function drawPlan(width: number, height: number, crop: VisualSearchCrop | null) {
  const c = crop ?? { x: 0, y: 0, w: 1, h: 1 };
  const sx = Math.round(c.x * width);
  const sy = Math.round(c.y * height);
  const sw = Math.max(1, Math.min(Math.round(c.w * width), width - sx));
  const sh = Math.max(1, Math.min(Math.round(c.h * height), height - sy));
  const scale = Math.min(1, VISUAL_SEARCH_MAX_EDGE / Math.max(sw, sh));
  return {
    sx,
    sy,
    sw,
    sh,
    dw: Math.max(1, Math.round(sw * scale)),
    dh: Math.max(1, Math.round(sh * scale)),
  };
}

/** The crop, drawn small in the browser; only this JPEG (as base64) leaves the page. */
export async function preparePhoto(file: File, crop: VisualSearchCrop | null): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const p = drawPlan(bitmap.width, bitmap.height, crop);
  const canvas = document.createElement('canvas');
  canvas.width = p.dw;
  canvas.height = p.dh;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('no canvas');
  context.drawImage(bitmap, p.sx, p.sy, p.sw, p.sh, 0, 0, p.dw, p.dh);
  bitmap.close();
  return canvas.toDataURL('image/jpeg', 0.85).split(',')[1]!;
}
