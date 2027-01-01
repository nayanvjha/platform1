import type { CanvasElement } from '@tatva/contracts';
import {
  act,
  fireEvent,
  render as mount,
  screen,
  waitFor,
  within,
} from '@testing-library/react-native';
import { StyleSheet, type ViewStyle } from 'react-native';
import { State } from 'react-native-gesture-handler';
import { fireGestureHandler, getByGestureTestId } from 'react-native-gesture-handler/jest-utils';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { CanvasScreen } from '@/components/canvas/CanvasScreen';
import { EDITOR_WORDS as W } from '@/components/canvas/ergonomics-copy';
import { restingShare } from '@/components/canvas/PinnedSheet';
import { ToastProvider } from '@/components/Overlays';
import { ApiError } from '@/lib/api';

/** MB-04 (`mvx_moodboard_editing`): the phone moodboard editor under a finger. */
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
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: () => ({ width: 390, height: 844, scale: 3, fontScale: 1 }),
}));
jest.mock('@/lib/upload', () => ({ pickImage: jest.fn(), uploadFile: jest.fn() }));
let mockIds = 0;
jest.mock('expo-crypto', () => ({ randomUUID: () => `key-${++mockIds}` }));
const mockKept: { value: unknown } = { value: null };
jest.mock('@/lib/canvas/store', () => ({
  readKeptDoc: () => Promise.resolve(mockKept.value),
  writeKeptDoc: (_id: string, v: unknown) => {
    mockKept.value = v;
  },
  dropKeptDoc: jest.fn(),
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

const el = (n: number, o: Partial<CanvasElement> = {}): CanvasElement => ({
  id: id(n),
  type: 'shape',
  parent_id: null,
  z: n,
  x: 0,
  y: 0,
  w: 100,
  h: 100,
  rotation: 0,
  locked: false,
  version: 1,
  file_id: null,
  props: { name: `Item ${n}`, shape: 'rectangle', fill: 'sage' },
  ...o,
});
// A page 342 wide fits the 390 wide canvas at a zoom of 1, 24 from the left edge.
const PAGE = el(1, { type: 'frame', w: 342, h: 342, props: { name: 'Living room' } });
const inPage = (n: number, o: Partial<CanvasElement> = {}) => el(n, { parent_id: id(1), ...o });

const Page = () => (
  <SafeAreaProvider
    initialMetrics={{
      frame: { x: 0, y: 0, width: 390, height: 844 },
      insets: { top: 47, left: 0, right: 0, bottom: 34 },
    }}
  >
    <ToastProvider>
      <CanvasScreen id={id(99)} />
    </ToastProvider>
  </SafeAreaProvider>
);
/** The gestures take their new callbacks a moment after a render. */
const settled = () => act(async () => void (await new Promise((r) => setTimeout(r, 0))));
const open = async (elements: CanvasElement[], role = 'owner') => {
  mockApi.read.mockResolvedValue({
    document: { id: id(99), title: 'Our home', version: 4, role, project_id: null },
    elements,
  });
  const view = mount(<Page />);
  await screen.findByText('Our home');
  await settled();
  // The room is 390 by 390, so the page's corner stands at 24, 24.
  fireEvent(screen.getByTestId('canvas-area'), 'layout', {
    nativeEvent: { layout: { width: 390, height: 390, x: 0, y: 0 } },
  });
  await settled();
  return view;
};
const tap = async (x: number, y: number) => {
  act(() => fireGestureHandler(getByGestureTestId('canvas-tap'), [{ x: x + 24, y: y + 24 }]));
  await settled();
};
const drag = async (from: [number, number], by: [number, number]) => {
  act(() => {
    const at = (k: number) => ({
      x: from[0] + 24 + by[0] * k,
      y: from[1] + 24 + by[1] * k,
      translationX: by[0] * k,
      translationY: by[1] * k,
    });
    fireGestureHandler(getByGestureTestId('canvas-pan'), [
      { state: State.BEGAN, ...at(0) },
      { state: State.ACTIVE, ...at(0) },
      { state: State.ACTIVE, ...at(1) },
      { state: State.END, ...at(1) },
    ]);
  });
  await settled();
};
const chosen = () => screen.queryByTestId('canvas-chosen')?.props.accessibilityLabel as string;
const ops = async () => {
  await waitFor(() => expect(mockApi.ops).toHaveBeenCalled(), { timeout: 4000 });
  return mockApi.ops.mock.calls.flatMap((c) => c[2] as Record<string, unknown>[]);
};

beforeEach(() => {
  mockOn = ['canvas_phone', 'smc_phone_boards', 'smc_canvas_edit', 'mvx_moodboard_editing'];
  mockOffline = false;
  mockKept.value = null;
  Object.values(mockApi).forEach((f) => f.mockReset());
  mockApi.threads.mockResolvedValue({ data: [] });
  mockApi.versions.mockResolvedValue({ data: [] });
  mockApi.ops.mockResolvedValue({ version: 5, merged: false, elements: [] });
});

describe('Share, Products and Colours', () => {
  const HUB = ['share', 'products', 'palette'];
  beforeEach(() => mockOn.push(...HUB.map((k) => `mvx_moodboard_${k}`)));

  it.each(HUB)('%s opens over the page and the toolbar, not behind them', async (key) => {
    const view = await open([PAGE, inPage(2)]);
    fireEvent.press(screen.getByTestId(`hub-${key}`));
    await settled();
    // What is drawn later lies on top; the panel has no order of its own.
    const drawn = JSON.stringify(view.toJSON());
    const panel = drawn.indexOf('"testID":"canvas-sheet"');
    expect(panel).toBeGreaterThan(drawn.indexOf('"testID":"canvas-area"'));
    expect(panel).toBeGreaterThan(drawn.indexOf('"Layers"'));
    expect(drawn.indexOf('"Layers"')).toBeGreaterThan(0);
  });

  it('one panel at a time, whichever opened first', async () => {
    await open([PAGE, inPage(2)]);
    fireEvent.press(screen.getByTestId('hub-share'));
    await settled();
    fireEvent.press(screen.getByLabelText('Layers'));
    await settled();
    expect(screen.getAllByTestId('canvas-sheet')).toHaveLength(1);
    expect(
      within(screen.getByTestId('canvas-sheet')).getByRole('header', { name: 'Layers' }),
    ).toBeTruthy();
    fireEvent.press(screen.getByTestId('hub-share'));
    await settled();
    expect(screen.getAllByTestId('canvas-sheet')).toHaveLength(1);
    expect(
      within(screen.getByTestId('canvas-sheet')).queryByRole('header', { name: 'Layers' }),
    ).toBeNull();
  });
});

describe('a product on the page (MB-06 FR-2)', () => {
  const sofa = inPage(2, {
    type: 'product',
    props: { product_id: id(50), name: 'TEST sofa', file_id: id(51) },
  });

  it('a tap opens its sheet and keeps it chosen', async () => {
    mockOn.push('mvx_moodboard_products');
    await open([PAGE, sofa]);
    await tap(50, 50);
    expect(screen.getByTestId('products-board')).toBeTruthy();
    expect(chosen()).toBe('TEST sofa, selected');
  });

  it('a tap on anything else, or with the switch off, opens none', async () => {
    const view = await open([PAGE, sofa]);
    await tap(50, 50);
    expect(screen.queryByTestId('products-board')).toBeNull();
    view.unmount();
    mockOn.push('mvx_moodboard_products');
    await open([PAGE, inPage(3)]);
    await tap(50, 50);
    expect(screen.queryByTestId('products-board')).toBeNull();
  });
});

describe('fingers', () => {
  it('one finger is not kept waiting for the two-finger tap', async () => {
    await open([PAGE, inPage(2)]);
    const fit = getByGestureTestId('canvas-fit') as unknown as { config: { maxDelayMs?: number } };
    expect(fit.config.maxDelayMs).toBe(0);
  });

  it('a second tap on the same spot chooses what lies beneath', async () => {
    await open([PAGE, inPage(2), inPage(3)]);
    await tap(50, 50);
    expect(chosen()).toBe('Item 3, selected');
    await tap(52, 50);
    expect(chosen()).toBe('Item 2, selected');
    await tap(50, 50);
    expect(chosen()).toBe('Living room, selected');
  });

  it('and still does when the page moved under the finger between the two taps', async () => {
    const wide = { w: 342, h: 342 };
    await open([PAGE, inPage(2, wide), inPage(3, wide)]);
    await tap(50, 50);
    expect(chosen()).toBe('Item 3, selected');
    fireEvent(screen.getByTestId('canvas-area'), 'layout', {
      nativeEvent: { layout: { width: 390, height: 300, x: 0, y: 0 } },
    });
    await settled();
    await tap(50, 50);
    expect(chosen()).toBe('Item 2, selected');
  });

  it('a screen reader stops once at each item, and its double-tap chooses that item', async () => {
    await open([
      PAGE,
      inPage(2),
      inPage(3, { type: 'swatch', props: { name: 'Ivory', hex: '#F2EDE4' } }),
      inPage(4, { type: 'group', props: { name: 'Palette' } }),
      el(5, { parent_id: id(4) }),
    ]);
    const stop = (n: number) => screen.getByTestId(`el-${id(n)}`);
    // The box says the name; the words drawn inside it are part of the same stop.
    for (const n of [2, 3, 5]) expect(stop(n).props.accessible).toBe(true);
    expect(stop(3).props.accessibilityLabel).toBe('Colour, Ivory, in frame Living room');
    // What holds items is no stop and has no name: it would take the stop from what is inside it.
    for (const n of [1, 4]) {
      expect(stop(n).props.accessible).toBeUndefined();
      expect(stop(n).props.accessibilityLabel).toBeUndefined();
    }
    const doubleTap = async (n: number) => {
      fireEvent(stop(n), 'accessibilityAction', { nativeEvent: { actionName: 'activate' } });
      await settled();
    };
    // Item 2 lies under item 3: a finger could not reach it first.
    await doubleTap(2);
    expect(chosen()).toBe('Item 2, selected');
    expect(stop(2).props.accessibilityState).toEqual({ selected: true });
    expect(stop(3).props.accessibilityState).toEqual({ selected: false });
    // Something in a group chooses the group, as a finger does.
    await doubleTap(5);
    expect(chosen()).toBe('Palette, selected');
  });

  it('one drag chooses and moves the item under it, as one undo step that says so', async () => {
    await open([PAGE, inPage(2)]);
    await drag([50, 50], [57, 63]);
    expect(chosen()).toBe('Item 2, selected');
    expect(screen.getByLabelText('Undo').props.accessibilityValue).toEqual({
      text: 'Moved Item 2',
    });
    expect(await ops()).toEqual([{ op: 'update', id: id(2), fields: { x: 57, y: 63 } }]);
    fireEvent(screen.getByLabelText('Undo'), 'longPress');
    expect(await screen.findByText('Undo: Moved Item 2')).toBeTruthy();
    fireEvent.press(screen.getByLabelText('Undo'));
    expect(screen.getByLabelText('Undo').props.accessibilityState).toEqual({ disabled: true });
    expect(screen.getByLabelText('Redo').props.accessibilityValue).toEqual({
      text: 'Moved Item 2',
    });
  });

  it('undo is drawn on the page first, and the editor round it follows (AC-2)', async () => {
    await open([PAGE, inPage(2)]);
    await drag([50, 50], [57, 63]);
    await drag([110, 120], [40, 0]);
    const at = () => {
      const { left, top } = StyleSheet.flatten<ViewStyle>(
        screen.getByTestId(`el-${id(2)}`).props.style as ViewStyle[],
      );
      return [left, top];
    };
    const redoOff = () =>
      (screen.getByLabelText('Redo').props.accessibilityState as { disabled: boolean }).disabled;
    expect(at()).toEqual([97, 63]);

    const later: (() => void)[] = [];
    const spy = jest
      .spyOn(
        jest.requireActual<{ startTransition: (f: () => void) => void }>('react'),
        'startTransition',
      )
      .mockImplementation((f) => void later.push(f));
    try {
      fireEvent.press(screen.getByLabelText('Undo'));
      expect([at(), redoOff()]).toEqual([[57, 63], true]);
      // A second one before the editor caught up goes on from what the page shows.
      fireEvent.press(screen.getByLabelText('Undo'));
      expect([at(), redoOff()]).toEqual([[0, 0], true]);
      expect(later).toHaveLength(2);
      // The editor arrives at the first undo: the page does not go back to it.
      act(() => later[0]!());
      expect([at(), redoOff()]).toEqual([[0, 0], false]);
      act(() => later[1]!());
      expect(at()).toEqual([0, 0]);
      fireEvent.press(screen.getByLabelText('Redo'));
      expect(at()).toEqual([57, 63]);
      // A finger that starts to move something works from the last undo or redo, not from before it.
      await drag([110, 120], [30, 0]);
      expect(at()).toEqual([87, 63]);
    } finally {
      spy.mockRestore();
    }
  });

  it('a touch at the edge of the screen is left to the back gesture', async () => {
    await open([PAGE, inPage(2)]);
    await drag([-10, 50], [80, 0]);
    expect(chosen()).toBeUndefined();
    expect(screen.getByLabelText('Undo').props.accessibilityState).toEqual({ disabled: true });
  });

  it('a locked item stays, and says where to unlock it', async () => {
    await open([PAGE, inPage(2, { locked: true })]);
    await tap(50, 50);
    expect(await screen.findByText(W.locked)).toBeTruthy();
    await drag([50, 50], [60, 60]);
    fireEvent.press(screen.getByLabelText('Delete'));
    expect(screen.getByLabelText('Undo').props.accessibilityState).toEqual({ disabled: true });
    fireEvent.press(screen.getByLabelText('Unlock'));
    expect(await ops()).toEqual([{ op: 'update', id: id(2), fields: { locked: false } }]);
  });

  it('two fingers on the chosen item size and turn it about its middle, in one change', async () => {
    await open([PAGE, inPage(2, { x: 100, y: 100 })]);
    await tap(150, 150);
    const at = { focalX: 174, focalY: 174, anchorX: 174, anchorY: 174 };
    act(() => {
      fireGestureHandler(getByGestureTestId('canvas-pinch'), [
        { state: State.BEGAN, scale: 1, ...at },
        { state: State.ACTIVE, scale: 1, ...at },
        { state: State.ACTIVE, scale: 1.5, ...at },
        { state: State.END, scale: 1.5, ...at },
      ]);
    });
    act(() => {
      fireGestureHandler(getByGestureTestId('canvas-rotate'), [
        { state: State.BEGAN, rotation: 0, ...at },
        { state: State.ACTIVE, rotation: 0, ...at },
        { state: State.ACTIVE, rotation: 0.8, ...at },
        { state: State.END, rotation: 0.8, ...at },
      ]);
    });
    const sent = await ops();
    expect(sent[0]).toEqual({
      op: 'update',
      id: id(2),
      fields: { x: 75, y: 75, w: 150, h: 150, rotation: 0 },
    });
    expect(sent[1]).toMatchObject({ fields: { rotation: 45 } });
  });
});

describe('panels', () => {
  it('Arrange: a typed width is one step, and wrong numbers are said', async () => {
    await open([PAGE, inPage(2)]);
    await tap(50, 50);
    fireEvent.press(screen.getByLabelText('Arrange'));
    fireEvent.changeText(screen.getByTestId('arrange-w'), '2');
    fireEvent.press(screen.getByTestId('arrange-done'));
    expect(screen.getByText(W.arrangeSheet.wrong)).toBeTruthy();
    fireEvent.changeText(screen.getByTestId('arrange-w'), '120');
    fireEvent.press(screen.getByTestId('arrange-done'));
    expect(screen.queryByTestId('canvas-sheet')).toBeNull();
    expect(await ops()).toEqual([{ op: 'update', id: id(2), fields: { w: 120 } }]);
  });

  // The page hears a press on the bar as well, once the wait for a second tap is over.
  it('a press on the small bar never reaches the page beneath it', async () => {
    await open([PAGE, inPage(2, { x: 120, y: 200 })]);
    await tap(130, 210);
    const bar = StyleSheet.flatten(screen.getByTestId('canvas-mini').props.style as object) as {
      left: number;
      top: number;
    };
    const at = { x: bar.left + 60, y: bar.top + 20 };
    for (const g of ['canvas-tap', 'canvas-long'] as const)
      act(() =>
        fireGestureHandler(getByGestureTestId(g), [
          { state: State.BEGAN, ...at },
          { state: State.ACTIVE, ...at },
          { state: State.END, ...at },
        ]),
      );
    await settled();
    fireEvent.press(screen.getByLabelText('Arrange'));
    expect(screen.getByTestId('arrange-w')).toBeTruthy();
    expect(screen.queryByText(W.arrangeSheet.none)).toBeNull();
    // Anywhere else still chooses, and an empty spot still lets go.
    await tap(-15, -15);
    expect(await screen.findByText(W.arrangeSheet.none)).toBeTruthy();
  });
  it('Layers: top first; a swipe deletes and Undo brings it back; the handle reorders', async () => {
    await open([PAGE, inPage(2), inPage(3)]);
    fireEvent.press(screen.getByLabelText('Layers'));
    const rows = screen.getAllByTestId(/^layer-0/).map((r) => r.props.testID as string);
    expect(rows).toEqual([id(1), id(3), id(2)].map((i) => `layer-${i}`));
    act(() =>
      fireGestureHandler(getByGestureTestId(`layer-drag-${id(3)}`), [
        { state: State.BEGAN, translationY: 0 },
        { state: State.ACTIVE, translationY: 0 },
        { state: State.ACTIVE, translationY: 64 },
        { state: State.END, translationY: 64 },
      ]),
    );
    expect(screen.getByLabelText('Undo').props.accessibilityValue).toEqual({
      text: 'Reordered Item 3',
    });
    act(() =>
      fireGestureHandler(getByGestureTestId(`layer-swipe-${id(2)}`), [
        { state: State.BEGAN, translationX: 0 },
        { state: State.ACTIVE, translationX: 0 },
        { state: State.ACTIVE, translationX: -140 },
        { state: State.END, translationX: -140 },
      ]),
    );
    expect(await screen.findByText('Deleted Item 2')).toBeTruthy();
    expect(screen.queryByTestId(`layer-${id(2)}`)).toBeNull();
    fireEvent.press(screen.getByText('Undo'));
    expect(screen.getByTestId(`layer-${id(2)}`)).toBeTruthy();
  });

  it('keeps the chosen item above an open panel, and puts the page back after', async () => {
    await open([PAGE, inPage(2, { y: 240 })]);
    fireEvent(screen.getByTestId('canvas-area'), 'layout', {
      nativeEvent: { layout: { width: 390, height: 600, x: 0, y: 0 } },
    });
    await settled();
    // The taller room puts the page 105 lower.
    await tap(50, 290 + 105);
    const top = () =>
      (screen.getByTestId('canvas-chosen').props.style as { top: number }[])[1]!.top;
    const was = top();
    fireEvent.press(screen.getByLabelText('Layers'));
    expect(top() + 100).toBeLessThanOrEqual(600 - 844 * 0.4);
    fireEvent.press(screen.getByLabelText('Close'));
    expect(top()).toBe(was);
  });

  it.each([
    [0.42, 0, 0.4],
    [0.6, 0, 0.7],
    [0.2, 0, null],
    [0.45, -1200, 0.7],
    [0.65, 1200, 0.4],
    [0.4, 1200, null],
  ])('a panel let go at %f with speed %f rests at %s', (at, speed, rest) => {
    expect(restingShare(at, speed)).toBe(rest);
  });
});

describe('saving', () => {
  it('says Saving, then Saved', async () => {
    await open([PAGE, inPage(2)]);
    expect(screen.getByText('Saved')).toBeTruthy();
    await drag([50, 50], [57, 63]);
    expect(screen.getByText('Saving')).toBeTruthy();
    expect(await screen.findByText('Saved', {}, { timeout: 4000 })).toBeTruthy();
  });

  it('without a connection it can still be changed, and it is sent when the connection is back', async () => {
    const view = await open([PAGE, inPage(2)]);
    mockOffline = true;
    mockApi.ops.mockRejectedValue(new Error('no network'));
    view.rerender(<Page />);
    await drag([50, 50], [57, 63]);
    expect(screen.getByText(W.offline)).toBeTruthy();
    expect(mockKept.value).toMatchObject({ pending: [{ id: id(2) }] });
    mockApi.ops.mockReset().mockResolvedValue({ version: 5, merged: false, elements: [] });
    mockOffline = false;
    view.rerender(<Page />);
    expect(await ops()).toHaveLength(1);
  });

  it('a change to an item locked elsewhere is taken back and said, without the conflict question', async () => {
    await open([PAGE, inPage(2)]);
    mockApi.ops.mockRejectedValueOnce(
      new ApiError('CANVAS_VERSION_CONFLICT', 409, 'r', {
        reason: 'locked',
        element_id: id(2),
        elements: [inPage(2, { locked: true, version: 5 })],
      }),
    );
    await drag([50, 50], [57, 63]);
    expect(await screen.findByText(W.lockedAway('Item 2'), {}, { timeout: 4000 })).toBeTruthy();
    expect(screen.queryByText('This design changed on another device')).toBeNull();
    expect(screen.getByLabelText('Unlock')).toBeTruthy();
  });

  it('leaving sends the last change at once', async () => {
    const view = await open([PAGE, inPage(2)]);
    await drag([50, 50], [57, 63]);
    view.unmount();
    await waitFor(() => expect(mockApi.ops).toHaveBeenCalledTimes(1), { timeout: 500 });
    await waitFor(() => expect(mockKept.value).toMatchObject({ pending: [], version: 5 }));
  });
});

it('someone who may only look sees no tools', async () => {
  await open([PAGE, inPage(2)], 'viewer');
  expect(screen.getByText(W.viewing)).toBeTruthy();
  await tap(50, 50);
  for (const l of ['Add', 'Undo', 'Arrange', 'Delete'])
    expect(screen.queryByLabelText(l)).toBeNull();
});

it('an empty page says what to do', async () => {
  await open([]);
  expect(screen.getByText('Your page is empty')).toBeTruthy();
  expect(screen.getByText('Tap Add to start.')).toBeTruthy();
});
