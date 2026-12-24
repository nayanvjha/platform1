import { aspectRatioOf, drawSyntheticRoom, syntheticPng } from '@tatva/ai';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_OUTPUT_CHECKS,
  LOCKED_MIN_PIXEL_CHANGE,
  pixelBaseOf,
  checkOutput,
  perceptualHash,
  pixelChange,
} from '../src/ai/output-checks';

/**
 * ARD 12 (carried item 3): the 06 aspect check compares with the aspect the request asked for. A
 * 644 by 1000 photo is asked for 2:3 (the nearest supported shape), 3.5 percent off its own shape;
 * comparing with the photo discarded every such concept as CHECK_FAILED.
 */
describe('output checks aspect (ARD 12)', () => {
  it('a 2:3 output of a 644 by 1000 photo passes when 2:3 was asked, and fails against the photo shape', async () => {
    const room = syntheticPng(drawSyntheticRoom('bedroom_box', 4, { width: 1024, height: 1536 }));
    const input = await sharp(Buffer.from(room))
      .resize(644, 1000, { fit: 'fill' })
      .jpeg()
      .toBuffer();
    const output = Buffer.from(
      syntheticPng(drawSyntheticRoom('living_box', 9, { width: 1024, height: 1536 })),
    );
    const phash = await perceptualHash(input);
    const asked = await checkOutput(
      output,
      { width: 644, height: 1000, phash, requestedAspect: aspectRatioOf('2:3') },
      'strict',
    );
    expect(asked.checks.aspect).toBe(true);
    expect(asked.checks.size).toBe(true);
    const old = await checkOutput(output, { width: 644, height: 1000, phash }, 'strict');
    expect(old.checks.aspect).toBe(false);
    expect(aspectRatioOf('auto')).toBeNull();
  });
});

/**
 * T2 lock elements (live check 27 Nov 2026): a locked run starts from the chosen design and should
 * stay close to it, so its hash is compared with the original photo and "sent back" is caught by
 * pixels. Runs without locks are checked exactly as before.
 */
describe('output checks for locked runs (T2 lock elements)', () => {
  const png = (kind: 'bedroom_box' | 'living_box', seed: number) =>
    sharp(Buffer.from(syntheticPng(drawSyntheticRoom(kind, seed, { width: 1024, height: 768 }))))
      .jpeg({ quality: 92 })
      .toBuffer();

  it('the design sent back fails; a design with new soft things passes; unlocked runs unchanged', async () => {
    const original = await png('living_box', 9);
    const base = await png('bedroom_box', 4);
    const resent = await sharp(base).jpeg({ quality: 75 }).toBuffer();
    // New bedding and a rug: the lower third repainted, the layout (and so the hash) about the same.
    const lower = await sharp({
      create: { width: 1024, height: 256, channels: 3, background: '#7a3e2a' },
    })
      .jpeg()
      .toBuffer();
    const changed = await sharp(base)
      .composite([{ input: lower, top: 512, left: 0, blend: 'soft-light' }])
      .jpeg()
      .toBuffer();
    expect(await pixelChange(resent, base)).toBeLessThan(1);
    expect(await pixelChange(changed, base)).toBeGreaterThanOrEqual(LOCKED_MIN_PIXEL_CHANGE);

    const originalHash = await perceptualHash(original);
    const at = { width: 1024, height: 768 };
    const locked = (out: Buffer) =>
      checkOutput(out, { ...at, phash: originalHash, lockedBase: base }, 'strict');
    expect((await locked(resent)).checks.unchanged).toBe(false);
    expect((await locked(changed)).checks.unchanged).toBe(true);
    // The original photo sent back still fails a locked run.
    expect((await locked(original)).checks.unchanged).toBe(false);

    // Without locks: the hash against the input, exactly as before.
    const baseHash = await perceptualHash(base);
    const plain = (out: Buffer) => checkOutput(out, { ...at, phash: baseHash }, 'strict');
    expect((await plain(resent)).checks.unchanged).toBe(false);
    expect((await plain(original)).checks.unchanged).toBe(true);
    expect(DEFAULT_OUTPUT_CHECKS.min_change_hamming).toBe(3);
  });

  it('AI-04: a furnish run must change the pixels of its own photo, other jobs keep the hash check', async () => {
    const empty = await png('living_box', 9);
    const resent = await sharp(empty).jpeg({ quality: 75 }).toBuffer();
    const furnished = await png('bedroom_box', 4);
    // The photo's hash could not be made, so only the pixels can tell that nothing was added.
    const run = (out: Buffer, job: string) =>
      checkOutput(
        out,
        { width: 1024, height: 768, phash: null, lockedBase: pixelBaseOf(null, job, empty) },
        'strict',
      );
    expect((await run(resent, 'furnish')).ok).toBe(false);
    expect((await run(furnished, 'furnish')).checks.unchanged).toBe(true);
    expect((await run(resent, 'redesign')).checks.unchanged).toBe(true);
    expect(pixelBaseOf(furnished, 'furnish', empty)).toBe(furnished);
  });

  // AI-04 AC-3: 20 empty rooms. What passes the check differs from its own photo by at least the
  // minimum, and the photo sent back never passes.
  it.each(Array.from({ length: 20 }, (_, n) => n + 1))(
    'furnish fixture run %i: the delivered picture differs from the empty room',
    async (seed) => {
      const kind = seed % 2 ? 'living_box' : 'bedroom_box';
      const empty = await png(kind, seed);
      const resent = await sharp(empty).jpeg({ quality: 75 }).toBuffer();
      const furnished = await png(kind === 'living_box' ? 'bedroom_box' : 'living_box', seed + 40);
      const base = pixelBaseOf(null, 'furnish', empty)!;
      const run = (out: Buffer) =>
        checkOutput(out, { width: 1024, height: 768, phash: null, lockedBase: base }, 'strict');
      expect((await run(resent)).ok).toBe(false);
      const out = await run(furnished);
      expect(out.checks.unchanged).toBe(true);
      expect(await pixelChange(furnished, base)).toBeGreaterThanOrEqual(LOCKED_MIN_PIXEL_CHANGE);
    },
  );
});
