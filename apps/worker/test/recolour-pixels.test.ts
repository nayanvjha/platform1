import { randomBytes, randomUUID } from 'node:crypto';
import { scene } from '@tatva/core';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';

/**
 * MB-05 AC-3: "Recolour this board" changes 0 photograph pixels. Ten boards are drawn with the
 * export's own `canvasSvg`, turned into pixels, recoloured with the shared `recolour`, drawn again
 * and compared inside every photograph's box. TEST FIXTURES: the pictures are random noise.
 */

const NAMED = {
  ink: '#1e1d1a',
  muted: '#6b665e',
  accent: '#7d5d2e',
  sage: '#8a9a7b',
  clay: '#b5704f',
  sand: '#d8c7a3',
  sky: '#8fb3c9',
  rose: '#c98f96',
  white: '#ffffff',
};
const palette = { ...NAMED, paper: '#f9f6ee', badgeBg: '#1e1d1a', badgeFg: '#ffffff' };
const HUES = ['#264653', '#2a9d8f', '#e9c46a', '#f4a261', '#e76f51', '#5f0f40', '#0f4c5c'];
const SIZE = { x: 0, y: 0, w: 640, h: 480 };

type El = Parameters<typeof scene.canvasSvg>[0][number];
const el = (type: El['type'], box: [number, number, number, number], props: object, z: number) =>
  ({
    id: randomUUID(),
    type,
    parent_id: null,
    z,
    x: box[0],
    y: box[1],
    w: box[2],
    h: box[3],
    rotation: 0,
    locked: false,
    version: 1,
    props,
  }) as unknown as El;

async function board(n: number) {
  const images = new Map<string, string>();
  const photo = async (box: [number, number, number, number], z: number) => {
    const fid = randomUUID();
    const png = await sharp(randomBytes(64 * 64 * 3), {
      raw: { width: 64, height: 64, channels: 3 },
    })
      .png()
      .toBuffer();
    images.set(fid, `data:image/png;base64,${png.toString('base64')}`);
    return el('image', box, { file_id: fid }, z);
  };
  const photos = [
    await photo([20 + n * 4, 20, 260, 180], 2),
    await photo([340, 60 + n * 3, 240, 200], 3),
  ];
  const others = [
    // One shape lies under the first photograph: its new colour must not show through.
    el('shape', [0, 0, 320, 240], { shape: 'rect', fill: 'sage', stroke: 'ink' }, 1),
    el('shape', [40, 300, 160, 120], { shape: 'ellipse', fill: 'clay', stroke: 'ink' }, 4),
    el('swatch', [240, 320, 96, 96], { hex: '#d8c7a3', name: 'Sand' }, 5),
    el('text', [380, 340, 220, 60], { text: `Board ${n}`, colour: 'ink', size: 24 }, 6),
  ];
  return { els: [...others, ...photos], photos, images };
}

const pixels = async (els: El[], images: Map<string, string>) =>
  sharp(Buffer.from(scene.canvasSvg(els, SIZE, { scale: 1, images, palette })))
    .removeAlpha()
    .raw()
    .toBuffer();

/** The bytes inside one box of an RGB picture 640 wide. */
const crop = (buf: Buffer, e: El) => {
  const rows: Buffer[] = [];
  for (let y = e.y; y < e.y + e.h; y++)
    rows.push(buf.subarray((y * SIZE.w + e.x) * 3, (y * SIZE.w + e.x + e.w) * 3));
  return Buffer.concat(rows);
};

describe('MB-05 AC-3: recolour leaves every photograph pixel as it was', () => {
  it.each(Array.from({ length: 10 }, (_, i) => i))(
    'board %i: 0 photograph pixels changed',
    async (n) => {
      const { els, photos, images } = await board(n);
      const chosen = [0, 1, 2].map((k) => ({
        hex: HUES[(n + k) % HUES.length]!,
        name: `Colour ${k}`,
      }));
      const plan = scene.recolour(els, chosen, NAMED);
      expect(plan.changed).toBeGreaterThanOrEqual(3);
      const after = [...scene.applyOps(scene.sceneFrom(els), plan.ops).values()] as El[];
      const [was, now] = [await pixels(els, images), await pixels(after, images)];
      // The recolour did show somewhere, so the comparison is of two different drawings.
      expect(now.equals(was)).toBe(false);
      for (const p of photos) expect(crop(now, p).equals(crop(was, p))).toBe(true);
    },
  );
});
