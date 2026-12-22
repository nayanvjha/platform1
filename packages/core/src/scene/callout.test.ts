import { describe, expect, it } from 'vitest';
import {
  absoluteRect,
  applyOps,
  calloutOps,
  calloutTextOps,
  calloutWords,
  descendantsOf,
  inverseOps,
  sceneFrom,
  withCallouts,
  type SceneElement,
} from './index';

const el = (id: string, o: Partial<SceneElement> = {}): SceneElement => ({
  id,
  type: 'image',
  parent_id: null,
  z: 1,
  x: 0,
  y: 0,
  w: 200,
  h: 100,
  rotation: 0,
  props: {},
  locked: false,
  version: 1,
  ...o,
});
const page = el('page', { type: 'frame', w: 800, h: 600 });
const ids = () => {
  let n = 0;
  return () => `new${(n += 1)}`;
};
const add = (item: SceneElement, words = 'Prefer darker fabric') => {
  const before = sceneFrom([page, item]);
  const ops = calloutOps(before, item.id, words, ids(), 5, 'Sofa');
  return { before, ops, after: applyOps(before, ops) };
};

describe('a note with a line to an item', () => {
  it('is one group on the item page, with the line touching the item, and one undo takes it all', () => {
    const { before, ops, after } = add(el('sofa', { parent_id: 'page', x: 100, y: 100 }));
    expect(after.get('new1')).toMatchObject({ type: 'group', parent_id: 'page' });
    expect(descendantsOf(after, 'new1')).toHaveLength(2);
    const line = [...after.values()].find((e) => e.type === 'line')!;
    const p = line.props.points as number[];
    const at = absoluteRect(after, line.id)!;
    // The end of the line lies on the right edge of the sofa, half way down.
    expect([at.x + p[2]!, at.y + p[3]!]).toEqual([300, 150]);
    expect(applyOps(after, inverseOps(before, ops)).size).toBe(before.size);
  });

  it.each([
    ['left of an item at the right edge', { x: 590 }, (g: SceneElement) => g.x + g.w, 590],
    ['under an item as wide as its page', { x: 0, w: 800 }, (g: SceneElement) => g.y, 100],
  ])('goes %s', (_n, place, side, want) => {
    const { after } = add(el('sofa', { parent_id: 'page', ...place }));
    const g = after.get('new1')!;
    expect(side(g)).toBe(want);
    expect(g.x).toBeGreaterThanOrEqual(0);
    expect(g.x + g.w).toBeLessThanOrEqual(page.w);
  });

  it('keeps 140 letters, one line of words, and refuses nothing at all', () => {
    const { after } = add(el('sofa'), `  a\n${'b'.repeat(200)}`);
    expect(calloutWords(after, 'new1')!.props.text).toHaveLength(140);
    expect(add(el('sofa'), '   ').ops).toEqual([]);
  });

  it('goes with its item, unless it is locked; its words can be changed', () => {
    const { after } = add(el('sofa'));
    expect(withCallouts(after, ['sofa'])).toEqual(['sofa', 'new1']);
    const held = applyOps(after, [{ op: 'update', id: 'new1', fields: { locked: true } }]);
    expect(withCallouts(held, ['sofa'])).toEqual(['sofa']);
    const next = applyOps(after, calloutTextOps(after, 'new1', 'Oak instead'));
    expect(calloutWords(next, 'new1')!.props.text).toBe('Oak instead');
    expect(calloutTextOps(next, 'new1', 'Oak instead')).toEqual([]);
  });
});
