import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { buildPalette, deltaE, familyName, hexToLab, type ColourFamily } from './palette';

const families: ColourFamily[] = [
  { name: 'White', lab: hexToLab('#ffffff') },
  { name: 'Olive', lab: hexToLab('#6f7358') },
  { name: 'Terracotta red', lab: hexToLab('#b5543a') },
  { name: 'Blue', lab: hexToLab('#2f5d9e') },
];

describe('board palette (MB-3-T08)', () => {
  it('converts sRGB to CIELAB', () => {
    const [l, a, b] = hexToLab('#ffffff');
    expect(l).toBeCloseTo(100, 0);
    expect(Math.abs(a)).toBeLessThan(0.5);
    expect(Math.abs(b)).toBeLessThan(0.5);
    expect(deltaE(hexToLab('#000000'), hexToLab('#ffffff'))).toBeCloseTo(100, 0);
  });

  it('names a colour after the nearest family', () => {
    expect(familyName(hexToLab('#717559'), families)).toBe('Olive');
    expect(familyName(hexToLab('#fafafa'), families)).toBe('White');
    expect(familyName(hexToLab('#fafafa'), [])).toBe('Colour');
  });

  it('never calls a wood tone by a green name, and still names a real sage', () => {
    const seed: ColourFamily[] = [
      { name: 'Beige', lab: [83.5, 1.9, 16.0] },
      { name: 'Brown', lab: [35.8, 8.9, 22.2] },
      { name: 'Sage', lab: [69.6, -8.8, 18.6] },
    ];
    for (const wood of ['#ab9578', '#a88868'])
      expect(['Beige', 'Brown']).toContain(familyName(hexToLab(wood), seed));
    expect(familyName(hexToLab('#9caf88'), seed)).toBe('Sage');
    expect(familyName(hexToLab('#ab9578'), [seed[2]!])).toBe('Sage');
  });

  it('puts the owner swatches first, then image colours by total weight', () => {
    const palette = buildPalette({
      swatches: [{ hex: '#2f5d9e', name: 'Indigo wall' }],
      imageColours: [
        [
          { hex: '#b5543a', weight: 0.2 },
          { hex: '#ffffff', weight: 0.5 },
        ],
        [{ hex: '#b5543a', weight: 0.4 }],
      ],
      families,
      max: 8,
      mergeDistance: 12,
    });
    expect(palette).toEqual([
      { hex: '#2f5d9e', name: 'Indigo wall' },
      { hex: '#b5543a', name: 'Terracotta red' },
      { hex: '#ffffff', name: 'White' },
    ]);
  });

  it('merges near colours and keeps the heavier hex', () => {
    const palette = buildPalette({
      swatches: [],
      imageColours: [[{ hex: '#6f7358', weight: 0.1 }], [{ hex: '#717559', weight: 0.6 }]],
      families,
      max: 8,
      mergeDistance: 12,
    });
    expect(palette).toEqual([{ hex: '#717559', name: 'Olive' }]);
  });

  it('caps the strip and returns nothing for an empty board', () => {
    const many = Array.from({ length: 12 }, (_, i) => ({
      hex: `#${(i * 20).toString(16).padStart(2, '0')}${(255 - i * 20).toString(16).padStart(2, '0')}40`,
      weight: 1 - i / 20,
    }));
    expect(
      buildPalette({ swatches: [], imageColours: [many], families, max: 8, mergeDistance: 1 }),
    ).toHaveLength(8);
    expect(
      buildPalette({ swatches: [], imageColours: [], families, max: 8, mergeDistance: 12 }),
    ).toEqual([]);
  });

  it('ignores malformed and weightless colours', () => {
    expect(
      buildPalette({
        swatches: [{ hex: 'red', name: 'Red' }],
        imageColours: [
          [
            { hex: '#zzzzzz', weight: 1 },
            { hex: '#ffffff', weight: 0 },
          ],
        ],
        families,
        max: 8,
        mergeDistance: 12,
      }),
    ).toEqual([]);
  });

  // MB-05 AC-7 (FR-6): the B-02 strip for 20 boards, against the bytes this function gave before
  // MB-05 (boards/palette.ts has not changed since 6 Nov 2026, MB-05 landed on 19 Dec 2026).
  it('gives byte-identical strips for 20 fixture boards', () => {
    let seed = 7;
    const next = () => (seed = (seed * 48_271) % 2_147_483_647);
    const hex = () => `#${(next() % 0xffffff).toString(16).padStart(6, '0')}`;
    const strips = Array.from({ length: 20 }, (_, board) =>
      buildPalette({
        swatches: Array.from({ length: board % 4 }, (_, i) => ({ hex: hex(), name: `S${i}` })),
        imageColours: Array.from({ length: 1 + (board % 5) }, () =>
          Array.from({ length: 3 }, () => ({ hex: hex(), weight: (next() % 100) / 100 })),
        ),
        families,
        max: 8,
        mergeDistance: 12,
      }),
    );
    expect(strips.every((s) => s.length > 0)).toBe(true);
    expect(createHash('sha256').update(JSON.stringify(strips)).digest('hex')).toBe(
      '84b2e4672ee84df6f05f93e30178aafd29a4df3369bd76f4d5f4dbd50222412b',
    );
  });
});
