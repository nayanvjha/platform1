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
});
