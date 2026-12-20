import { describe, expect, it } from 'vitest';
import { sniffImage, validVector } from './image-check';

/** PT-07: the photo's own first bytes decide its type; a vector must be the promised length. */
describe('sniffImage', () => {
  it('knows JPEG, PNG and WebP by their first bytes', () => {
    expect(sniffImage(Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 1]))).toBe('image/jpeg');
    expect(sniffImage(Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe(
      'image/png',
    );
    const webp = new TextEncoder().encode('RIFF\0\0\0\0WEBPVP8 ');
    expect(sniffImage(webp)).toBe('image/webp');
  });
  it('refuses anything else, including a short or text file', () => {
    expect(sniffImage(new TextEncoder().encode('<svg xmlns="x"></svg>'))).toBeNull();
    expect(sniffImage(Uint8Array.from([0xff, 0xd8]))).toBeNull();
    expect(sniffImage(new TextEncoder().encode('RIFF\0\0\0\0WAVE'))).toBeNull();
    expect(sniffImage(new Uint8Array())).toBeNull();
  });
});

describe('validVector', () => {
  it('needs the exact length and finite numbers only', () => {
    expect(validVector([0.1, 0.2], 2)).toBe(true);
    expect(validVector([0.1], 2)).toBe(false);
    expect(validVector([0.1, Number.NaN], 2)).toBe(false);
    expect(validVector([0.1, Number.POSITIVE_INFINITY], 2)).toBe(false);
  });
});
