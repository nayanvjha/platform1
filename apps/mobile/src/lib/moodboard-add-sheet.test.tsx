import type { CanvasElement, CanvasImportList } from '@tatva/contracts';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import { State } from 'react-native-gesture-handler';
import { fireGestureHandler, getByGestureTestId } from 'react-native-gesture-handler/jest-utils';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { CanvasScreen } from '@/components/canvas/CanvasScreen';
import { IMPORT_WORDS as W } from '@/components/canvas/editing-copy';
import { ToastProvider } from '@/components/Overlays';
import { importsApi } from './canvas/imports';

/**
 * MB-03 in the phone editor: what is added is chosen and can be taken back at once, several together
 * are one step, the list can be searched, retried and looked at offline, and Layers says when the
 * place something came from has been deleted.
 */
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
let mockOn: string[] = [];
let mockOffline = false;
const mockFn = () => jest.fn<Promise<unknown>, unknown[]>();
const mockApi = { read: mockFn(), threads: mockFn(), versions: mockFn(), ops: mockFn() };
jest.mock('@/lib/canvas/api', () => ({
  canvasDocsApi: new Proxy(
    {},
    {
      get:
        (_t, k: keyof typeof mockApi) =>
        (...a: unknown[]) =>
          mockApi[k](...a) as unknown,
    },
  ),
}));
jest.mock('@/lib/session/store', () => ({ sessionStore: { get: () => Promise.resolve('token') } }));
const mockPick = jest.fn<Promise<unknown>, unknown[]>();
jest.mock('@/lib/upload', () => ({
  pickImage: (...a: unknown[]) => mockPick(...a),
  uploadFile: jest.fn(),
}));
let mockPlaced: ((r: unknown) => void) | null = null;
const mockSend = jest.fn<Promise<void>, unknown[]>();
jest.mock('@/lib/canvas/uploads', () => ({
  useCanvasUploads: (_id: string, _on: boolean, placed: (r: unknown) => void) => {
    mockPlaced = placed;
    return {
      stuck: 0,
      gone: false,
      sending: false,
      add: mockSend,
      retry: jest.fn(),
      remove: jest.fn(),
    };
  },
}));
// The suggestions have tests of their own; here only that the sheet opens them.
const mockAssist = jest.fn<null, [{ visible: boolean }]>(() => null);
jest.mock('@/components/canvas/board/AssistBoard', () => ({
  AssistBoard: (p: { visible: boolean }) => mockAssist(p),
}));
let mockIds = 0;
jest.mock('expo-crypto', () => ({ randomUUID: () => `key-${++mockIds}` }));
jest.mock('@/lib/canvas/store', () => ({
  readKeptDoc: () => Promise.resolve(null),
  writeKeptDoc: jest.fn(),
  dropKeptDoc: jest.fn(),
}));
const mockCache = new Map<string, unknown>();
jest.mock('@/lib/offline-cache', () => ({
  ...jest.requireActual<object>('@/lib/offline-cache'),
  readCache: (k: string) =>
    Promise.resolve(mockCache.has(k) ? { value: mockCache.get(k), savedAt: '' } : null),
  writeCache: (k: string, v: unknown) => void mockCache.set(k, v),
}));
jest.mock('@/lib/features', () => ({
  ...jest.requireActual<object>('@/lib/features'),
  useFeatures: () => ({}),
  featureOn: (_f: unknown, name: string) => mockOn.includes(name),
}));
jest.mock('@/lib/connection', () => ({
  ...jest.requireActual<object>('@/lib/connection'),
  useIsOffline: () => mockOffline,
}));
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn(), back: jest.fn() },
  useLocalSearchParams: () => ({}),
  useFocusEffect: () => undefined,
}));

const picture = (n: number, o: Partial<CanvasElement> = {}): CanvasElement => ({
  id: id(n),
  type: 'image',
  parent_id: null,
  z: n,
  x: 0,
  y: 0,
  w: 100,
  h: 100,
  rotation: 0,
  locked: false,
  version: 1,
  file_id: id(500 + n),
  props: {
    file_id: id(500 + n),
    credit: 'Meera Iyer',
    credit_locked: true,
    source: { kind: 'board_item', id: id(700 + n), title: `Idea ${n}` },
  },
  ...o,
});
const cand = (n: number, o: object = {}) => ({
  source: 'board_item' as const,
  id: id(700 + n),
  title: `Idea ${n}`,
  file_id: id(500 + n),
  hex: null,
  credit: 'Meera Iyer',
  made_with_ai: false,
  ...o,
});
const list = (...data: ReturnType<typeof cand>[]): CanvasImportList => ({ tab: 'boards', data });
const candidates = jest.spyOn(importsApi, 'candidates');
const add = jest.spyOn(importsApi, 'add');

const open = async (elements: CanvasElement[] = [], notices: object[] = []) => {
  mockApi.read.mockResolvedValue({
    document: { id: id(99), title: 'Our home', version: 4, role: 'owner', project_id: null },
    elements,
    notices,
  });
  render(
    <SafeAreaProvider
      initialMetrics={{
        frame: { x: 0, y: 0, width: 390, height: 844 },
        insets: { top: 47, left: 0, right: 0, bottom: 34 },
      }}
    >
      <ToastProvider>
        <CanvasScreen id={id(99)} />
      </ToastProvider>
    </SafeAreaProvider>,
  );
  await screen.findByText('Our home');
  fireEvent(screen.getByTestId('canvas-area'), 'layout', {
    nativeEvent: { layout: { width: 390, height: 390, x: 0, y: 0 } },
  });
};
const openAdd = async () => {
  fireEvent.press(screen.getAllByLabelText('Add')[0]!);
  await screen.findByTestId('canvas-add-sheet');
};
const sentOps = async () => {
  // What was added is first moved into its place; the deletes are what Undo sends.
  const deletes = () =>
    mockApi.ops.mock.calls
      .flatMap((c) => c[2] as Record<string, unknown>[])
      .filter((o) => o.op === 'delete');
  await waitFor(() => expect(deletes()).not.toHaveLength(0), { timeout: 4000 });
  return deletes();
};

beforeEach(() => {
  mockOn = [
    'canvas_phone',
    'smc_phone_boards',
    'smc_canvas_edit',
    'canvas_interior_tools',
    'mvx_moodboard_editing',
    'mvx_moodboard_imports',
  ];
  mockOffline = false;
  mockCache.clear();
  Object.values(mockApi).forEach((f) => f.mockReset());
  mockApi.threads.mockResolvedValue({ data: [] });
  mockApi.versions.mockResolvedValue({ data: [] });
  mockApi.ops.mockResolvedValue({ version: 9, merged: false, elements: [] });
  mockPick.mockReset();
  mockSend.mockReset().mockResolvedValue(undefined);
  candidates.mockReset().mockResolvedValue(list(cand(1), cand(2), cand(3)));
  let n = 0;
  add
    .mockReset()
    .mockImplementation(() =>
      Promise.resolve({ version: 5 + n, merged: false, elements: [picture(++n)] }),
    );
});

it('a tap adds one, chosen, with an Undo that takes it off again', async () => {
  await open();
  await openAdd();
  fireEvent.press(await screen.findByLabelText('Idea 1, saved from Meera Iyer'));
  expect(await screen.findByText(W.added(1))).toBeTruthy();
  expect(screen.getByTestId('canvas-chosen')).toBeTruthy();
  // The page was not read again as a new one: earlier steps are still there to undo.
  expect(screen.queryByTestId('canvas-add-sheet')).toBeNull();
  fireEvent.press(screen.getByText('Undo'));
  expect(await sentOps()).toEqual([expect.objectContaining({ op: 'delete', id: id(1) })]);
  expect(screen.queryByTestId('canvas-chosen')).toBeNull();
});

it('MB-08 FR-1: no "Suggest with Tatva AI" in the sheet while its switch is off', async () => {
  await open([picture(1)]);
  await openAdd();
  expect(screen.queryByTestId('canvas-add-suggest')).toBeNull();
});

it('MB-08 FR-1: "Suggest with Tatva AI" in the sheet opens the suggestions', async () => {
  mockOn.push('mvx_moodboard_assist');
  await open([picture(1)]);
  await openAdd();
  fireEvent.press(screen.getByTestId('canvas-add-suggest'));
  // One sheet makes way for the other.
  await waitFor(() => expect(mockAssist.mock.lastCall![0].visible).toBe(true));
  expect(screen.queryByTestId('canvas-add-sheet')).toBeNull();
});

it('several picked together are one step', async () => {
  await open();
  await openAdd();
  fireEvent(await screen.findByTestId(`canvas-add-${id(701)}`), 'longPress');
  fireEvent.press(screen.getByTestId(`canvas-add-${id(702)}`));
  fireEvent.press(screen.getByTestId('canvas-add-many'));
  expect(await screen.findByText('Added 2')).toBeTruthy();
  fireEvent.press(screen.getByText('Undo'));
  const gone = (await sentOps()).map((o) => o.id).sort();
  expect(gone).toEqual([id(1), id(2)]);
});

it('brings what was added into view when it lands off the screen', async () => {
  add.mockReset().mockResolvedValueOnce({
    version: 5,
    merged: false,
    elements: [picture(1, { x: 5000, y: 5000 })],
  });
  await open([picture(50)]);
  // The person has moved the page, so it no longer fits itself to what is on it.
  act(() =>
    fireGestureHandler(getByGestureTestId('canvas-pan'), [
      { state: State.BEGAN, x: 380, y: 380, translationX: 0, translationY: 0 },
      { state: State.ACTIVE, x: 370, y: 370, translationX: -10, translationY: -10 },
      { state: State.END, x: 370, y: 370, translationX: -10, translationY: -10 },
    ]),
  );
  await openAdd();
  fireEvent.press(await screen.findByLabelText('Idea 1, saved from Meera Iyer'));
  await screen.findByText(W.added(1));
  const [x, y, zoom] = (
    StyleSheet.flatten(screen.getByTestId('canvas-page').props.style as object) as {
      transform: [{ translateX: number }, { translateY: number }, { scale: number }];
    }
  ).transform;
  // The picture is 100 by 100 at (5000, 5000); the room on the screen is 390 by 390.
  for (const at of [x.translateX, y.translateY]) {
    expect(at + 5000 * zoom.scale).toBeGreaterThanOrEqual(0);
    expect(at + 5100 * zoom.scale).toBeLessThanOrEqual(390);
  }
});

it('sends four at a time and keeps the order picked, whichever answers first', async () => {
  candidates.mockReset().mockResolvedValue(list(...[1, 2, 3, 4, 5].map((n) => cand(n))));
  const answer: (() => void)[] = [];
  let n = 0;
  add.mockReset().mockImplementation(() => {
    const mine = ++n;
    return new Promise((ok) =>
      answer.push(() => ok({ version: 5 + mine, merged: false, elements: [picture(mine)] })),
    );
  });
  await open([picture(50)]);
  await openAdd();
  fireEvent(await screen.findByTestId(`canvas-add-${id(701)}`), 'longPress');
  for (const k of [2, 3, 4, 5]) fireEvent.press(screen.getByTestId(`canvas-add-${id(700 + k)}`));
  fireEvent.press(screen.getByTestId('canvas-add-many'));
  await waitFor(() => expect(add).toHaveBeenCalledTimes(4));
  answer[3]!();
  await waitFor(() => expect(add).toHaveBeenCalledTimes(5));
  for (const k of [4, 2, 1, 0]) answer[k]!();
  expect(await screen.findByText('Added 5')).toBeTruthy();
  const moved = (mockApi.ops.mock.calls[0]![2] as { id: string }[]).map((o) => o.id);
  expect(moved).toEqual([1, 2, 3, 4, 5].map((k) => id(k)));
});

it('comes up with its first rows, then shows the rest', async () => {
  const many = Array.from({ length: 20 }, (_, n) => cand(n + 1));
  candidates.mockReset().mockResolvedValue(list(...many));
  await open();
  await openAdd();
  const cells = () => screen.queryAllByTestId(/^canvas-add-[0-9a-f]{8}-/).length;
  await waitFor(() => expect(cells()).toBe(6));
  await waitFor(() => expect(cells()).toBe(20), { timeout: 3000 });
});
it('says so when some of them could not be added', async () => {
  add.mockReset().mockResolvedValueOnce({ version: 5, merged: false, elements: [picture(1)] });
  add.mockRejectedValueOnce(new Error('gone'));
  await open();
  await openAdd();
  fireEvent(await screen.findByTestId(`canvas-add-${id(701)}`), 'longPress');
  fireEvent.press(screen.getByTestId(`canvas-add-${id(702)}`));
  fireEvent.press(screen.getByTestId('canvas-add-many'));
  expect(await screen.findByText(W.addedSome(1, 2))).toBeTruthy();
});

it('a photo from the camera arrives chosen', async () => {
  mockPick.mockResolvedValue({ uri: 'file:///sofa.jpg', width: 10, height: 10 });
  await open();
  await openAdd();
  await act(async () => {
    fireEvent.press(screen.getByTestId('canvas-add-camera'));
    await Promise.resolve();
  });
  expect(mockPick).toHaveBeenCalledWith('camera');
  expect(mockSend).toHaveBeenCalled();
  act(() => mockPlaced!({ version: 5, merged: false, elements: [picture(8)] }));
  expect(await screen.findByTestId('canvas-chosen')).toBeTruthy();
});

it('searches the saves, and says when nothing matches', async () => {
  await open();
  await openAdd();
  await screen.findByTestId(`canvas-add-${id(701)}`);
  candidates.mockResolvedValue(list());
  fireEvent.changeText(screen.getByLabelText(W.search.boards!), 'teal');
  expect(await screen.findByText(W.noMatch('teal'))).toBeTruthy();
  expect(candidates).toHaveBeenLastCalledWith(id(99), 'boards', 'teal');
});

it('a list that fails can be asked for again', async () => {
  candidates.mockRejectedValueOnce(new Error('down'));
  await open();
  await openAdd();
  expect(await screen.findByText(W.failed)).toBeTruthy();
  fireEvent.press(screen.getByText('Try again'));
  expect(await screen.findByTestId(`canvas-add-${id(701)}`)).toBeTruthy();
});

it("offline: last time's saves can be looked at, not added, and the camera says why", async () => {
  mockCache.set(`canvas-saved:${id(99)}`, list(cand(1)));
  candidates.mockRejectedValue(new Error('offline'));
  mockOffline = true;
  await open();
  await openAdd();
  fireEvent.changeText(screen.getByLabelText(W.search.boards!), 'idea');
  expect(await screen.findByText(W.offlineSaved)).toBeTruthy();
  expect(screen.getByText(W.offlineCamera)).toBeTruthy();
  fireEvent.press(screen.getByTestId(`canvas-add-${id(701)}`));
  expect(add).not.toHaveBeenCalled();
});

it('Layers says when the saved idea has been deleted, and keeps the item', async () => {
  await open([picture(1), picture(2)], [{ element_id: id(1), reason: 'source_removed' }]);
  fireEvent.press(screen.getAllByLabelText('Layers')[0]!);
  expect(await screen.findAllByText(/Source removed/)).toHaveLength(1);
  expect(screen.getAllByText(/Meera Iyer/).length).toBeGreaterThan(0);
});

describe("a template's empty places", () => {
  const frame = (n: number, o: Partial<CanvasElement>) =>
    picture(n, { type: 'frame', file_id: null, ...o });
  const place = (n: number, order: number, y: number, h: number) =>
    frame(n, {
      parent_id: id(50),
      x: 130,
      y,
      w: 140,
      h,
      props: { name: 'Add a photo', slot: { kind_hint: 'image', order, placeholder: true } },
    });
  const board = () => [
    frame(50, { w: 400, h: 400, props: { artboard: { preset: 'custom' }, name: 'Page' } }),
    place(51, 0, 40, 280),
    place(52, 1, 330, 60),
  ];
  /** The gesture knows the page's size only once the layout has settled. */
  const settled = () => act(() => new Promise<void>((r) => setTimeout(r, 50)));
  const tapMiddle = async () => {
    await settled();
    act(() => fireGestureHandler(getByGestureTestId('canvas-tap'), [{ x: 195, y: 195 }]));
    await settled();
  };

  it('say what to add, open the Add sheet at a tap, and take the picture cut to fit', async () => {
    await open(board());
    expect(screen.getAllByText('+ Add a photo')).toHaveLength(2);
    await tapMiddle();
    expect(await screen.findByTestId('canvas-add-sheet')).toBeTruthy();
    fireEvent.press(await screen.findByLabelText('Idea 1, saved from Meera Iyer'));
    await waitFor(() => expect(mockApi.ops).toHaveBeenCalled());
    expect(mockApi.ops.mock.calls[0]![2]).toEqual([
      {
        op: 'update',
        id: id(1),
        fields: expect.objectContaining({
          parent_id: id(51),
          x: 0,
          y: 0,
          w: 140,
          h: 280,
          props: expect.objectContaining({
            credit: 'Meera Iyer',
            crop: { t: 0, b: 0, l: 0.25, r: 0.25 },
          }) as unknown,
        }) as unknown,
      },
    ]);
    // One Undo takes it off again; the place is still there.
    fireEvent.press(await screen.findByText('Undo'));
    expect(await sentOps()).toEqual([expect.objectContaining({ op: 'delete', id: id(1) })]);
  });

  it('shows whose picture it is inside the place, where the line below would be cut off', async () => {
    const credited = { props: { credit: 'Meera Iyer' } };
    await open([
      ...board(),
      picture(60, { parent_id: id(51), x: 0, y: 0, w: 140, h: 280, ...credited }),
      picture(61, { x: 900, y: 0, w: 140, h: 280, ...credited }),
    ]);
    const top = (n: number) =>
      StyleSheet.flatten(
        within(screen.getByTestId(`el-${id(n)}`)).getByText('Meera Iyer').props.style as object,
      ) as { top?: string };
    expect(top(60).top).toBeUndefined();
    expect(top(61).top).toBe('100%');
  });

  const addThree = async () => {
    await tapMiddle();
    await screen.findByTestId('canvas-add-sheet');
    fireEvent(await screen.findByTestId(`canvas-add-${id(701)}`), 'longPress');
    fireEvent.press(screen.getByTestId(`canvas-add-${id(702)}`));
    fireEvent.press(screen.getByTestId(`canvas-add-${id(703)}`));
    fireEvent.press(screen.getByTestId('canvas-add-many'));
    await waitFor(() => expect(mockApi.ops).toHaveBeenCalled());
    return mockApi.ops.mock.calls[0]![2] as {
      id: string;
      fields: { parent_id: string | null; x: number };
    }[];
  };

  it('several pictures fill the next places, and what is left over goes in free space', async () => {
    await open(board());
    const ops = await addThree();
    expect(ops.map((o) => [o.id, o.fields.parent_id])).toEqual([
      [id(1), id(51)],
      [id(2), id(52)],
      [id(3), id(50)],
    ]);
  });

  it('puts what is left over beside a full page, and says so', async () => {
    const side = (n: number, x: number) =>
      picture(n, { parent_id: id(50), x, y: 0, w: 130, h: 400 });
    await open([...board(), side(70, 0), side(71, 270)]);
    // Saved as asked, as the server does.
    mockApi.ops.mockImplementation((_id, _version, ops) =>
      Promise.resolve({
        version: 9,
        merged: false,
        elements: (ops as { id: string; fields: object }[]).map((o) =>
          picture(Number(o.id.slice(-4)), o.fields),
        ),
      }),
    );
    const ops = await addThree();
    expect(ops.map((o) => o.fields.parent_id)).toEqual([id(51), id(52), null]);
    expect(ops[2]!.fields.x).toBeGreaterThanOrEqual(400);
    expect(await screen.findByText(W.addedBeside(3, 1))).toBeTruthy();
  });

  it('a filled place, or one while imports are off, is only chosen', async () => {
    await open([...board(), picture(60, { parent_id: id(51), w: 140, h: 280 })]);
    await tapMiddle();
    expect(screen.getByTestId('canvas-chosen')).toBeTruthy();
    expect(screen.queryByTestId('canvas-add-sheet')).toBeNull();
    screen.unmount();
    mockOn = mockOn.filter((f) => f !== 'mvx_moodboard_imports');
    await open(board());
    expect(screen.queryByText('+ Add a photo')).toBeNull();
    await tapMiddle();
    expect(screen.queryByTestId('canvas-add-sheet')).toBeNull();
  });
});

it('new words go on the page, in free space, never over a picture', async () => {
  await open([
    picture(50, {
      type: 'frame',
      file_id: null,
      x: 1000,
      w: 800,
      h: 800,
      props: { artboard: { preset: 'custom' }, name: 'Page' },
    }),
    picture(51, { parent_id: id(50), z: 1, x: 200, y: 300, w: 400, h: 200 }),
  ]);
  await act(() => new Promise<void>((r) => setTimeout(r, 50)));
  fireEvent.press(screen.getAllByLabelText('Text')[0]!);
  type Made = { op: string; element?: Partial<CanvasElement> };
  const made = () =>
    mockApi.ops.mock.calls
      .flatMap((c) => c[2] as Made[])
      .find((o) => o.op === 'create' && o.element?.type === 'text')?.element;
  await waitFor(() => expect(made()).toBeTruthy(), { timeout: 4000 });
  const { parent_id, x = 0, y = 0, w = 0, h = 0 } = made()!;
  expect(parent_id).toBe(id(50));
  expect(x >= 0 && y >= 0 && x + w <= 800 && y + h <= 800).toBe(true);
  expect(x + w <= 200 || x >= 600 || y + h <= 300 || y >= 500).toBe(true);
});
