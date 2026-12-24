import { scene } from '@tatva/core';
import { gapOnScreen, guideOnScreen, smartSnap, SNAP_TOLERANCE_PT } from './canvas/smart-guides';

/**
 * MB-04 FR-3: moving items snap to the edges and centres of the items beside them and of their page
 * within 6 screen points at the current zoom, with the lines to draw; off, the finger's travel only.
 */
const el = (id: string, x: number, y: number, w: number, h: number, o: object = {}) => ({
  id,
  type: 'shape' as const,
  parent_id: null as string | null,
  z: 1,
  x,
  y,
  w,
  h,
  rotation: 0,
  props: {},
  locked: false,
  version: 1,
  ...o,
});
const sc = (...els: ReturnType<typeof el>[]) => scene.sceneFrom(els) as scene.Scene;

describe('smartSnap', () => {
  const board = sc(el('a', 0, 0, 100, 100), el('b', 300, 0, 100, 100));

  it('snaps a left edge onto a neighbour edge within the tolerance and draws the line', () => {
    // b moved left by 197: its left edge lands at 103, 3 points from a's right edge at 100.
    const s = smartSnap(board, ['b'], -197, 40, 1);
    expect(s.dx).toBe(-200);
    expect(s.guides).toContainEqual(expect.objectContaining({ axis: 'x', at: 100 }));
  });

  // MB-04 AC-5: ten trials from every side within 6 points; 7 points away never snaps.
  it.each([-6, -5, -4, -2, -1, 1, 2, 4, 5, 6])(
    'snaps an edge %i points from its neighbour (trial)',
    (away) => {
      const s = smartSnap(board, ['b'], away - 200, 40, 1);
      expect(s.dx).toBe(-200);
      expect(s.guides).toContainEqual(expect.objectContaining({ axis: 'x', at: 100 }));
      expect(smartSnap(board, ['b'], (away < 0 ? -7 : 7) - 200, 40, 1).dx).toBe(
        (away < 0 ? -7 : 7) - 200,
      );
    },
  );

  it('snaps centres too, and nothing beyond the tolerance', () => {
    const near = smartSnap(board, ['b'], 0, 4, 1);
    expect(near.dy).toBe(0);
    expect(near.guides.some((g) => g.axis === 'y')).toBe(true);
    const far = smartSnap(board, ['b'], 0, SNAP_TOLERANCE_PT + 15, 1);
    expect(far.dy).toBe(SNAP_TOLERANCE_PT + 15);
    expect(far.guides).toEqual([]);
  });

  it('the tolerance is in screen points: zoomed out, it reaches further on the page', () => {
    expect(smartSnap(board, ['b'], 0, 10, 0.5).dy).toBe(0);
    expect(smartSnap(board, ['b'], 0, 10, 2).dy).toBe(10);
  });

  it('off, or with nothing beside it, is the finger travel only', () => {
    expect(smartSnap(board, ['b'], -197, 3, 1, false)).toEqual({
      dx: -197,
      dy: 3,
      guides: [],
      spacing: null,
      gaps: [],
    });
    expect(smartSnap(sc(el('a', 0, 0, 10, 10)), ['a'], 3, 3, 1).guides).toEqual([]);
  });

  it('snaps to the page centre for an item inside a page', () => {
    const page = sc(
      el('p', 0, 0, 600, 800, { type: 'frame' }),
      el('i', 100, 100, 100, 100, { parent_id: 'p', z: 2 }),
    );
    // i's centre at 150 + 147 = 297 is 3 from the page centre at 300.
    const s = smartSnap(page, ['i'], 147, 0, 1);
    expect(s.dx).toBe(150);
    expect(s.guides).toContainEqual(expect.objectContaining({ axis: 'x', at: 300 }));
  });

  it('settles at equal gaps between, after and before two others, and shows both gaps', () => {
    const three = (x: number) =>
      sc(el('a', 0, 0, 100, 60), el('b', 300, 0, 100, 60), el('m', x, 7, 80, 40));
    const between = smartSnap(three(156), ['m'], 0, 40, 1);
    expect(between.dx).toBe(4);
    expect(between.gaps.map((g) => [g.from, g.to])).toEqual([
      [100, 160],
      [240, 300],
    ]);
    expect(between.spacing).toBe(60);
    const after = smartSnap(three(597), ['m'], 0, 40, 1);
    expect(after.dx).toBe(3);
    expect(after.spacing).toBe(200);
    expect(smartSnap(three(-283), ['m'], 0, 40, 1).dx).toBe(3);
    // Seven points away is not near; and items in another row do not count.
    expect(smartSnap(three(153), ['m'], 0, 40, 1).gaps).toEqual([]);
    expect(smartSnap(three(156), ['m'], 0, 500, 1).gaps).toEqual([]);
  });

  it('never moves an item further than the tolerance', () => {
    const wall = sc(
      el('a', 0, 0, 100, 60),
      el('b', 300, 0, 100, 60),
      el('c', 520, 90, 70, 60),
      el('m', 0, 0, 80, 40),
    );
    for (let x = -120; x < 700; x += 7)
      for (let y = -90; y < 200; y += 11) {
        const s = smartSnap(wall, ['m'], x, y, 1);
        expect(Math.abs(s.dx - x)).toBeLessThanOrEqual(SNAP_TOLERANCE_PT);
        expect(Math.abs(s.dy - y)).toBeLessThanOrEqual(SNAP_TOLERANCE_PT);
      }
  });

  it('hidden items are not targets', () => {
    const hidden = sc(el('a', 0, 0, 100, 100, { hidden: true }), el('b', 300, 0, 100, 100));
    expect(smartSnap(hidden, ['b'], -197, 40, 1).dx).toBe(-197);
  });

  it('draws a gap as a bar between the two items', () => {
    const v = { x: 10, y: 20, scale: 2 };
    const g = { from: 100, to: 160, across: 30 };
    expect(gapOnScreen({ axis: 'x', ...g }, v)).toEqual({
      left: 210,
      top: 76,
      width: 120,
      height: 8,
    });
    expect(gapOnScreen({ axis: 'y', ...g }, v)).toEqual({
      left: 66,
      top: 220,
      width: 8,
      height: 120,
    });
  });

  it('places a guide on screen through the view', () => {
    expect(
      guideOnScreen({ axis: 'x', at: 100, from: 0, to: 50 }, { x: 10, y: 20, scale: 2 }),
    ).toEqual({ left: 210, top: 20, width: 1, height: 100 });
  });
});
