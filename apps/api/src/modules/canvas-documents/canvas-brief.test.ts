import { CANVAS_PROPS, CanvasStartBrief } from '@tatva/contracts';
import { describe, expect, it } from 'vitest';
import { briefElements, briefLabel, briefPalette } from './canvas-brief';

/** MB-02: a starting brief becomes one removable label and a swatch row, valid canvas elements. */
let n = 0;
const id = () => `e${n++}`;

describe('starting brief', () => {
  it('labels room and look, and adds the style swatches', () => {
    const els = briefElements({ room: 'living', style: 'japandi' }, id);
    expect(els[0]).toMatchObject({ type: 'text', props: { text: 'Living room, Japandi' } });
    const swatches = els.filter((e) => e.type === 'swatch');
    expect(swatches.length).toBeGreaterThanOrEqual(3);
    expect(swatches.every((s) => s.y > els[0]!.y && !s.locked)).toBe(true);
    for (const e of els) expect(CANVAS_PROPS[e.type].safeParse(e.props).success).toBe(true);
  });

  it('uses the chosen colours over the style, at most six, no repeats', () => {
    expect(briefPalette({ style: 'japandi', palette: ['#AABBCC', '#aabbcc', '#112233'] })).toEqual([
      '#aabbcc',
      '#112233',
    ]);
    expect(
      briefPalette({
        palette: Array(9)
          .fill(0)
          .map((_, i) => `#00000${i}`),
      }),
    ).toHaveLength(6);
  });

  it('writes nothing for an empty brief, and a room alone is only a label', () => {
    expect(briefElements({}, id)).toEqual([]);
    expect(briefLabel({ room: 'pooja' })).toBe('Pooja room');
    expect(briefElements({ room: 'pooja' }, id).map((e) => e.type)).toEqual(['text']);
  });

  it('refuses an unknown look', () => {
    expect(CanvasStartBrief.safeParse({ style: 'vaporwave' }).success).toBe(false);
  });

  it('puts the label and colours on a page of the chosen shape, inside its edges', () => {
    for (const page_size of ['4_3', 'a4', '9_16'] as const) {
      const [page, ...on] = briefElements({ room: 'pooja', style: 'japandi', page_size }, id);
      expect(page).toMatchObject({
        type: 'frame',
        props: { brief: { room: 'pooja', style: 'japandi' } },
      });
      expect(page!.w > page!.h).toBe(page_size === '4_3');
      expect(on.length).toBeGreaterThan(3);
      for (const e of on) {
        expect(e.parent_id).toBe(page!.id);
        expect(e.x + e.w).toBeLessThanOrEqual(page!.w);
      }
      for (const e of [page!, ...on])
        expect(CANVAS_PROPS[e.type].safeParse(e.props).success).toBe(true);
    }
    expect(briefElements({ page_size: 'a4' }, id).map((e) => e.type)).toEqual(['frame']);
  });
});
