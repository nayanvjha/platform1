import type { AiOutputChecksSetting, ConceptChecks, PreservationMode } from '@tatva/contracts';
import sharp from 'sharp';
import phash from 'sharp-phash';
import { bitsToSigned64, hamming } from '../media/features';

/**
 * ARD 06 (task 14, R-11): the inline output checks of one generated concept. Starting thresholds
 * (seed 063) are ESTIMATES, not measured; P12 calibrates them. J-43 quality checks are separate.
 */
export const DEFAULT_OUTPUT_CHECKS: AiOutputChecksSetting = {
  min_short_edge: 512,
  aspect_tolerance: 0.03,
  blank_stddev_min: 4,
  // ARD 12 (decision 25 Nov 2026, 06-EVALUATION/02-BASELINE-2026-11-25): re-encodes of the Tatva
  // samples move the hash 0 to 2 bits, a recolour that keeps the layout 3 to 6 bits, so 6 would
  // discard Strict designs as "unchanged"; 3 still catches the photo sent back. Synthetic evidence.
  min_change_hamming: 3,
};

/**
 * T2 lock elements: a locked regenerate starts from the chosen design and is meant to stay close to
 * it, so the perceptual hash cannot tell a good locked design (0 to 2 bits from its base, the same
 * layout) from the base sent back (a re-encode also moves 0 to 2 bits). For locked runs the hash
 * check is made against the project's original photo instead (the protection the check was tuned
 * for), and "sent back" is caught by pixels: the mean absolute difference of the two pictures at
 * 64 by 64 greyscale (0 to 255) must reach this. A re-encode is well under 1; new bedding, a rug or
 * lamps move it several points. An ESTIMATE, to be calibrated on real locked runs.
 */
export const LOCKED_MIN_PIXEL_CHANGE = 2;

/** Mean absolute difference (0 to 255) of two pictures at 64 by 64 greyscale. */
export async function pixelChange(a: Uint8Array, b: Uint8Array): Promise<number> {
  const small = (x: Uint8Array) =>
    sharp(Buffer.from(x)).resize(64, 64, { fit: 'fill' }).greyscale().raw().toBuffer();
  const [x, y] = await Promise.all([small(a), small(b)]);
  let sum = 0;
  for (let i = 0; i < x.length; i++) sum += Math.abs(x[i]! - (y[i] ?? 0));
  return sum / x.length;
}

/**
 * The picture an output must differ from in pixels, not only in its hash. A locked run: the design
 * it started from. AI-04: a furnish run: the photo of the empty room, so an empty room sent back
 * (slightly re-lit or re-encoded) fails its check and the design is given back. Otherwise none.
 */
export function pixelBaseOf(
  lockedBase: Buffer | null,
  job: unknown,
  photo: Buffer | null,
): Buffer | null {
  return lockedBase ?? (job === 'furnish' ? photo : null);
}

export interface OutputCheckResult {
  checks: ConceptChecks;
  ok: boolean;
  /** The output's perceptual hash (signed 64-bit), for logs and the next comparison. */
  phash: bigint | null;
  width: number;
  height: number;
}

/** The perceptual hash of an image (the MB-2 `sharp-phash` helper). */
export async function perceptualHash(bytes: Uint8Array): Promise<bigint> {
  return bitsToSigned64(await phash(Buffer.from(bytes)));
}

/**
 * Decodes the provider's bytes with sharp and checks: short edge >= `min_short_edge`; for strict and
 * flexible, |aspect_out / aspect_asked - 1| <= `aspect_tolerance` (the input's own shape when no
 * aspect was asked); not blank (luminance standard
 * deviation >= `blank_stddev_min`); not the input (phash hamming distance to the input display >=
 * `min_change_hamming`; skipped, and passed, when no input hash could be made). Undecodable bytes
 * fail every check.
 */
export async function checkOutput(
  bytes: Uint8Array,
  input: {
    width: number;
    height: number;
    phash: bigint | null;
    /**
     * ARD 12: the width over height the request asked for (the supported aspect nearest the photo).
     * The aspect check compares with it, because a provider can only return supported shapes: a
     * 644 by 1000 photo asked for 2:3 is 3.5 percent off its own shape by design, not a fault.
     */
    requestedAspect?: number | null;
    /**
     * T2 lock elements: the chosen design a locked run started from. When set, `phash` is the
     * original photo's hash and the output must also differ from this picture by
     * `LOCKED_MIN_PIXEL_CHANGE` (see there). A furnish run passes its own photo here
     * (`pixelBaseOf`). Unset for every other run.
     */
    lockedBase?: Uint8Array | null;
  },
  mode: PreservationMode,
  s: AiOutputChecksSetting = DEFAULT_OUTPUT_CHECKS,
): Promise<OutputCheckResult> {
  const fail: OutputCheckResult = {
    checks: { size: false, aspect: false, blank: false, unchanged: false },
    ok: false,
    phash: null,
    width: 0,
    height: 0,
  };
  let width: number;
  let height: number;
  let stdev: number;
  let hash: bigint | null = null;
  try {
    const buf = Buffer.from(bytes);
    const meta = await sharp(buf).metadata();
    width = meta.width ?? 0;
    height = meta.height ?? 0;
    if (!width || !height) return fail;
    const stats = await sharp(buf).greyscale().stats();
    stdev = stats.channels[0]?.stdev ?? 0;
    hash = await perceptualHash(buf);
  } catch {
    return fail;
  }
  const size = Math.min(width, height) >= s.min_short_edge;
  const target = input.requestedAspect ?? input.width / input.height;
  const aspect =
    mode === 'conceptual' || Math.abs(width / height / target - 1) <= s.aspect_tolerance;
  const blank = stdev >= s.blank_stddev_min;
  let unchanged = input.phash === null || hamming(hash, input.phash) >= s.min_change_hamming;
  if (unchanged && input.lockedBase) {
    try {
      unchanged = (await pixelChange(bytes, input.lockedBase)) >= LOCKED_MIN_PIXEL_CHANGE;
    } catch {
      unchanged = true;
    }
  }
  const checks = { size, aspect, blank, unchanged };
  return { checks, ok: size && aspect && blank && unchanged, phash: hash, width, height };
}

/** ARD 08: `ai.workspace.reference_copy_hamming` default (seed 065; an estimate, P12 calibrates). */
export const DEFAULT_REFERENCE_COPY_HAMMING = 12;

/**
 * AI-07 (FR-6): the slight crops a copy may hide behind, as the share cut from each side (left, top,
 * right, bottom): a little off all round, one side, or one corner.
 */
const COPY_CROPS: readonly (readonly [number, number, number, number])[] = [
  [0.05, 0.05, 0.05, 0.05],
  [0.1, 0, 0, 0],
  [0, 0.1, 0, 0],
  [0, 0, 0.1, 0],
  [0, 0, 0, 0.1],
  [0.07, 0.07, 0, 0],
  [0.07, 0, 0, 0.07],
  [0, 0.07, 0.07, 0],
  [0, 0, 0.07, 0.07],
];

/**
 * AI-07 (FR-6): every perceptual hash one reference picture is recognised by: itself first, then its
 * mirror image, then both slightly cropped. A copy that was flipped or trimmed is as close to one of
 * these as a plain copy is to the picture, so `reference_copy_hamming` keeps its meaning (fewer bits
 * than the limit from any of them is a copy). Measured 27 Dec 2026 on the 16 photos bundled in this
 * repository: a mirror, 5% off all round or 10% off one side is 0 to 3 bits from its own set (it was
 * 5 to 37 bits from the picture alone), and different photos stay 15 bits or more apart.
 */
export async function referenceHashes(bytes: Uint8Array): Promise<bigint[]> {
  const hashes = [await perceptualHash(bytes)];
  // The hash reads 32 by 32 pixels, so the variants are cut from a small grey copy.
  // Turned upright first, as `perceptualHash` does with a phone photo's own orientation.
  const small = await sharp(Buffer.from(bytes))
    .rotate()
    .resize(512, 512, { fit: 'inside', withoutEnlargement: true })
    .greyscale()
    .png()
    .toBuffer({ resolveWithObject: true });
  const { width, height } = small.info;
  const mirror = await sharp(small.data).flop().png().toBuffer();
  hashes.push(await perceptualHash(mirror));
  for (const picture of [small.data, mirror]) {
    for (const [l, t, r, b] of COPY_CROPS) {
      const left = Math.round(width * l);
      const top = Math.round(height * t);
      const box = {
        left,
        top,
        width: Math.max(1, width - left - Math.round(width * r)),
        height: Math.max(1, height - top - Math.round(height * b)),
      };
      hashes.push(await perceptualHash(await sharp(picture).extract(box).png().toBuffer()));
    }
  }
  return hashes;
}

/**
 * ARD 08 (task 16): an output closer than `minHamming` bits to any reference picture is a copy of it.
 * `references` are the hashes of `referenceHashes`, so a mirrored or slightly cropped copy counts too.
 * Catches whole and near copies only; a copied sofa in a new room is not caught (known limit).
 */
export function copiedReference(
  output: bigint | null,
  references: readonly bigint[],
  minHamming: number,
): boolean {
  if (output === null) return false;
  return references.some((r) => hamming(output, r) < minHamming);
}
