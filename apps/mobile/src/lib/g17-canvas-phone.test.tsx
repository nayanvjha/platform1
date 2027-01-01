import { PAGE, scene } from '@tatva/core';
import { render, screen, waitFor } from '@testing-library/react-native';
import { BoardCanvasSwitch } from '@/components/canvas/BoardCanvasSwitch';
import { StyleSheet } from 'react-native';
import { ScenePage, SceneView, spoken } from '@/components/canvas/SceneView';
import {
  alignOps,
  beginSave,
  change,
  conflicted,
  distributeOps,
  fromServer,
  redo,
  retryDelay,
  saved,
  saveFailed,
  serverFilled,
  undo,
} from './canvas/doc';
import {
  clampZoom,
  fitRect,
  hitTest,
  isHidden,
  snapAngle,
  toCanvas,
  zoomAt,
} from './canvas/viewport';
import { EDGE_GUARD, HANDLE_TARGET, TAP_SLOP } from './editor/gestures';

/**
 * G-17: the phone canvas. The save machine (debounce, retry ladder, conflict), undo and redo from the
 * shared reducers, viewport maths and hit testing, align and distribute, the renderer's z order and
 * frame clipping, and a migrated A4 board keeping every item where it was (fixture comparison).
 */
const el = (id: string, o: Partial<scene.SceneElement> = {}) => ({
  id,
  type: 'shape' as const,
  parent_id: null,
  z: 1,
  x: 0,
  y: 0,
  w: 100,
  h: 100,
  rotation: 0,
  props: { shape: 'rectangle', fill: 'sage' },
  locked: false,
  version: 1,
  file_id: null,
  ...o,
});

describe('save machine and history', () => {
  it('a change queues ops; a save carries them; failures retry 2, 5, 15 s then "Saved on this phone"; undo and redo', () => {
    let s = change(fromServer(3, [el('a')]), [{ op: 'update', id: 'a', fields: { x: 40 } }]);
    expect(s.status).toBe('unsaved');
    const { state, batch } = beginSave(s);
    expect(batch).toEqual({ base_version: 3, ops: [{ op: 'update', id: 'a', fields: { x: 40 } }] });
    s = saved(state, 4);
    expect(s).toMatchObject({ version: 4, status: 'saved' });
    s = undo(s);
    expect(s.scene.get('a')!.x).toBe(0);
    s = redo(s);
    expect(s.scene.get('a')!.x).toBe(40);
    const delays: (number | null)[] = [];
    for (let i = 0; i < 4; i++) {
      s = saveFailed(beginSave(s).state);
      delays.push(retryDelay(s));
    }
    expect(delays).toEqual([2000, 5000, 15000, null]);
    expect(s.status).toBe('offline');
    expect(conflicted(s).status).toBe('conflict');
  });

  it('unsaved ops kept on the phone go back on top of the server copy', () => {
    const s = fromServer(5, [el('a')], [{ op: 'update', id: 'a', fields: { y: 9 } }]);
    expect(s.scene.get('a')!.y).toBe(9);
    expect(s.status).toBe('unsaved');
  });

  it('a change made while the server fills a template keeps its version, so a clash is seen', () => {
    const place = (kind: 'empty' | 'full') =>
      el('p1', { type: 'frame', props: kind === 'empty' ? { placeholder: 'image' } : {} });
    const result = { version: 5, elements: [{ ...place('full'), version: 5 }] };
    const open = fromServer(4, [place('empty'), el('mine')]);
    expect(serverFilled(open, ['p1'], result).version).toBe(5);
    const edited = change(open, [{ op: 'update', id: 'mine', fields: { x: 9 } }]);
    const after = serverFilled(edited, ['p1'], result);
    expect(after.version).toBe(4);
    expect(after.scene.get('mine')!.x).toBe(9);
    expect(serverFilled(beginSave(edited).state, ['p1'], result).version).toBe(4);
  });

  it('aligns left and top, centres, and spreads three or more evenly; locked items stay', () => {
    const s = fromServer(1, [
      el('a', { x: 10, y: 50 }),
      el('b', { x: 40, y: 20 }),
      el('c', { x: 200, y: 5, locked: true }),
      el('d', { x: 100 }),
    ]);
    expect(alignOps(s, ['a', 'b'], 'left')).toEqual([{ op: 'update', id: 'b', fields: { x: 10 } }]);
    expect(alignOps(s, ['a', 'b', 'c'], 'top')).toEqual([
      { op: 'update', id: 'a', fields: { y: 20 } },
    ]);
    expect(distributeOps(s, ['a', 'b', 'd'])).toEqual([
      { op: 'update', id: 'b', fields: { x: 55 } },
    ]);
  });
});

describe('viewport and gesture rules', () => {
  it('maps screen to canvas, zooms about a point, fits, clamps 5 to 800 per cent, snaps 15 degrees', () => {
    const v = { x: 10, y: 20, scale: 2 };
    expect(toCanvas(v, 30, 40)).toEqual({ x: 10, y: 10 });
    const z = zoomAt(v, 2, 30, 40);
    expect(toCanvas(z, 30, 40)).toEqual({ x: 10, y: 10 });
    expect(clampZoom(100)).toBe(8);
    expect(clampZoom(0)).toBe(0.05);
    expect(fitRect({ x: 0, y: 0, w: 100, h: 100 }, 248, 248).scale).toBe(2);
    expect(snapAngle(22)).toBe(15);
    expect([TAP_SLOP, EDGE_GUARD, HANDLE_TARGET]).toEqual([4, 24, 44]);
  });

  it('hits the top-most item, and a child of a group selects the group', () => {
    const sc = scene.sceneFrom([
      el('back', { z: 1 }),
      el('front', { z: 2, x: 50 }),
      el('g', { type: 'group', z: 3, x: 300, props: {} }),
      el('kid', { parent_id: 'g', x: 0 }),
    ]);
    expect(hitTest(sc, { x: 60, y: 10 })).toBe('front');
    expect(hitTest(sc, { x: 10, y: 10 })).toBe('back');
    expect(hitTest(sc, { x: 310, y: 10 })).toBe('g');
    expect(hitTest(sc, { x: 900, y: 900 })).toBeNull();
  });

  it('G-17 gap: never hits a hidden layer or anything inside a hidden group', () => {
    const sc = scene.sceneFrom([
      el('back', { z: 1 }),
      el('front', { z: 2, hidden: true }),
      el('g', { type: 'group', z: 3, x: 300, props: {}, hidden: true }),
      el('kid', { parent_id: 'g', x: 0 }),
    ]);
    expect(hitTest(sc, { x: 10, y: 10 })).toBe('back');
    expect(hitTest(sc, { x: 310, y: 10 })).toBeNull();
    expect(isHidden(sc, 'kid')).toBe(true);
    expect(isHidden(sc, 'back')).toBe(false);
  });
});

describe('renderer', () => {
  it('moving one item on a page draws that item again, not the others on the page', () => {
    // The angle is read only while an item is drawn, so reading it counts the drawings.
    const drawn: string[] = [];
    const counted = (id: string, o: Partial<scene.SceneElement>) =>
      Object.defineProperty(el(id, o), 'rotation', { get: () => (drawn.push(id), 0) });
    const still = counted('still', { parent_id: 'page', z: 1 });
    const board = (moving: ReturnType<typeof el>) =>
      new Map([el('page', { type: 'frame', w: 300, h: 300 }), still, moving].map((e) => [e.id, e]));
    const same = {
      docId: 'd',
      files: new Map(),
      selected: [],
      visible: new Set<string>(),
      declared: new Map(),
    };
    render(<SceneView {...same} sc={board(counted('moving', { parent_id: 'page', z: 2 }))} />);
    expect(new Set(drawn)).toEqual(new Set(['still', 'moving']));
    drawn.length = 0;
    screen.rerender(
      <SceneView {...same} sc={board(counted('moving', { parent_id: 'page', z: 2, x: 40 }))} />,
    );
    expect(new Set(drawn)).toEqual(new Set(['moving']));
  });

  it('keeps every item inside the box behind the page, where a screen reader finds it, and in its place', () => {
    const at = { x: 30, y: -40, scale: 0.5 };
    render(
      <ScenePage
        testID="page"
        at={at}
        docId="d"
        sc={scene.sceneFrom([
          el('left', { x: -900, y: -700 }),
          el('far', { x: 9000, y: 8000 }),
          el('frame', { type: 'frame', w: 300, h: 300 }),
          el('kid', { parent_id: 'frame', x: 12, y: 8 }),
        ])}
        files={new Map()}
        selected={[]}
        visible={new Set<string>()}
        declared={new Map()}
      />,
    );
    const flat = (id: string) =>
      StyleSheet.flatten(screen.getByTestId(id).props.style as object) as Record<string, number> & {
        transformOrigin: number[];
      };
    const box = flat('page');
    const seen = (id: string) => {
      const e = flat(id);
      expect(e.left).toBeGreaterThanOrEqual(0);
      expect(e.left! + e.width!).toBeLessThanOrEqual(box.width!);
      expect(e.top).toBeGreaterThanOrEqual(0);
      expect(e.top! + e.height!).toBeLessThanOrEqual(box.height!);
      // Zoom works from the fixed point, so this is where the item is on the screen.
      const [ox, oy] = box.transformOrigin as [number, number];
      return [
        box.left! + ox + at.x + (e.left! - ox) * at.scale,
        box.top! + oy + at.y + (e.top! - oy) * at.scale,
      ];
    };
    expect(seen('el-left')).toEqual([30 - 450, -40 - 350]);
    expect(seen('el-far')).toEqual([30 + 4500, -40 + 4000]);
    // What is on a page stays placed from the page's own corner.
    expect([flat('el-kid').left, flat('el-kid').top]).toEqual([12, 8]);
  });

  it('an item says everything drawn in it, since its words are not read by themselves', () => {
    const note = 'Ask the carpenter whether the shutters can open fully beside the fridge';
    const say = (type: string, props: Record<string, unknown>) =>
      spoken(el('a', { type: type as never, props }), 'Page');
    expect(say('image', { name: 'Living room', credit: 'Kavya Malhotra' })).toBe(
      'Image, Living room, by Kavya Malhotra, in frame Page',
    );
    expect(say('sticky', { text: note })).toBe(`Note, ${note}, in frame Page`);
    expect(say('product', { name: 'Cane chair', size_line: '68 x 72 x 78 cm' })).toBe(
      'Product, Cane chair, 68 x 72 x 78 cm, in frame Page',
    );
    expect(say('swatch', { hex: '#F2EDE4', family: 'White' })).toBe(
      'Colour, #F2EDE4, White, in frame Page',
    );
    expect(say('image', { made_with_ai: true, generated: { copied_reference: true } })).toContain(
      'Too close to one of your reference pictures',
    );
  });

  it('words on the page keep their size at large text, so none run out of their piece', () => {
    render(
      <SceneView
        docId="d"
        sc={scene.sceneFrom([
          el('note', { type: 'sticky', z: 1, props: { text: 'Oak, matte' } }),
          el('line', { type: 'text', z: 2, props: { text: 'Colour palette' } }),
          el('tone', { type: 'swatch', z: 3, props: { hex: '#F2EDE4', name: 'Warm Linen' } }),
        ])}
        files={new Map()}
        selected={[]}
        visible={new Set()}
        declared={new Map()}
      />,
    );
    for (const words of ['Oak, matte', 'Colour palette', 'Warm Linen'])
      expect(screen.getByText(words).props.maxFontSizeMultiplier).toBe(1);
  });

  it('draws siblings in z order, frames clip their children, and Tatva AI pictures keep their mark', () => {
    const sc = scene.sceneFrom([
      el('top', { z: 5 }),
      el('frame', { type: 'frame', z: 1, w: 300, h: 300, props: { name: 'Room' } }),
      el('pic', { type: 'image', parent_id: 'frame', z: 1, props: { made_with_ai: true } }),
      el('bottom', { z: 0 }),
    ]);
    render(
      <SceneView
        docId="d"
        sc={sc}
        files={new Map()}
        selected={[]}
        visible={new Set()}
        declared={new Map()}
      />,
    );
    const ids = screen.UNSAFE_root.findAll(
      (n) =>
        typeof n.props.testID === 'string' &&
        n.props.testID.startsWith('el-') &&
        typeof n.type === 'string',
    ).map((n) => n.props.testID as string);
    expect(ids.filter((i) => ['el-bottom', 'el-frame', 'el-top'].includes(i))).toEqual([
      'el-bottom',
      'el-frame',
      'el-top',
    ]);
    const frame = screen.getByTestId('el-frame');
    expect(frame.props.style).toEqual(
      expect.arrayContaining([expect.objectContaining({ overflow: 'hidden' })]),
    );
    expect(screen.getByText('Made with Tatva AI')).toBeTruthy();
    // W1.01: the level words travel with the mark.
    expect(screen.getByText('Level 1: Visual idea only')).toBeTruthy();
    expect(
      screen.getByLabelText(
        'Image, Made with Tatva AI, Level 1: Visual idea only, Tatva AI concept, not measured, in frame Room',
      ),
    ).toBeTruthy();
    // AI-12 FR-2: and so does the one label.
    expect(screen.getByText('Tatva AI concept, not measured')).toBeTruthy();
  });
});

describe('SMC-07: pictures whose own file says AI was used', () => {
  const sc = scene.sceneFrom([
    el('said', { type: 'image', z: 1, props: {} }),
    el('quiet', { type: 'image', z: 2, props: {} }),
    el('ours', { type: 'image', z: 3, props: { made_with_ai: true } }),
  ]);
  const files = new Map([
    ['said', 'f1'],
    ['quiet', 'f2'],
    ['ours', 'f3'],
  ]);

  it('marks only the picture that said so, on the picture and for a screen reader', () => {
    render(
      <SceneView
        docId="d"
        sc={sc}
        files={files}
        selected={[]}
        visible={new Set()}
        declared={
          new Map([
            ['f1', 'other_tool'],
            ['f3', 'other_tool'],
          ])
        }
      />,
    );
    expect(screen.getAllByText('Made with AI by another tool')).toHaveLength(1);
    expect(screen.getByTestId('el-said').props.accessibilityLabel).toBe(
      'Image, Made with AI by another tool',
    );
    expect(screen.getByTestId('el-quiet').props.accessibilityLabel).toBe('Image');
    // A Tatva AI picture keeps its own mark.
    expect(screen.getAllByText('Made with Tatva AI')).toHaveLength(1);
  });
});

describe('a migrated A4 board (fixture comparison)', () => {
  it('opens as one A4 frame with every item in the same place and size', () => {
    const placements = [
      {
        id: 'p1',
        kind: 'item' as const,
        item_id: 'i1',
        x: 20,
        y: 30,
        w: 200,
        h: 150,
        crop: null,
        keep_proportions: true,
        caption: false,
      },
      {
        id: 'p2',
        kind: 'label' as const,
        text: 'Our kitchen',
        font: 'display',
        size: 'l',
        colour: 'ink',
        align: 'left',
        caption: false,
        x: 20,
        y: 400,
        w: 300,
        h: 40,
      },
      {
        id: 'p3',
        kind: 'item' as const,
        item_id: 'i2',
        x: 400,
        y: 100,
        w: 160,
        h: 220,
        crop: null,
        keep_proportions: true,
        caption: false,
      },
    ];
    let n = 0;
    const { elements, skipped } = scene.boardToElements(
      PAGE.landscape,
      placements,
      new Map([
        ['i1', { kind: 'image' as const, file_id: 'f1' }],
        ['i2', { kind: 'product' as const, file_id: 'f2', product_id: 'pr' }],
      ]),
      () => `e${++n}`,
    );
    expect(skipped).toEqual([]);
    const frame = elements.find((e) => e.type === 'frame')!;
    expect(frame).toMatchObject({ x: 0, y: 0, w: PAGE.landscape.w, h: PAGE.landscape.h });
    for (const p of placements) {
      const e = elements.find((x) => x.parent_id === frame.id && x.x === p.x && x.y === p.y);
      expect(e).toMatchObject({ w: p.w, h: p.h });
    }
  });
});

const mockEditor = jest.fn((_p: { boardId: string }) => null);
const mockCanvas = jest.fn((_p: { id: string }) => null);
let mockFlags: Record<string, boolean> = {};
let mockForBoard: () => Promise<string | null> = () => Promise.resolve(null);
jest.mock('@/components/editor/BoardEditorScreen', () => ({
  BoardEditorScreen: (p: { boardId: string }) => mockEditor(p),
}));
jest.mock('@/components/canvas/CanvasScreen', () => ({
  CanvasScreen: (p: { id: string }) => mockCanvas(p),
}));
jest.mock('@/lib/features', () => ({
  useFeatures: () => mockFlags,
  featureOn: (f: Record<string, boolean>, k: string) => !!f[k],
}));
jest.mock('@/lib/canvas/api', () => ({ canvasForBoard: () => mockForBoard() }));

describe('board opens the canvas only with the flag on and a canvas made', () => {
  beforeEach(() => jest.clearAllMocks());
  it('flag off: the A4 editor as before', () => {
    mockFlags = {};
    render(<BoardCanvasSwitch boardId="b" />);
    expect(mockEditor).toHaveBeenCalledWith({ boardId: 'b' });
    expect(mockCanvas).not.toHaveBeenCalled();
  });
  it('flag on and a canvas exists: the canvas; none yet: the A4 editor', async () => {
    mockFlags = { canvas_phone: true };
    mockForBoard = () => Promise.resolve('doc1');
    render(<BoardCanvasSwitch boardId="b" />);
    await waitFor(() => expect(mockCanvas).toHaveBeenCalledWith({ id: 'doc1' }));
    expect(mockEditor).not.toHaveBeenCalled();
    mockForBoard = () => Promise.resolve(null);
    render(<BoardCanvasSwitch boardId="c" />);
    await waitFor(() => expect(mockEditor).toHaveBeenCalledWith({ boardId: 'c' }));
  });
});
