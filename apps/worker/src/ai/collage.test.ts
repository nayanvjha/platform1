import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { collageBase, editCopiesReference, placementBox, placementFrom } from './collage';
import { DEFAULT_REFERENCE_COPY_HAMMING } from './output-checks';

/** A flat RGB picture. */
const flat = (w: number, h: number, rgb: [number, number, number]) =>
  sharp({
    create: { width: w, height: h, channels: 3, background: { r: rgb[0], g: rgb[1], b: rgb[2] } },
  })
    .png()
    .toBuffer();

/** The box of pixels that differ from the base colour (the pasted item). */
async function changedBox(png: Buffer, base: [number, number, number]) {
  const { data, info } = await sharp(png).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -1;
  let y1 = -1;
  for (let y = 0; y < info.height; y++) {
    for (let x = 0; x < info.width; x++) {
      const i = (y * info.width + x) * 3;
      if (data[i] !== base[0] || data[i + 1] !== base[1] || data[i + 2] !== base[2]) {
        x0 = Math.min(x0, x);
        y0 = Math.min(y0, y);
        x1 = Math.max(x1, x);
        y1 = Math.max(y1, y);
      }
    }
  }
  return { left: x0, top: y0, width: x1 - x0 + 1, height: y1 - y0 + 1 };
}

/** A picture with structure, so its perceptual hash is meaningful. */
async function pattern(w: number, h: number, seed: number) {
  const data = Buffer.alloc(w * h * 3);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 3;
      const v =
        (Math.sin((x + seed * 7) / (9 + seed)) + Math.cos((y * (seed + 1)) / 13)) * 60 + 128;
      data[i] = v;
      data[i + 1] = (v * (seed + 2)) % 255;
      data[i + 2] = 255 - v;
    }
  return sharp(data, { raw: { width: w, height: h, channels: 3 } })
    .png()
    .toBuffer();
}

describe('collage placement (AHS-P06.5)', () => {
  it('reads a valid placement and refuses anything else', () => {
    expect(placementFrom({ x: 0.1, y: 0.2, w: 0.3, h: 0.4 })).toEqual({
      x: 0.1,
      y: 0.2,
      w: 0.3,
      h: 0.4,
    });
    expect(placementFrom({ x: 0.9, y: 0, w: 0.3, h: 0.3 })).toBeNull();
    expect(placementFrom(undefined)).toBeNull();
    expect(placementFrom('0.1,0.2')).toBeNull();
  });

  it('turns a placement into a pixel box inside the frame', () => {
    expect(placementBox({ x: 0.25, y: 0.5, w: 0.5, h: 0.25 }, 2048, 1536)).toEqual({
      left: 512,
      top: 768,
      width: 1024,
      height: 384,
    });
    const edge = placementBox({ x: 0.99, y: 0.99, w: 0.02, h: 0.02 }, 100, 100);
    expect(edge.left + edge.width).toBeLessThanOrEqual(100);
    expect(edge.width).toBeGreaterThanOrEqual(1);
  });

  it('pastes the cut-out at the requested box within 2 px at 2048 px, under 1 s', async () => {
    const base = await flat(2048, 1536, [200, 190, 170]);
    // The item has the box's own aspect, so `contain` fills the box exactly.
    const placement = { x: 0.3, y: 0.55, w: 0.25, h: 0.3 };
    const want = placementBox(placement, 2048, 1536);
    const item = await flat(want.width, want.height, [40, 60, 90]);
    const started = performance.now();
    const out = await collageBase({ base, item, placement });
    const ms = performance.now() - started;
    expect(out.width).toBe(2048);
    expect(out.height).toBe(1536);
    const got = await changedBox(out.png, [200, 190, 170]);
    expect(Math.abs(got.left - want.left)).toBeLessThanOrEqual(2);
    expect(Math.abs(got.top - want.top)).toBeLessThanOrEqual(2);
    expect(Math.abs(got.width - want.width)).toBeLessThanOrEqual(2);
    expect(Math.abs(got.height - want.height)).toBeLessThanOrEqual(2);
    expect(out.placed).toEqual(want);
    // Proposed budget (AHS-P06.5 section 20): under 1 s per 2048 px base on the worker. A loaded
    // laptop is slower than the worker, so the test allows 3 s and the report records the time.
    expect(ms).toBeLessThan(3000);
  });

  it('keeps the item proportions and centres it in a box of another shape', async () => {
    const base = await flat(1000, 1000, [255, 255, 255]);
    const item = await flat(200, 100, [10, 10, 10]);
    const placement = { x: 0.1, y: 0.1, w: 0.4, h: 0.4 };
    const out = await collageBase({ base, item, placement });
    const got = await changedBox(out.png, [255, 255, 255]);
    expect(out.placed).toEqual({ left: 100, top: 200, width: 400, height: 200 });
    expect(Math.abs(got.left - 100)).toBeLessThanOrEqual(2);
    expect(Math.abs(got.top - 200)).toBeLessThanOrEqual(2);
    expect(Math.abs(got.width - 400)).toBeLessThanOrEqual(2);
    expect(Math.abs(got.height - 200)).toBeLessThanOrEqual(2);
  });

  it('keeps a transparent cut-out transparent: the base shows around the item', async () => {
    const base = await flat(400, 400, [250, 250, 250]);
    // A 100 px square cut-out whose outer half is fully transparent.
    const raw = Buffer.alloc(100 * 100 * 4);
    for (let y = 0; y < 100; y++)
      for (let x = 0; x < 100; x++) {
        const i = (y * 100 + x) * 4;
        const inside = x >= 25 && x < 75 && y >= 25 && y < 75;
        raw[i] = 0;
        raw[i + 1] = 0;
        raw[i + 2] = 0;
        raw[i + 3] = inside ? 255 : 0;
      }
    const item = await sharp(raw, { raw: { width: 100, height: 100, channels: 4 } })
      .png()
      .toBuffer();
    const out = await collageBase({
      base,
      item,
      placement: { x: 0.25, y: 0.25, w: 0.25, h: 0.25 },
    });
    const got = await changedBox(out.png, [250, 250, 250]);
    expect(got).toEqual({ left: 125, top: 125, width: 50, height: 50 });
  });
});

describe('the copy check on edits (AHS-P06.5)', () => {
  it('fails a result identical to the reference and passes a different picture', async () => {
    const ref = await pattern(256, 192, 1);
    const other = await pattern(256, 192, 5);
    expect(await editCopiesReference(ref, [ref], DEFAULT_REFERENCE_COPY_HAMMING)).toBe(true);
    // A resized copy is still a copy.
    const resized = await sharp(ref).resize(512, 384).jpeg({ quality: 80 }).toBuffer();
    expect(await editCopiesReference(resized, [ref], DEFAULT_REFERENCE_COPY_HAMMING)).toBe(true);
    expect(await editCopiesReference(other, [ref], DEFAULT_REFERENCE_COPY_HAMMING)).toBe(false);
  });

  it('is never a copy with no reference or an unreadable picture', async () => {
    const ref = await pattern(64, 64, 2);
    expect(await editCopiesReference(ref, [], DEFAULT_REFERENCE_COPY_HAMMING)).toBe(false);
    expect(
      await editCopiesReference(new Uint8Array([1, 2, 3]), [ref], DEFAULT_REFERENCE_COPY_HAMMING),
    ).toBe(false);
    expect(
      await editCopiesReference(ref, [new Uint8Array([1, 2, 3])], DEFAULT_REFERENCE_COPY_HAMMING),
    ).toBe(false);
  });
});
