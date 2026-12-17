import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { computeFocus } from './focus';

/** SMC-04: a suggested crop starts from where the picture's detail is. */
async function spotAt(left: number, top: number): Promise<Buffer> {
  const spot = Buffer.from(
    '<svg width="60" height="60"><circle cx="30" cy="30" r="28" fill="#d02010"/><path d="M5 30h50M30 5v50" stroke="#fff" stroke-width="5"/></svg>',
  );
  return sharp({
    create: { width: 600, height: 300, channels: 3, background: { r: 226, g: 222, b: 212 } },
  })
    .composite([{ input: spot, left, top }])
    .png()
    .toBuffer();
}

describe('computeFocus', () => {
  it('follows the detail from one side of the picture to the other', async () => {
    const left = await computeFocus(await spotAt(40, 120));
    const right = await computeFocus(await spotAt(500, 120));
    expect(left.method).toBe('attention');
    expect(left.x + left.w / 2).toBeLessThan(0.4);
    expect(right.x + right.w / 2).toBeGreaterThan(0.6);
  });

  it('gives the same box for the same picture, inside the picture', async () => {
    const picture = await spotAt(540, 240);
    const a = await computeFocus(picture);
    expect(await computeFocus(picture)).toEqual(a);
    expect(a.x).toBeGreaterThanOrEqual(0);
    expect(a.y).toBeGreaterThanOrEqual(0);
    expect(a.x + a.w).toBeLessThanOrEqual(1.0001);
    expect(a.y + a.h).toBeLessThanOrEqual(1.0001);
  });

  it('answers for a picture with nothing in it, and for a single pixel', async () => {
    const plain = (width: number, height: number) =>
      sharp({ create: { width, height, channels: 3, background: { r: 9, g: 9, b: 9 } } })
        .png()
        .toBuffer();
    expect((await computeFocus(await plain(80, 40))).w).toBeGreaterThan(0);
    expect(await computeFocus(await plain(1, 1))).toMatchObject({ method: 'centre' });
  });
});
