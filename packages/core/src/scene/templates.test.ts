import { describe, expect, it } from 'vitest';
import {
  ARTBOARD_PRESETS,
  artboard,
  artboardBox,
  pageOf,
  pageName,
  pageWords,
  type ArtboardPreset,
} from './artboard';
import { fillSlots, fitInside, rankTemplates, type FillSlot } from './templates';

describe('page sizes (SMC-02)', () => {
  it('a 25 x 20 cm page is its own size in PDF points', () => {
    const box = artboardBox(artboard('cm_25x20'));
    expect((box.w / 72) * 2.54).toBeCloseTo(25, 6);
    expect((box.h / 72) * 2.54).toBeCloseTo(20, 6);
  });

  it('A4 is the size the exporter already calls A4, either way up', () => {
    const up = artboardBox(artboard('a4'));
    expect([Math.round(up.w), Math.round(up.h)]).toEqual([595, 842]);
    const side = artboardBox(artboard('a4', true));
    expect([Math.round(side.w), Math.round(side.h)]).toEqual([842, 595]);
  });

  it('every named ratio is the ratio it says', () => {
    const ratio = (id: ArtboardPreset) =>
      ARTBOARD_PRESETS[id].width_mm / ARTBOARD_PRESETS[id].height_mm;
    expect(ratio('r16x9')).toBeCloseTo(16 / 9, 3);
    expect(ratio('r9x16')).toBeCloseTo(9 / 16, 3);
    expect(ratio('r4x5')).toBeCloseTo(4 / 5, 6);
    expect(ratio('r2x3')).toBeCloseTo(2 / 3, 6);
  });
});

describe('rankTemplates', () => {
  const templates = [
    { id: 'c', styles: ['japandi'], rooms: ['living'] },
    { id: 'b', styles: [], rooms: ['living', 'bedroom'] },
    { id: 'a', styles: [], rooms: [] },
    { id: 'd', styles: ['japandi', 'minimalist'], rooms: [] },
    { id: 'e', styles: [], rooms: ['living', 'bedroom'] },
  ];
  const board = { styles: ['japandi', 'minimalist'], rooms: ['living', 'bedroom'] };

  it('counts styles, then rooms, then the id, whatever order they arrive in', () => {
    const order = rankTemplates(board, templates).map((t) => t.id);
    expect(order).toEqual(['d', 'c', 'b', 'e', 'a']);
    expect(rankTemplates(board, [...templates].reverse()).map((t) => t.id)).toEqual(order);
  });

  it('says what matched', () => {
    expect(rankTemplates(board, [templates[0]!])).toEqual([
      { id: 'c', matched_styles: ['japandi'], matched_rooms: ['living'] },
    ]);
  });
});

describe('fillSlots', () => {
  const slot = (id: string, hint: FillSlot['hint'], order: number, empty = true): FillSlot => ({
    id,
    hint,
    order,
    empty,
  });

  it('puts items of a kind into slots of that kind, in slot order, once each', () => {
    const got = fillSlots(
      [
        slot('s3', 'image', 3),
        slot('s1', 'image', 1),
        slot('s2', 'product', 2),
        slot('s4', 'image', 4),
        slot('s5', 'colour_swatch', 5),
      ],
      [
        { id: 'photo-1', hint: 'image' },
        { id: 'sofa', hint: 'product' },
        { id: 'photo-2', hint: 'image' },
        { id: 'lamp', hint: 'product' },
      ],
    );
    expect(got).toEqual([
      { slot_id: 's1', item_id: 'photo-1' },
      { slot_id: 's2', item_id: 'sofa' },
      { slot_id: 's3', item_id: 'photo-2' },
    ]);
  });

  it('leaves a slot someone filled, and every text slot, alone', () => {
    expect(
      fillSlots(
        [slot('full', 'image', 1, false), slot('title', 'text', 2)],
        [
          { id: 'photo', hint: 'image' },
          { id: 'note', hint: 'text' },
        ],
      ),
    ).toEqual([]);
  });
});

describe('fitInside', () => {
  it('keeps the shape of the piece, whole and centred', () => {
    expect(fitInside({ w: 200, h: 100 }, { w: 400, h: 400 })).toEqual({
      x: 50,
      y: 0,
      w: 100,
      h: 100,
    });
    expect(fitInside({ w: 100, h: 200 }, { w: 50, h: 50 })).toEqual({
      x: 0,
      y: 50,
      w: 100,
      h: 100,
    });
  });
});

describe('the page a frame is', () => {
  const a4 = artboard('a4');
  const frame = { type: 'frame', ...artboardBox(a4), props: { artboard: a4 } };
  it('is its named page only while it still has that size', () => {
    expect(pageOf(frame)).toEqual(a4);
    expect(pageOf({ ...frame, w: frame.w + 1 })).toBeNull();
    expect(pageOf({ ...frame, h: frame.h - 1 })).toBeNull();
    expect(pageOf({ ...frame, props: {} })).toBeNull();
    expect(pageOf({ ...frame, type: 'shape' })).toBeNull();
  });
  it('is said in words', () => {
    expect(pageWords(a4)).toBe('A4 (210 x 297 mm)');
    expect(pageWords(artboard('a4', true))).toBe('A4 (297 x 210 mm)');
    // The lists use the shape's plain name; A3 has A4's shape but is not A4.
    expect(pageName(a4)).toBe('A4 portrait');
    expect(pageName(artboard('r9x16'))).toBe('9:16 for WhatsApp status');
    expect(pageName(artboard('a3'))).toBe('A3 (297 x 420 mm)');
    expect(pageWords({ preset: 'custom', width_mm: 300, height_mm: 120.04 })).toBe(
      'Custom (300 x 120 mm)',
    );
  });
});
