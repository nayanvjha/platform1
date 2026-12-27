import { ReferencePlacement } from '@tatva/contracts';
import sharp from 'sharp';
import { copiedReference, perceptualHash, referenceHashes } from './output-checks';

/**
 * AHS-P06.5: collage placement and the copy check for reference edits.
 *
 * Collage (doc 03 section 3, a hypothesis from the observed AI Houses tool, not a measured result):
 * the person drags an item picture onto the photo; the worker pastes it at that box on the base
 * master itself (a picture pasted by the client is never the master), sends the pasted picture as
 * the image to edit plus the clean item picture, and asks for the item to be blended in. The stored
 * version is still the original base with the provider's change composited back inside the box, so
 * nothing outside the box can change. No background removal: the item is pasted as given (an
 * uploaded PNG keeps its transparency), and the instruction asks the model to remove leftovers.
 */

export interface PixelBox {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** The placement from run params, or null when absent or invalid (the API already checked it). */
export function placementFrom(raw: unknown): ReferencePlacement | null {
  const p = ReferencePlacement.safeParse(raw);
  return p.success ? p.data : null;
}

/** The placement in pixels of a `width` by `height` picture, at least 1 px and inside the frame. */
export function placementBox(p: ReferencePlacement, width: number, height: number): PixelBox {
  const left = Math.min(width - 1, Math.max(0, Math.round(p.x * width)));
  const top = Math.min(height - 1, Math.max(0, Math.round(p.y * height)));
  const right = Math.min(width, Math.max(left + 1, Math.round((p.x + p.w) * width)));
  const bottom = Math.min(height, Math.max(top + 1, Math.round((p.y + p.h) * height)));
  return { left, top, width: right - left, height: bottom - top };
}

/**
 * Pastes `item` onto `base` (any format sharp reads) inside the placement box, keeping the item's
 * proportions (`contain`, centred in the box, transparent around it). Returns a PNG at the base's
 * own size and where the item landed.
 */
export async function collageBase(input: {
  base: Uint8Array;
  item: Uint8Array;
  placement: ReferencePlacement;
}): Promise<{ png: Buffer; width: number; height: number; box: PixelBox; placed: PixelBox }> {
  const meta = await sharp(Buffer.from(input.base)).metadata();
  const width = meta.width ?? 0;
  const height = meta.height ?? 0;
  if (!width || !height) throw new Error('collage_base_unreadable');
  const box = placementBox(input.placement, width, height);
  const fitted = await sharp(Buffer.from(input.item))
    .rotate()
    .resize(box.width, box.height, {
      fit: 'contain',
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    })
    .ensureAlpha()
    .png()
    .toBuffer();
  const png = await sharp(Buffer.from(input.base))
    .composite([{ input: fitted, left: box.left, top: box.top }])
    .png()
    .toBuffer();
  const im = await sharp(Buffer.from(input.item)).metadata();
  // EXIF orientations 5 to 8 turn the picture a quarter, so its width and height swap.
  const turned = (im.orientation ?? 1) >= 5;
  const iw = (turned ? im.height : im.width) ?? box.width;
  const ih = (turned ? im.width : im.height) ?? box.height;
  const scale = Math.min(box.width / iw, box.height / ih);
  const pw = Math.round(iw * scale);
  const ph = Math.round(ih * scale);
  const placed = {
    left: box.left + Math.floor((box.width - pw) / 2),
    top: box.top + Math.floor((box.height - ph) / 2),
    width: pw,
    height: ph,
  };
  return { png, width, height, box, placed };
}

/**
 * ARD 08's copy check for an edit: true when the provider's picture is a whole or near copy of any
 * reference picture. An unreadable picture is not a copy (the same rule as generation).
 */
export async function editCopiesReference(
  output: Uint8Array,
  references: readonly Uint8Array[],
  minHamming: number,
): Promise<boolean> {
  if (references.length === 0) return false;
  let out: bigint;
  try {
    out = await perceptualHash(output);
  } catch {
    return false;
  }
  const hashes: bigint[] = [];
  for (const r of references) {
    try {
      hashes.push(...(await referenceHashes(r)));
    } catch {
      // Skipped, as in generation.
    }
  }
  return copiedReference(out, hashes, minHamming);
}
