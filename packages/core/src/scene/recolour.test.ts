import { describe, expect, it } from 'vitest';
import { applyOps, sceneFrom, type SceneElement } from './index';
import { contrast, recolour } from './recolour';

/** MB-05 (AC-3, AC-4): what a recolour changes, and what it never does. */
const NAMED = { ink: '#1f1a17', white: '#ffffff', sage: '#6f7a5c', sand: '#efe7da' };
const JAPANDI = ['#e9dfcf', '#b9a184', '#9a6b4b', '#55604a', '#2c2a25'].map((hex) => ({
  hex,
  name: `Name ${hex}`,
}));
const el = (id: string, type: string, props: object, o: object = {}) =>
  ({
    id,
    type,
    parent_id: null,
    z: Number(id.replace(/\D/g, '')) || 1,
    x: 0,
    y: 0,
    w: 100,
    h: 100,
    rotation: 0,
    locked: false,
    props,
    ...o,
  }) as unknown as SceneElement;
const propsOf = (r: ReturnType<typeof recolour>, id: string) =>
  r.ops.find((o) => 'id' in o && o.id === id) as { fields: { props: Record<string, unknown> } };

describe('recolour', () => {
  it('changes shapes, plain swatches, the page and words, and nothing else', () => {
    const els = [
      el('p1', 'frame', { name: 'Page' }, { w: 500, h: 500 }),
      el('s2', 'shape', { shape: 'rectangle', fill: 'sage', stroke: 'ink' }, { parent_id: 'p1' }),
      el('w3', 'swatch', { name: 'Red', hex: '#aa3322' }),
      el('t4', 'text', { text: 'Calm' }, { parent_id: 'p1', x: 200, y: 200 }),
      el('i5', 'image', { file_id: 'f', made_with_ai: true }),
      el('d6', 'product', { name: 'Sofa' }),
      el('n7', 'sticky', { text: 'x', colour: 'sand' }),
      el('l8', 'line', { points: [0, 0, 1, 1], stroke: 'ink' }),
      el('f9', 'swatch', { name: 'Teak, matt', hex: '#aa3322', finish: { finish_id: 'x' } }),
      el('x10', 'shape', { shape: 'ellipse', fill: 'none' }),
    ];
    const r = recolour(els, JAPANDI, NAMED);
    expect(r.ops.map((o) => ('id' in o ? o.id : ''))).toEqual(['p1', 's2', 'w3', 't4']);
    expect(r).toMatchObject({ changed: 4, kept: 0 });
    expect(propsOf(r, 's2').fields.props).toEqual({
      shape: 'rectangle',
      fill: '#55604a',
      stroke: 'ink',
    });
    expect(propsOf(r, 'w3').fields.props).toEqual({
      name: 'Name #9a6b4b',
      family: 'Name #9a6b4b',
      hex: '#9a6b4b',
    });
  });

  it('keeps locked items, and what is inside a locked group, and counts them', () => {
    const els = [
      el('s1', 'shape', { fill: 'sage' }, { locked: true }),
      el('g2', 'group', {}, { locked: true }),
      el('s3', 'shape', { fill: 'sage' }, { parent_id: 'g2' }),
      el('s4', 'shape', { fill: 'sage' }),
    ];
    const r = recolour(els, JAPANDI, NAMED);
    expect(r).toMatchObject({ changed: 1, kept: 2 });
    expect(r.ops).toHaveLength(1);
  });

  it('words stay readable on the new colour behind them', () => {
    const els = [
      el('s1', 'shape', { fill: '#222222' }, { w: 300, h: 300 }),
      el('t2', 'text', { text: 'On dark', colour: '#fafafa' }, { x: 20, y: 20 }),
      // Its nearest palette colour is unreadable on the light page.
      el('t3', 'text', { text: 'On light', colour: '#c0a888' }, { x: 900, y: 900 }),
    ];
    const r = recolour(els, JAPANDI, NAMED);
    const dark = propsOf(r, 't2').fields.props.colour as string;
    expect(contrast(dark, '#2c2a25')).toBeGreaterThanOrEqual(4.5);
    expect(contrast(propsOf(r, 't3').fields.props.colour as string, '#ffffff')).toBeGreaterThan(
      4.5,
    );
    // Nothing in the palette can be read there: the words keep their colour.
    const pale = recolour(
      [el('t3', 'text', { text: 'x' })],
      [{ hex: '#eeeeee', name: 'A' }],
      NAMED,
    );
    expect(pale.ops).toEqual([]);
  });

  it('the same palette twice changes nothing the second time', () => {
    const one = el('s1', 'shape', { fill: 'sage' });
    const r = recolour([one], JAPANDI, NAMED);
    const next = { ...one, props: propsOf(r, 's1').fields.props };
    expect(recolour([next], JAPANDI, NAMED).ops).toEqual([]);
  });
});

describe('ten recolours of boards with locked items (MB-05 AC-4)', () => {
  /** Ten palettes of one light, one middle and one dark colour, none of them on a board already. */
  const PALETTES = Array.from({ length: 10 }, (_, i) =>
    [`#f${i}ece${i}`, `#a${i}8a7${i}`, `#2${i}1${i}2${i}`].map((hex) => ({ hex, name: hex })),
  );
  // Each kind that can take a colour, far apart so words are read against the plain page.
  const items = (tag: number, o: object) => [
    el(`s${tag}1`, 'shape', { fill: 'sage', stroke: 'ink' }, { x: tag * 1000, ...o }),
    el(`w${tag}2`, 'swatch', { name: 'Clay', hex: '#aa3322' }, { x: tag * 1000 + 200, ...o }),
    el(`t${tag}3`, 'text', { text: 'Calm' }, { x: tag * 1000 + 400, ...o }),
    el(`p${tag}4`, 'frame', { name: 'Page', fill: 'sand' }, { x: tag * 1000 + 600, ...o }),
  ];

  it.each(PALETTES.map((p, i) => [i + 1, p] as const))(
    'recolour %i leaves every locked item as it was',
    (_, palette) => {
      const locked = [
        ...items(1, { locked: true }),
        el('g9', 'group', {}, { locked: true, x: 5000 }),
        el('s10', 'shape', { fill: 'sage' }, { parent_id: 'g9' }),
      ];
      // The same items unlocked: proof each locked one had a colour to take.
      const free = items(2, {});
      const els = [...locked, ...free];
      const before = structuredClone(els);
      const r = recolour(els, palette, NAMED);
      const after = applyOps(sceneFrom(els), r.ops);
      for (const was of before.slice(0, locked.length)) expect(after.get(was.id)).toEqual(was);
      expect(r).toMatchObject({ changed: free.length, kept: 5 });
      for (const f of free) expect(after.get(f.id)!.props).not.toEqual(f.props);
    },
  );
});
