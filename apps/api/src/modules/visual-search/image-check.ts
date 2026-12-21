import type { VisualSearchMime } from '@tatva/contracts';

/**
 * PT-07 (pure): which photo type the bytes really are, from their first bytes. The declared type
 * must match; anything else is refused before any model could see it.
 */
export function sniffImage(bytes: Uint8Array): VisualSearchMime | null {
  const b = (i: number) => bytes[i] ?? -1;
  if (b(0) === 0xff && b(1) === 0xd8 && b(2) === 0xff) return 'image/jpeg';
  if (
    b(0) === 0x89 &&
    b(1) === 0x50 &&
    b(2) === 0x4e &&
    b(3) === 0x47 &&
    b(4) === 0x0d &&
    b(5) === 0x0a &&
    b(6) === 0x1a &&
    b(7) === 0x0a
  ) {
    return 'image/png';
  }
  const ascii = (from: number, to: number) => String.fromCharCode(...bytes.subarray(from, to));
  if (bytes.length >= 12 && ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'image/webp';
  return null;
}

/** An encoder's output is usable only when it has the promised length and only finite numbers. */
export function validVector(v: readonly number[], dimensions: number): boolean {
  return v.length === dimensions && v.every((x) => Number.isFinite(x));
}
