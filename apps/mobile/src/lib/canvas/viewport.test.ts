import type { scene } from '@tatva/core';
import { draggedBy, handleAt, handleSpots, type View } from './viewport';

const v: View = { x: 10, y: 20, scale: 0.5 };
const r = { x: 100, y: 100, w: 400, h: 300 };
const el = (over: Partial<scene.SceneElement> = {}) =>
  ({ id: 'a', type: 'note', rotation: 0, ...r, ...over }) as scene.SceneElement;

describe('canvas handles', () => {
  const spots = handleSpots(v, r, 32);

  it('finds the handle under a finger, and nothing in the middle of the item', () => {
    expect(spots.resize).toEqual({ x: 260, y: 220 });
    expect(handleAt(v, r, { x: 270, y: 210 }, 32, 44)).toBe('resize');
    expect(handleAt(v, r, spots.rotate, 32, 44)).toBe('rotate');
    expect(handleAt(v, r, { x: 160, y: 145 }, 32, 44)).toBeNull();
  });

  it('leaves the middle of a small item for moving it; its corner still resizes', () => {
    const small = { ...r, w: 80, h: 80 }; // 40 by 40 on the screen, corner at 100, 110
    expect(handleAt(v, small, { x: 80, y: 90 }, 32, 44)).toBeNull();
    expect(handleAt(v, small, { x: 95, y: 105 }, 32, 44)).toBe('resize');
    expect(handleAt(v, small, { x: 115, y: 125 }, 32, 44)).toBe('resize');
  });

  it('resizes by the corner; a picture keeps its proportions', () => {
    const to = { x: spots.resize.x + 50, y: spots.resize.y };
    expect(draggedBy('resize', el(), r, v, spots.resize, to)).toEqual({ w: 500, h: 300 });
    expect(draggedBy('resize', el({ type: 'image' }), r, v, spots.resize, to)).toEqual({
      w: 500,
      h: 375,
    });
  });

  it('turns with the finger round the middle, in steps of 15 degrees', () => {
    const mid = { x: 160, y: 145 };
    const right = { x: mid.x + 107, y: mid.y };
    expect(draggedBy('rotate', el(), r, v, spots.rotate, right)).toEqual({ rotation: 90 });
    const under = { x: mid.x + 2, y: mid.y + 100 };
    expect(draggedBy('rotate', el({ rotation: 90 }), r, v, spots.rotate, under)).toEqual({
      rotation: -90,
    });
  });
});
