import { scene } from '@tatva/core';
import {
  boxOps,
  dropOps,
  grabbed,
  hitStack,
  itemName,
  lineUpOps,
  nextHit,
  pileOf,
  spreadOps,
  stackOps,
  stepLabel,
  twisted,
} from './arrange';

/** MB-04: the Arrange and Layers sheets and the fingers, as pure functions. */
const el = (id: string, z: number, o: Partial<scene.SceneElement> = {}): scene.SceneElement => ({
  id,
  type: 'shape',
  parent_id: null,
  z,
  x: 0,
  y: 0,
  w: 100,
  h: 100,
  rotation: 0,
  props: {},
  locked: false,
  version: 1,
  ...o,
});
const pile = (sc: scene.Scene) => scene.childrenOf(sc, null).map((e) => e.id);
const abcd = scene.sceneFrom([el('a', 0), el('b', 1), el('c', 2), el('d', 3)]);

describe('the pile', () => {
  it.each([
    ['front', ['a', 'b'], 'cdab'],
    ['back', ['c', 'd'], 'cdab'],
    ['forward', ['a', 'b'], 'cabd'],
    ['backward', ['c', 'd'], 'acdb'],
    ['forward', ['c', 'd'], 'abcd'],
    ['back', ['a'], 'abcd'],
  ] as const)('%s keeps the order of the chosen %j', (to, ids, after) => {
    expect(pile(scene.applyOps(abcd, stackOps(abcd, ids, to))).join('')).toBe(after);
  });

  it('a dropped layer lands where it was let go, and never past an end', () => {
    const drop = (id: string, by: number) =>
      pileOf(scene.applyOps(abcd, dropOps(abcd, id, by)), 'a')
        .map((e) => e.id)
        .join('');
    expect(drop('d', 0)).toBe('dcba');
    expect(drop('d', 1)).toBe('cdba');
    expect(drop('a', -2)).toBe('dacb');
    expect(drop('a', -99)).toBe('adcb');
    expect(drop('d', 99)).toBe('cbad');
  });

  it('numbers the pile again when two neighbours leave no room between them', () => {
    const tight = scene.sceneFrom([el('a', 0), el('b', 1), el('c', 1 + 1e-10)]);
    expect(pile(scene.applyOps(tight, dropOps(tight, 'a', -1))).join('')).toBe('bac');
  });
});

describe('lining up', () => {
  const page = scene.sceneFrom([
    el('p', 0, { type: 'frame', x: 1000, w: 600, h: 400 }),
    el('i', 1, { parent_id: 'p', x: 10, y: 10 }),
    el('out', 2, { x: 1300, y: 50 }),
    el('stuck', 3, { x: 5, locked: true }),
  ]);
  it('one item lines up on its page', () => {
    expect(lineUpOps(page, ['i'], 'centre')).toEqual([
      { op: 'update', id: 'i', fields: { x: 250 } },
    ]);
    expect(lineUpOps(page, ['i'], 'bottom')).toEqual([
      { op: 'update', id: 'i', fields: { y: 300 } },
    ]);
    expect(lineUpOps(page, ['out'], 'left')).toEqual([]);
  });
  it('two items line up by where they are drawn, not by their numbers', () => {
    expect(lineUpOps(page, ['i', 'out'], 'left')).toEqual([
      { op: 'update', id: 'out', fields: { x: 1010 } },
    ]);
  });
  it('locked items stay, and three are needed to spread', () => {
    expect(lineUpOps(page, ['stuck', 'out'], 'left')).toEqual([]);
    const row = scene.sceneFrom([
      el('a', 0, { x: 0 }),
      el('b', 1, { x: 110, w: 50 }),
      el('c', 2, { x: 350 }),
    ]);
    expect(spreadOps(row, ['a', 'b'], 'x')).toEqual([]);
    expect(spreadOps(row, ['a', 'b', 'c'], 'x')).toEqual([
      { op: 'update', id: 'b', fields: { x: 200 } },
    ]);
  });
});

describe('typed numbers', () => {
  const typed = { x: '0', y: '0', w: '120', h: '100', rotation: '0' };
  it('become one change with only what differs', () => {
    expect(boxOps(el('a', 0), typed)).toEqual([{ op: 'update', id: 'a', fields: { w: 120 } }]);
    expect(boxOps(el('a', 0), { ...typed, w: '100' })).toEqual([]);
    expect(boxOps(el('a', 0), { ...typed, w: '100', rotation: '270' })).toEqual([
      { op: 'update', id: 'a', fields: { rotation: -90 } },
    ]);
  });
  it.each([{ w: '' }, { h: '3' }, { x: 'left' }, { y: '9999999' }])('refuses %j', (bad) => {
    expect(boxOps(el('a', 0), { ...typed, ...bad })).toBeNull();
  });
});

describe('two fingers', () => {
  it('resize about the middle and turn in steps of 15 degrees', () => {
    const e = el('a', 0, { x: 100, y: 100 });
    expect(twisted(e, 2, 41)).toEqual({ x: 50, y: 50, w: 200, h: 200, rotation: 45 });
    expect(twisted({ ...e, rotation: 7 }, 1, 5).rotation).toBe(7);
    expect(twisted({ ...e, rotation: 170 }, 1, 20).rotation).toBe(-165);
    expect(twisted(e, 0.001, 0)).toMatchObject({ w: 8, h: 8 });
  });
});

describe('what a finger touches', () => {
  const sc = scene.sceneFrom([
    el('page', 0, { type: 'frame', w: 500, h: 500 }),
    el('low', 1, { parent_id: 'page' }),
    el('high', 2, { parent_id: 'page' }),
    el('gone', 3, { parent_id: 'page', hidden: true }),
    el('bolted', 4, { x: 600, locked: true }),
  ]);
  it('a second tap on the same spot reaches what lies beneath, then starts again', () => {
    const stack = hitStack(sc, { x: 10, y: 10 });
    expect(stack).toEqual(['high', 'low', 'page']);
    expect(nextHit(stack, undefined)).toBe('high');
    expect(nextHit(stack, 'high')).toBe('low');
    expect(nextHit(stack, 'page')).toBe('high');
    expect(nextHit([], 'high')).toBeNull();
  });
  it('a drag takes the chosen item first, then the top one; empty page and locked items never', () => {
    const p = { x: 10, y: 10 };
    expect(grabbed(sc, p, [])).toEqual(['high']);
    expect(grabbed(sc, p, ['low'])).toEqual(['low']);
    expect(grabbed(sc, { x: 300, y: 300 }, [])).toEqual([]);
    expect(grabbed(sc, { x: 300, y: 300 }, ['page'])).toEqual(['page']);
    expect(grabbed(sc, { x: 650, y: 10 }, ['bolted'])).toEqual([]);
  });
});

describe('what undo is called', () => {
  const sofa = el('s', 0, {
    type: 'image',
    props: { source: { kind: 'upload', id: 'x', title: 'Sofa photo' } },
  });
  const sc = scene.sceneFrom([sofa, el('n', 1, { type: 'sticky', props: { text: 'Too\ncold' } })]);
  const step = (ops: scene.SceneOp[]) => ({ undo: scene.inverseOps(sc, ops), redo: ops });
  it.each([
    [[{ op: 'update', id: 's', fields: { x: 4, y: 5 } }], 'Moved Sofa photo'],
    [[{ op: 'update', id: 's', fields: { w: 4, x: 5 } }], 'Resized Sofa photo'],
    [[{ op: 'update', id: 'n', fields: { locked: true } }], 'Locked Too cold'],
    [[{ op: 'reorder', id: 's', z: 4 }], 'Reordered Sofa photo'],
    [
      [
        { op: 'update', id: 's', fields: { x: 4 } },
        { op: 'update', id: 'n', fields: { x: 4 } },
      ],
      'Moved 2 items',
    ],
  ] as [scene.SceneOp[], string][])('%j', (ops, label) => {
    expect(stepLabel(step(ops), sc)).toBe(label);
  });
  it('names an item that is no longer there, and a group once', () => {
    const gone = step([{ op: 'delete', id: 's' }]);
    expect(stepLabel(gone, scene.applyOps(sc, gone.redo))).toBe('Deleted Sofa photo');
    const { version: _v, ...group } = el('g', 5, { type: 'group', props: { name: 'Swatches' } });
    const { version: _w, ...kid } = el('k', 6, { parent_id: 'g' });
    expect(
      stepLabel(
        step([
          { op: 'create', element: group },
          { op: 'create', element: kid },
        ]),
        sc,
      ),
    ).toBe('Added Swatches');
  });
  it('never calls an item by a code word', () => {
    expect(itemName(el('a', 0, { type: 'plan_snapshot' }))).toBe('Plan');
    expect(itemName(el('a', 0, { type: 'image', props: { made_with_ai: true } }))).toBe(
      'Tatva AI picture',
    );
  });
  it('a photo place on a page is taken like any item, and the page around it is not', () => {
    const page = scene.sceneFrom([
      el('page', 0, { type: 'frame', w: 500, h: 500 }),
      el('place', 1, { type: 'frame', parent_id: 'page', x: 50, y: 50 }),
    ]);
    expect(grabbed(page, { x: 60, y: 60 }, [])).toEqual(['place']);
    expect(grabbed(page, { x: 300, y: 300 }, [])).toEqual([]);
  });
});
