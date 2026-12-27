import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { editCopiesReference } from './collage';
import {
  copiedReference,
  copiesReference,
  DEFAULT_REFERENCE_COPY_HAMMING as LIMIT,
  perceptualHash,
  referenceHashes,
  referencePrint,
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

/** A plain drawing on a plain ground: almost no detail for the hash to hold on to. */
const flat = (shapes: string) =>
  sharp(
    Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">` +
        `<rect width="${W}" height="${H}" fill="#e0d6c4"/>${shapes}</svg>`,
    ),
  )
    .jpeg()
    .toBuffer();
const BAR = '<rect x="0" y="250" width="800" height="100" fill="#223344"/>';
const PLAIN = [
  BAR,
  '<rect x="340" y="0" width="120" height="600" fill="#223344"/>',
  '<circle cx="200" cy="200" r="150" fill="#223344"/>',
  '<path d="M0 600 L800 600 L800 80 Z" fill="#5a1f1f"/>',
  '<rect x="420" y="80" width="260" height="170" fill="#1b4d3e"/>',
];

/** `b` with a flat bar of one shade added below it, above it or beside it. */
const barred = async (b: Buffer, side: 'top' | 'bottom' | 'left', share: number, shade: string) => {
  const added = Math.round((side === 'left' ? W : H) * share);
  const bigger = await sharp(b)
    .extend({ [side]: added, background: shade })
    .png()
    .toBuffer();
  return sharp(bigger).jpeg({ quality: 40 }).toBuffer();
};

const isCopy = async (output: Buffer, ref: Buffer) =>
  copiesReference(output, [await referencePrint(ref)], LIMIT);

describe('copies the hash alone misses (AI-07 AC-2)', () => {
  it.each([
    ['saved again at quality 40', (s: ReturnType<typeof sharp>) => s.jpeg({ quality: 40 })],
    ['brighter', (s: ReturnType<typeof sharp>) => s.modulate({ brightness: 1.08 }).jpeg()],
    ['mirrored', (s: ReturnType<typeof sharp>) => s.flop().jpeg({ quality: 40 })],
  ])('a plain picture with one flat bar, %s, is a copy', async (_, change) => {
    const ref = await flat(BAR);
    const output = await change(sharp(ref)).toBuffer();
    expect(await isCopy(output, ref)).toBe(true);
  });

  it('an edit that returns that bar saved again is refused too', async () => {
    const ref = await flat(BAR);
    const output = await sharp(ref).jpeg({ quality: 40 }).toBuffer();
    expect(await editCopiesReference(output, [ref], LIMIT)).toBe(true);
  });

  it('the hash alone misses that bar (what the pixel comparison adds)', async () => {
    const ref = await flat(BAR);
    const output = await sharp(ref).jpeg({ quality: 40 }).toBuffer();
    const hashes = await referenceHashes(ref);
    expect(copiedReference(await perceptualHash(output), hashes, LIMIT)).toBe(false);
  });

  it('a photo with a bar added at quality 40 is a copy, though its hash is far from it', async () => {
    let missedByHash = 0;
    for (const ref of [await reference(), await other()]) {
      for (const [side, share, shade] of [
        ['bottom', 0.12, '#ffffff'],
        ['top', 0.1, '#222222'],
        ['left', 0.1, '#000000'],
      ] as const) {
        const output = await barred(ref, side, share, shade);
        expect(await isCopy(output, ref), side).toBe(true);
        const hashes = await referenceHashes(ref);
        if (!copiedReference(await perceptualHash(output), hashes, LIMIT)) missedByHash += 1;
      }
    }
    expect(missedByHash).toBeGreaterThan(0);
  });

  it.each([
    ['mirrored', (s: ReturnType<typeof sharp>) => s.flop()],
    ['5% cut off all round', cut(0.05, 0.05, 0.05, 0.05)],
  ])('%s at quality 40, several pictures, is a copy', async (_, change) => {
    for (const ref of [await reference(), await other(), await flat(PLAIN[4]!)]) {
      const output = await change(sharp(ref)).jpeg({ quality: 40 }).toBuffer();
      expect(await isCopy(output, ref)).toBe(true);
    }
  });

  it('a reference that has a bar of its own is recognised without it', async () => {
    const bare = await reference();
    expect(await isCopy(bare, await barred(bare, 'bottom', 0.12, '#ffffff'))).toBe(true);
  });

  it('different pictures are not copies, plain or photo-like, barred or not', async () => {
    const pictures = [await reference(), await other()];
    for (const shapes of PLAIN) pictures.push(await flat(shapes));
    for (const [a, ref] of pictures.entries()) {
      const print = await referencePrint(ref);
      for (const [b, made] of pictures.entries()) {
        if (a === b) continue;
        const outputs = [made, await barred(made, 'bottom', 0.12, '#000000')];
        for (const output of outputs)
          expect(await copiesReference(output, [print], LIMIT), `${a} ${b}`).toBe(false);
      }
    }
  });

  it('a limit of 0 still switches the check off', async () => {
    const ref = await reference();
    expect(await copiesReference(ref, [await referencePrint(ref)], 0)).toBe(false);
  });
});
