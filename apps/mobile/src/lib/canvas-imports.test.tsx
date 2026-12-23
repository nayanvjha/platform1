import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { scene } from '@tatva/core';
import { AddSheet } from '@/components/canvas/AddSheet';
import { IMPORT_WORDS as W } from '@/components/canvas/editing-copy';
import { canvasDocsApi } from './canvas/api';
import {
  addTabs,
  clusterPositions,
  importBody,
  importsApi,
  layOut,
  MULTI_MAX,
  leftBeside,
  newPlace,
  spaceAt,
} from './canvas/imports';

/**
 * MB-03: the phone's Add sheet. Tabs follow the switches, a tap adds one at the middle of the view,
 * a long press picks several (at most 12) laid out in a three-column cluster, camera refusal says
 * how to allow it.
 */
jest.mock('@/lib/session/store', () => ({ sessionStore: { get: () => Promise.resolve('token') } }));
const placed = { version: 2, merged: false, elements: [] };
const DOC = '11111111-1111-4111-8111-111111111111';
const cand = (n: number, o: object = {}) => ({
  source: 'board_item' as const,
  id: `00000000-0000-4000-8000-00000000000${n}`,
  title: `Idea ${n}`,
  file_id: null,
  hex: null,
  credit: null,
  made_with_ai: false,
  ...o,
});

describe('imports logic', () => {
  it('tabs: Saved and Products need the interior tools; Project needs a project', () => {
    expect(addTabs(false, false).map((t) => t.label)).toEqual(['My photos']);
    expect(addTabs(true, true).map((t) => t.label)).toEqual([
      'Saved',
      'Products',
      'My photos',
      'Project',
    ]);
  });

  it('lays out up to 12 in three columns around the centre', () => {
    const spots = clusterPositions(5, { x: 1000, y: 1000 });
    expect(new Set(spots.map((s) => s.x)).size).toBe(3);
    expect(new Set(spots.map((s) => s.y)).size).toBe(2);
    expect(clusterPositions(20, { x: 0, y: 0 })).toHaveLength(MULTI_MAX);
  });

  it('maps each candidate to its import, and offers no plan here', () => {
    expect(importBody(cand(1), { x: 1, y: 2 })).toEqual({
      source: 'board_item',
      item_id: cand(1).id,
      x: 1,
      y: 2,
    });
    expect(importBody(cand(2, { source: 'plan' }), { x: 0, y: 0 })).toBeNull();
  });
});

describe('laying out what was added', () => {
  const PAGE_ID = 'page';
  const box = (id: string, o: Partial<scene.SceneElement> = {}): scene.SceneElement => ({
    id,
    type: 'image',
    parent_id: null,
    z: 1,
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
  // The page stands away from the corner, so page places and board places are not the same numbers.
  const page = box(PAGE_ID, {
    type: 'frame',
    x: 1000,
    y: 200,
    w: 540,
    h: 960,
    props: { artboard: { preset: 'phone' } },
  });
  const board = (...els: scene.SceneElement[]) => new Map(els.map((e) => [e.id, e]));
  const pic = (id: string, w: number, h: number) => ({ id, type: 'image', x: 0, y: 0, w, h });
  type Box = { x: number; y: number; w: number; h: number };
  const inside = (b: Box) => b.x >= 0 && b.y >= 0 && b.x + b.w <= 540 && b.y + b.h <= 960;
  const apart = (a: Box, b: Box) => !scene.intersects(a, b);

  it('two wide pictures go side by side inside a 9:16 page, in shape', () => {
    // The middle of the view is near the page's corner, as it was on the phone.
    const s = spaceAt(board(page), { x: 1520, y: 1100 });
    expect(s.parent_id).toBe(PAGE_ID);
    const [a, b] = layOut([pic('a', 800, 600), pic('b', 800, 600)], s);
    expect(a!.y).toBe(b!.y);
    expect(apart(a!, b!)).toBe(true);
    expect([a!, b!].every(inside)).toBe(true);
    expect(a!.w / a!.h).toBeCloseTo(800 / 600, 1);
  });

  it.each([1, 2, 3, 5, 12])('%i mixed pictures never overlap or leave the page', (n) => {
    const added = Array.from({ length: n }, (_, i) =>
      pic(String(i), i % 2 ? 900 : 500, i % 3 ? 700 : 1400),
    );
    const out = layOut(added, spaceAt(board(page), { x: 1270, y: 680 }));
    expect(out).toHaveLength(n);
    expect(out.every(inside)).toBe(true);
    out.forEach((a, i) => out.slice(i + 1).forEach((b) => expect(apart(a, b)).toBe(true)));
  });

  it('things added one after another do not pile up, on a page or an open moodboard', () => {
    for (const start of [[page], []]) {
      const at = { x: 1270, y: 680 };
      const sc = board(...start);
      for (const id of ['a', 'b', 'c']) {
        const s = spaceAt(sc, at);
        const [spot] = layOut([{ ...pic(id, 240, 240), type: 'product' }], s);
        for (const t of s.taken) expect(apart(spot!, t)).toBe(true);
        sc.set(id, box(id, { ...spot, parent_id: s.parent_id }));
      }
    }
  });

  it('keeps clear of what an older board left lying over its page', () => {
    const loose = box('loose', { x: 1150, y: 560, w: 240, h: 240 });
    const s = spaceAt(board(page, loose), { x: 1270, y: 680 });
    expect(s.taken).toContainEqual({ x: 150, y: 360, w: 240, h: 240 });
  });

  it('one more thing goes beside a full page, and over a background it stays on the page', () => {
    const at = { x: 1270, y: 680 };
    const cover = (id: string, y: number, h: number) =>
      box(id, { parent_id: PAGE_ID, y, w: 540, h });
    const full = board(page, cover('top', 0, 480), cover('foot', 480, 480));
    const beside = newPlace(full, spaceAt(full, at), 240, 120);
    expect(beside).toMatchObject({ parent_id: null, beside: true });
    expect(beside.x).toBeGreaterThanOrEqual(1540);
    // The next one does not land on the first.
    full.set('first', box('first', { x: beside.x, y: beside.y, w: 240, h: 120 }));
    const next = newPlace(full, spaceAt(full, at), 240, 120);
    expect(apart({ ...next, w: 240, h: 120 }, { ...beside, w: 240, h: 120 })).toBe(true);
    const ground = board(page, cover('photo', 0, 960));
    expect(newPlace(ground, spaceAt(ground, at), 240, 120)).toMatchObject({
      parent_id: PAGE_ID,
      beside: false,
    });
    const said = (x: number) =>
      leftBeside(
        [{ version: 2, merged: false, elements: [box('n', { x, y: 300 })] as never }],
        full,
      );
    expect([said(beside.x), said(1100)]).toEqual([1, 0]);
  });

  it('uses the page under the view, else the only page, else the open moodboard', () => {
    const second = { ...page, id: 'second', x: 2000 };
    const drawn = box('drawn', { type: 'frame', w: 900, h: 900 });
    expect(spaceAt(board(page, second), { x: 2100, y: 300 }).parent_id).toBe('second');
    expect(spaceAt(board(page, second), { x: 9000, y: 0 }).parent_id).toBeNull();
    expect(spaceAt(board(page), { x: 9000, y: 0 }).parent_id).toBe(PAGE_ID);
    expect(spaceAt(board(drawn), { x: 50, y: 50 }).parent_id).toBeNull();
  });
});

describe('AddSheet', () => {
  const add = jest.spyOn(importsApi, 'add');
  beforeEach(() => {
    jest.spyOn(importsApi, 'candidates').mockResolvedValue({
      tab: 'boards',
      data: [cand(1), cand(2), cand(3, { made_with_ai: true })],
    });
    add.mockReset().mockResolvedValue(placed);
  });
  const show = (props: Partial<Parameters<typeof AddSheet>[0]> = {}) => {
    const onAdded = jest.fn();
    const metrics = {
      frame: { x: 0, y: 0, width: 390, height: 844 },
      insets: { top: 0, left: 0, right: 0, bottom: 0 },
    };
    render(
      <SafeAreaProvider initialMetrics={metrics}>
        <AddSheet
          visible
          onClose={() => undefined}
          docId={DOC}
          interior
          inProject={false}
          centre={{ x: 500, y: 500 }}
          sc={new Map()}
          offline={false}
          onAdded={onAdded}
          onCamera={() => Promise.resolve()}
          {...props}
        />
      </SafeAreaProvider>,
    );
    return onAdded;
  };

  it('a tap adds one at the middle of the view', async () => {
    const onAdded = show();
    fireEvent.press(await screen.findByTestId(`canvas-add-${cand(1).id}`));
    await waitFor(() => expect(onAdded).toHaveBeenCalledWith([placed], 1));
    expect(add.mock.calls[0]!.slice(0, 2)).toEqual([
      DOC,
      { source: 'board_item', item_id: cand(1).id, x: 390, y: 390 },
    ]);
  });

  it('press and hold picks several, then Add 2 adds both as a cluster', async () => {
    const onAdded = show();
    fireEvent(await screen.findByTestId(`canvas-add-${cand(1).id}`), 'longPress');
    fireEvent.press(screen.getByTestId(`canvas-add-${cand(2).id}`));
    fireEvent.press(screen.getByText(W.addMany(2)));
    await waitFor(() => expect(onAdded).toHaveBeenCalledWith([placed, placed], 2));
    const [a, b] = add.mock.calls.map((c) => c[1] as { x: number; y: number });
    expect(a!.y).toBe(b!.y);
    expect(b!.x).toBeGreaterThan(a!.x);
  });

  it('asks for each small picture with the sign-in, as a list (Android drops it from anything else)', async () => {
    const file = '22222222-2222-4222-8222-222222222222';
    jest
      .spyOn(importsApi, 'candidates')
      .mockResolvedValue({ tab: 'boards', data: [cand(1, { file_id: file })] });
    show();
    const { source } = (await screen.findByTestId(`canvas-thumb-${cand(1).id}`)).props as {
      source: { uri: string; headers: object }[];
    };
    expect(Array.isArray(source)).toBe(true);
    expect(source[0]!.uri).toContain(`/import-candidates/board_item/${cand(1).id}/thumb`);
    expect(source[0]!.headers).toEqual({ Authorization: 'Bearer token' });
  });

  it('moves the added pictures side by side; they stay where they landed if that fails', async () => {
    const at = (id: string) => ({
      ...placed,
      elements: [{ id, type: 'image', parent_id: null, x: 0, y: 0, w: 800, h: 600 }],
    });
    const ops = jest.spyOn(canvasDocsApi, 'ops');
    const pick = async () => {
      add.mockResolvedValueOnce(at('a') as never).mockResolvedValueOnce(at('b') as never);
      const onAdded = show({
        sc: new Map([
          [
            'p',
            {
              ...at('p').elements[0]!,
              type: 'frame',
              w: 540,
              h: 960,
              z: 1,
              props: { artboard: {} },
            } as never,
          ],
        ]),
      });
      fireEvent(await screen.findByTestId(`canvas-add-${cand(1).id}`), 'longPress');
      fireEvent.press(screen.getByTestId(`canvas-add-${cand(2).id}`));
      fireEvent.press(screen.getByText(W.addMany(2)));
      await waitFor(() => expect(onAdded).toHaveBeenCalled());
      return (
        onAdded.mock.calls as unknown as [{ version: number; elements: { id: string }[] }[]][]
      )[0]![0];
    };
    ops.mockImplementationOnce((_d, _v, o) =>
      Promise.resolve({
        version: 3,
        merged: false,
        elements: o.map((x) => ({
          ...at('id' in x ? x.id : '').elements[0],
          ...('fields' in x ? x.fields : {}),
        })),
      } as never),
    );
    const good = await pick();
    expect(ops.mock.calls[0]!.slice(0, 2)).toEqual([DOC, 2]);
    // Part of the page, so Present, a link and a file show them.
    expect(
      ops.mock.calls[0]![2].map((o) => ('fields' in o ? o.fields.parent_id : undefined)),
    ).toEqual(['p', 'p']);
    // One for each picture: the message says how many were added.
    expect(good.map((r) => r.version)).toEqual([3, 3]);
    expect(good.map((r) => r.elements[0]!.id)).toEqual(['a', 'b']);
    screen.unmount();
    ops.mockRejectedValueOnce(new Error('TEST'));
    expect(await pick()).toHaveLength(2);
  });

  it('names Tatva AI pictures, and a refused camera says how to allow it', async () => {
    show({ onCamera: () => Promise.resolve('denied' as const) });
    expect(await screen.findByLabelText('Idea 3, made with Tatva AI')).toBeTruthy();
    fireEvent.press(screen.getByTestId('canvas-add-camera'));
    expect(await screen.findByText(W.cameraDenied)).toBeTruthy();
  });

  it('offline: nothing can be added', async () => {
    const onAdded = show({ offline: true });
    expect(screen.getByText(W.offline)).toBeTruthy();
    fireEvent.press(await screen.findByTestId(`canvas-add-${cand(1).id}`));
    expect(add).not.toHaveBeenCalled();
    expect(onAdded).not.toHaveBeenCalled();
  });
});
