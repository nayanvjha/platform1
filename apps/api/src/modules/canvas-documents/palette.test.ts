import { createHash } from 'node:crypto';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { dominantHex, measuredPalette, mergeColours } from './palette';

const solid = (r: number, g: number, b: number) =>
  sharp({ create: { width: 200, height: 120, channels: 3, background: { r, g, b } } })
    .png()
    .toBuffer();

describe('board brief palette (W2.02): colours measured by code', () => {
  it('gives a stable colour for a fixed picture', async () => {
    const a = await dominantHex(await solid(200, 120, 40));
    const b = await dominantHex(await solid(200, 120, 40));
    expect(a).toMatch(/^#[0-9a-f]{6}$/);
    expect(a).toBe(b);
  });

  it('tells two different pictures apart', async () => {
    const warm = await dominantHex(await solid(200, 120, 40));
    const cool = await dominantHex(await solid(30, 90, 160));
    expect(warm).not.toBe(cool);
  });

  it('answers null for bytes that are not a picture', async () => {
    expect(await dominantHex(Buffer.from('not a picture'))).toBeNull();
  });
});

/** MB-05: a picture's palette, up to five colours by weight, near colours merged (delta E 8). */
const halves = async (
  a: [number, number, number],
  b: [number, number, number],
  leftShare = 0.5,
) => {
  const w = 200;
  const left = Math.round(w * leftShare);
  return sharp({
    create: { width: w, height: 100, channels: 3, background: { r: b[0], g: b[1], b: b[2] } },
  })
    .composite([
      {
        input: await sharp({
          create: {
            width: left,
            height: 100,
            channels: 3,
            background: { r: a[0], g: a[1], b: a[2] },
          },
        })
          .png()
          .toBuffer(),
        left: 0,
        top: 0,
      },
    ])
    .png()
    .toBuffer();
};

describe('extracted palette (MB-05)', () => {
  it('finds both colours of a two-colour picture, heavier first', async () => {
    const p = (await measuredPalette(await halves([125, 93, 46], [240, 234, 214], 0.7)))!;
    expect(p).toHaveLength(2);
    expect(p[0]!.weight).toBeGreaterThan(p[1]!.weight);
    expect(p[0]!.hex).toMatch(/^#7[a-f0-9][5-6][a-f0-9][2-3][a-f0-9]$/);
    expect(p.reduce((s, c) => s + c.weight, 0)).toBeCloseTo(1, 2);
  });

  it('merges colours closer than delta E 8 and keeps at most five', () => {
    expect(
      mergeColours([
        { hex: '#7d5d2e', weight: 0.5 },
        { hex: '#7e5e2f', weight: 0.1 },
        { hex: '#f0ead6', weight: 0.4 },
      ]).map((c) => c.hex),
    ).toEqual(['#7d5d2e', '#f0ead6']);
    const many = ['#000000', '#ff0000', '#00ff00', '#0000ff', '#ffff00', '#00ffff', '#ffffff'].map(
      (hex, i) => ({ hex, weight: 1 / (i + 1) }),
    );
    expect(mergeColours(many)).toHaveLength(5);
  });

  // MB-05 AC-1: seven bands of clearly different colour, in five different pictures.
  it.each([0, 1, 2, 3, 4])(
    'returns exactly 5 colours, the same three times (picture %i)',
    async (n) => {
      const bands = ['#c0392b', '#27ae60', '#2980b9', '#f1c40f', '#8e44ad', '#111111', '#f5f5f5'];
      const picture = await sharp({
        create: { width: 700, height: 200, channels: 3, background: '#111111' },
      })
        .composite(
          bands.map((_, i) => ({
            input: {
              create: { width: 100, height: 200, channels: 3, background: bands[(i + n) % 7]! },
            },
            left: i * 100,
            top: 0,
          })),
        )
        .png()
        .toBuffer();
      const hashes = [];
      for (let repeat = 0; repeat < 3; repeat += 1) {
        const p = (await measuredPalette(picture))!;
        expect(p).toHaveLength(5);
        hashes.push(createHash('sha256').update(JSON.stringify(p)).digest('hex'));
      }
      expect(new Set(hashes).size).toBe(1);
    },
  );

  it('answers null for bytes that are not a picture', async () => {
    expect(await measuredPalette(Buffer.from('nope'))).toBeNull();
  });
});
