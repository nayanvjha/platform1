import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { editCopiesReference } from './collage';
import {
  copiedReference,
  DEFAULT_REFERENCE_COPY_HAMMING as LIMIT,
  perceptualHash,
  referenceHashes,
} from './output-checks';

/*
 * AI-07 (FR-6): a picture that copies a reference is not shown, also when the copy was mirrored or
 * slightly cropped; a different picture is never taken for a copy. Fixtures are drawn here.
 */

const W = 800;
const H = 600;
type Blob = { x: number; y: number; r: number; c: [number, number, number] };

/** A photo-like room: light falling across it, soft shapes and grain. */
async function room(blobs: readonly Blob[], light: [number, number], seed = 7): Promise<Buffer> {
  let n = seed;
  const random = () => {
    n = (n * 48271) % 2147483647;
    return n / 2147483647;
  };
  const raw = Buffer.alloc(W * H * 3);
  for (let y = 0; y < H; y += 1)
    for (let x = 0; x < W; x += 1) {
      const base = 170 - (light[0] * x) / W - (light[1] * y) / H + (random() - 0.5) * 30;
      for (let k = 0; k < 3; k += 1) {
        let v = base - k * 12;
        for (const b of blobs) v += b.c[k]! * Math.max(0, 1 - Math.hypot(x - b.x, y - b.y) / b.r);
        raw[(y * W + x) * 3 + k] = Math.max(0, Math.min(255, v));
      }
    }
  return sharp(raw, { raw: { width: W, height: H, channels: 3 } })
    .jpeg({ quality: 90 })
    .toBuffer();
}

const reference = () =>
  room(
    [
      { x: 180, y: 420, r: 230, c: [-90, -70, -40] },
      { x: 610, y: 170, r: 190, c: [70, 60, 30] },
      { x: 560, y: 480, r: 150, c: [-60, -80, -90] },
    ],
    [80, 50],
  );
const other = () =>
  room(
    [
      { x: 420, y: 130, r: 260, c: [-80, -60, -50] },
      { x: 90, y: 120, r: 160, c: [80, 70, 60] },
      { x: 720, y: 520, r: 220, c: [60, 40, 20] },
    ],
    [-60, 90],
    11,
  );

type Change = (s: ReturnType<typeof sharp>) => ReturnType<typeof sharp>;
const cut =
  (left: number, top: number, right: number, bottom: number): Change =>
  (s) =>
    s.extract({
      left: Math.round(W * left),
      top: Math.round(H * top),
      width: Math.round(W * (1 - left - right)),
      height: Math.round(H * (1 - top - bottom)),
    });
const made = (b: Buffer, change: Change) => change(sharp(b)).jpeg({ quality: 85 }).toBuffer();

describe('the copy check (AI-07 FR-6)', () => {
  const copies: [string, Change][] = [
    ['the same picture', (s) => s],
    ['mirrored', (s) => s.flop()],
    ['5% cut off all round', cut(0.05, 0.05, 0.05, 0.05)],
    ['10% cut off the left', cut(0.1, 0, 0, 0)],
    ['10% cut off the bottom', cut(0, 0, 0, 0.1)],
    ['a corner cut off', cut(0.07, 0.07, 0, 0)],
    ['mirrored, saved smaller', (s) => s.flop().resize(512)],
  ];

  it.each(copies)('%s is a copy', async (_, change) => {
    const ref = await reference();
    const copy = await perceptualHash(await made(ref, change));
    expect(copiedReference(copy, await referenceHashes(ref), LIMIT)).toBe(true);
  });

  it('a phone photo kept on its side is recognised the way up it is seen', async () => {
    // The pixels lie on their side and the file says how to turn them, as a phone saves them.
    const upright = await reference();
    const saved = await sharp(await sharp(upright).rotate(270).toBuffer())
      .withMetadata({ orientation: 6 })
      .jpeg({ quality: 95 })
      .toBuffer();
    const copy = await perceptualHash(await made(upright, (s) => s.flop()));
    expect(copiedReference(copy, await referenceHashes(saved), LIMIT)).toBe(true);
  });

  it('a mirrored and cropped copy is one too', async () => {
    const ref = await reference();
    const mirrored = await made(ref, (s) => s.flop());
    const copy = await perceptualHash(await made(mirrored, cut(0.05, 0.05, 0.05, 0.05)));
    expect(copiedReference(copy, await referenceHashes(ref), LIMIT)).toBe(true);
  });

  it('the plain comparison alone misses the mirror (what this check adds)', async () => {
    const ref = await reference();
    const copy = await perceptualHash(await made(ref, (s) => s.flop()));
    expect(copiedReference(copy, [await perceptualHash(ref)], LIMIT)).toBe(false);
  });

  it('a different picture is no copy, whole, mirrored or cropped', async () => {
    const hashes = await referenceHashes(await reference());
    for (const [what, change] of copies) {
      const h = await perceptualHash(await made(await other(), change));
      expect(copiedReference(h, hashes, LIMIT), what).toBe(false);
    }
  });

  it('keeps the picture itself first and the limit as it was', async () => {
    const ref = await reference();
    const hashes = await referenceHashes(ref);
    expect(hashes[0]).toBe(await perceptualHash(ref));
    expect(LIMIT).toBe(12);
  });

  it('an edit that returns a mirrored reference is refused too', async () => {
    const ref = await reference();
    const mirrored = await made(ref, (s) => s.flop());
    expect(await editCopiesReference(mirrored, [ref], LIMIT)).toBe(true);
    expect(await editCopiesReference(await other(), [ref], LIMIT)).toBe(false);
    expect(await editCopiesReference(Buffer.from('not a picture'), [ref], LIMIT)).toBe(false);
  });
});
