import type { CanvasElement } from '@tatva/contracts';
import { act, fireEvent, render as mount, screen, waitFor } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ToastProvider } from '../Overlays';
import { MINI_TARGET, miniBarAt, TOOL_TARGET } from './CanvasChrome';
import { CanvasScreen } from './CanvasScreen';
import { CANVAS_EDIT } from './canvas-edit-copy';
import { CANVAS_WORDS } from './phone-boards-copy';
import { POLISH_WORDS } from './phone-polish-copy';

/** SMC-15 (S-10): the polished phone and tablet canvas, and the switch that holds it back. */
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

let mockOn: string[] = [];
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
let mockWidth = 390;
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: () => ({ width: mockWidth, height: 844, scale: 3, fontScale: 1 }),
}));
jest.mock('@/lib/upload', () => ({
  pickImage: jest.fn(() => Promise.resolve('denied')),
  uploadFile: jest.fn(),
}));
let mockIds = 0;
jest.mock('expo-crypto', () => ({ randomUUID: () => `key-${++mockIds}` }));
jest.mock('@/lib/canvas/store', () => ({
  readKeptDoc: () => Promise.resolve(null),
  writeKeptDoc: jest.fn(),
  dropKeptDoc: jest.fn(),
}));
jest.mock('@/lib/features', () => ({
  ...jest.requireActual<object>('@/lib/features'),
  useFeatures: () => ({}),
  featureOn: (_f: unknown, name: string) => mockOn.includes(name),
}));
const mockAssist = jest.fn<null, [{ visible: boolean }]>(() => null);
jest.mock('./board/AssistBoard', () => ({
  AssistBoard: (p: { visible: boolean }) => mockAssist(p),
}));
let mockOffline = false;
jest.mock('@/lib/connection', () => ({
  ...jest.requireActual<object>('@/lib/connection'),
  useIsOffline: () => mockOffline,
}));
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn(), back: jest.fn() },
  useLocalSearchParams: () => ({}),
  useFocusEffect: (run: () => void | (() => void)) =>
    jest
      .requireActual<{ useEffect: (f: typeof run, d: unknown[]) => void }>('react')
      .useEffect(run, [run]),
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
  props: { shape: 'rectangle', fill: 'sage' },
  ...o,
});
const FRAME = el(20, { type: 'frame', w: 400, h: 300, props: { name: 'Page 1' } });
const open = async (elements: CanvasElement[], role = 'owner') => {
  mockApi.read.mockResolvedValue({
    document: { id: id(1), title: 'Our home', version: 4, role, project_id: null },
    elements,
  });
  mount(
    <SafeAreaProvider
      initialMetrics={{
        frame: { x: 0, y: 0, width: mockWidth, height: 844 },
        insets: { top: 47, left: 0, right: 0, bottom: 34 },
      }}
    >
      <ToastProvider>
        <CanvasScreen id={id(1)} />
      </ToastProvider>
    </SafeAreaProvider>,
  );
  await screen.findByText('Our home');
};
/** Selects the named layer through the Layers sheet, as a screen reader user would. */
const select = (name: string) => {
  fireEvent.press(screen.getByLabelText('Layers'));
  fireEvent.press(screen.getAllByText(name)[0]!);
};
const labels = (testID: string) =>
  screen
    .getByTestId(testID)
    .findAll((n) => n.props.accessibilityRole === 'button' && typeof n.type === 'string')
    .map((n) => n.props.accessibilityLabel as string);
const sent = async () => {
  await waitFor(() => expect(mockApi.ops).toHaveBeenCalled(), { timeout: 4000 });
  return mockApi.ops.mock.calls.flatMap((c) => c[2] as object[]);
};

const ALL = ['canvas_phone', 'smc_phone_boards', 'smc_templates', 'smc_canvas_polish'];
beforeEach(() => {
  mockOn = ALL;
  mockWidth = 390;
  mockOffline = false;
  Object.values(mockApi).forEach((f) => f.mockReset());
  mockApi.threads.mockResolvedValue({ data: [] });
  mockApi.versions.mockResolvedValue({ data: [] });
  mockApi.ops.mockResolvedValue({ version: 5, merged: false, elements: [] });
});

describe('with the switch off', () => {
  it('the screen is as it was', async () => {
    mockOn = ['canvas_phone'];
    await open([]);
    for (const l of ['Select', 'Frame', 'Text', 'Note', 'Photo'])
      expect(screen.getByLabelText(l)).toBeTruthy();
    expect(
      screen.getByText(
        'Nothing here yet. Choose Note or Text below, then tap the page, or add a photo.',
      ),
    ).toBeTruthy();
    for (const t of ['canvas-tools', 'canvas-first', 'canvas-mini', 'canvas-area'])
      expect(screen.queryByTestId(t)).toBeNull();
    fireEvent.press(screen.getByLabelText('More options'));
    for (const t of ['Layers', 'Comments', 'Versions']) expect(screen.getByText(t)).toBeTruthy();
    expect(screen.queryByText('Present')).toBeNull();
    screen.unmount();
    await open([el(11)]);
    fireEvent.press(screen.getByLabelText('More options'));
    fireEvent.press(screen.getByText('Layers'));
    fireEvent.press(screen.getAllByText('Shape')[0]!);
    expect(screen.getByLabelText('Forward')).toBeTruthy();
    expect(screen.queryByTestId('canvas-mini')).toBeNull();
  });
});

describe('with the switch on', () => {
  it('names five large tools in order, and says the save state under the title', async () => {
    await open([el(11)]);
    expect(labels('canvas-tools')).toEqual(['Templates', 'Elements', 'Upload', 'Text', 'Layers']);
    const tool = screen.getByLabelText('Elements');
    const at = StyleSheet.flatten(tool.props.style as object) as { minHeight: number };
    expect(at.minHeight).toBeGreaterThanOrEqual(TOOL_TARGET);
    expect(TOOL_TARGET).toBeGreaterThanOrEqual(48);
    expect(screen.getAllByText('Saved')).toHaveLength(1);
    mockOn = ALL.filter((f) => f !== 'smc_templates');
    screen.unmount();
    await open([el(11)]);
    expect(labels('canvas-tools')).toEqual(['Elements', 'Upload', 'Text', 'Layers']);
  });

  it('says Saving while a change is on its way', async () => {
    let answer: (v: unknown) => void = () => undefined;
    mockApi.ops.mockReturnValue(new Promise((r) => (answer = r)));
    await open([]);
    fireEvent.press(screen.getByLabelText('Add text'));
    expect(screen.getByText('Saving')).toBeTruthy();
    await sent();
    expect(screen.getByText('Saving')).toBeTruthy();
    await act(async () => {
      answer({ version: 5, merged: false, elements: [] });
      await Promise.resolve();
    });
    expect(screen.getByText('Saved')).toBeTruthy();
  });

  it('an empty canvas offers its first step, and Add text puts one in the middle', async () => {
    await open([]);
    expect(screen.getByText('Start this moodboard')).toBeTruthy();
    fireEvent.press(screen.getByLabelText('Add text'));
    expect(screen.queryByTestId('canvas-first')).toBeNull();
    // It opens for its words at once, and keeps them however the sheet closes.
    fireEvent.changeText(screen.getByLabelText('Words on the moodboard'), 'Reading corner');
    fireEvent.press(screen.getAllByLabelText('Close').at(-1)!);
    expect(await sent()).toEqual([
      expect.objectContaining({
        op: 'create',
        element: expect.objectContaining({ type: 'text' }) as object,
      }),
      expect.objectContaining({
        op: 'update',
        fields: { props: expect.objectContaining({ text: 'Reading corner' }) as object },
      }),
    ]);
    screen.unmount();
    await open([], 'viewer');
    expect(screen.queryByTestId('canvas-first')).toBeNull();
    screen.unmount();
    mockOffline = true;
    await open([]);
    expect(screen.queryByTestId('canvas-first')).toBeNull();
  });

  // MB-08 FR-1: under either editor, on a page with nothing at all and on one that is only an edge.
  it.each([
    ['the polished editor', ALL, 'canvas-first'],
    ['the moodboard editor', [...ALL, 'mvx_moodboard_editing'], 'moodboard-empty'],
  ])('an empty page offers "Suggest with Tatva AI" only while it is on: %s', async (_n, on, at) => {
    mockOn = on;
    await open([]);
    expect(screen.getByTestId(at)).toBeTruthy();
    expect(screen.queryByTestId('empty-suggest')).toBeNull();
    screen.unmount();
    mockOn = [...on, 'mvx_moodboard_assist', 'canvas_interior_tools'];
    for (const elements of [[], [FRAME]]) {
      await open(elements);
      expect(screen.getByTestId(at)).toBeTruthy();
      expect(mockAssist.mock.lastCall![0].visible).toBe(false);
      fireEvent.press(screen.getByLabelText('Suggest with Tatva AI'));
      expect(mockAssist.mock.lastCall![0].visible).toBe(true);
      screen.unmount();
    }
    await open([FRAME, el(11, { parent_id: FRAME.id })]);
    expect(screen.queryByTestId('empty-suggest')).toBeNull();
    screen.unmount();
    await open([], 'viewer');
    expect(screen.queryByTestId('empty-suggest')).toBeNull();
  });

  it('a chosen tool says what to do next, and a second press puts it back', async () => {
    await open([el(11)]);
    fireEvent.press(screen.getByLabelText('Text'));
    expect(screen.getByText('Tap the page to place it.')).toBeTruthy();
    fireEvent.press(screen.getByLabelText('Text'));
    expect(screen.queryByText('Tap the page to place it.')).toBeNull();
    fireEvent.press(screen.getByLabelText('Elements'));
    fireEvent.press(screen.getByText('Note'));
    expect(screen.getByText('Tap the page to place it.')).toBeTruthy();
    expect(screen.getByLabelText('Elements').props.accessibilityState).toMatchObject({
      selected: true,
    });
    fireEvent.press(screen.getByLabelText('Elements'));
    expect(screen.queryByText('Tap the page to place it.')).toBeNull();
  });

  it('More holds Comments, Versions and Present, which says when there is no frame', async () => {
    await open([el(11)]);
    fireEvent.press(screen.getByLabelText('More options'));
    for (const t of ['Comments', 'Versions', 'Present']) expect(screen.getByText(t)).toBeTruthy();
    expect(screen.getByText('Add a frame first. Present shows one frame at a time.')).toBeTruthy();
    fireEvent.press(screen.getByText('Versions'));
    expect(mockApi.versions).toHaveBeenCalled();
    screen.unmount();
    await open([FRAME]);
    fireEvent.press(screen.getByLabelText('More options'));
    fireEvent.press(screen.getByText('Present'));
    expect(screen.getByText(/^Frame 1 of 1$/)).toBeTruthy();
  });

  it('someone who may only view still reaches the layers, and gets no tools', async () => {
    await open([el(11)], 'viewer');
    expect(screen.queryByTestId('canvas-tools')).toBeNull();
    fireEvent.press(screen.getByLabelText('More options'));
    fireEvent.press(screen.getByText('Layers'));
    expect(screen.getByText('Shape')).toBeTruthy();
  });

  it('a small toolbar stands by the selection, with everything else under More', async () => {
    await open([el(11), el(12, { x: 200 })]);
    expect(screen.queryByTestId('canvas-mini')).toBeNull();
    select('Shape');
    expect(labels('canvas-mini')).toEqual(['Duplicate', 'Delete', 'More options']);
    for (const b of ['Duplicate', 'Delete'])
      expect(StyleSheet.flatten(screen.getByLabelText(b).props.style as object)).toMatchObject({
        width: MINI_TARGET,
        height: MINI_TARGET,
      });
    expect(MINI_TARGET).toBeGreaterThanOrEqual(48);
    fireEvent.press(screen.getAllByLabelText('More options').at(-1)!);
    expect(screen.getByText('More for this item')).toBeTruthy();
    for (const t of ['Forward', 'Backward', 'Lock', 'Move or resize'])
      expect(screen.getByText(t)).toBeTruthy();
    fireEvent.press(screen.getByText('Lock'));
    expect(await sent()).toEqual([
      expect.objectContaining({ op: 'update', fields: { locked: true } }),
    ]);
  });

  it('the words of a text are changed under More; a shape has none to change', async () => {
    await open([el(11, { type: 'text', props: { text: 'Hello', size: 'm', colour: 'ink' } })]);
    select('Text, Hello');
    fireEvent.press(screen.getAllByLabelText('More options').at(-1)!);
    fireEvent.press(screen.getByText('Edit words'));
    const field = screen.getByLabelText('Words on the moodboard');
    expect(field.props.value).toBe('Hello');
    expect(field.props.maxLength).toBe(5000);
    fireEvent.changeText(field, 'Teak');
    fireEvent.press(screen.getAllByLabelText('Done').at(-1)!);
    expect(await sent()).toEqual([
      { op: 'update', id: id(11), fields: { props: { text: 'Teak', size: 'm', colour: 'ink' } } },
    ]);
    screen.unmount();
    await open([el(11)]);
    select('Shape');
    fireEvent.press(screen.getAllByLabelText('More options').at(-1)!);
    expect(screen.queryByText('Edit words')).toBeNull();
  });

  it('moves and resizes by buttons, for anyone who cannot drag', async () => {
    await open([el(11)]);
    select('Shape');
    fireEvent.press(screen.getAllByLabelText('More options').at(-1)!);
    fireEvent.press(screen.getByText('Move or resize'));
    fireEvent.press(screen.getByLabelText('Move right'));
    fireEvent.press(screen.getByLabelText('Move down'));
    fireEvent.press(screen.getByLabelText('Make larger'));
    expect(await sent()).toEqual([
      { op: 'update', id: id(11), fields: { x: 20, y: 0 } },
      { op: 'update', id: id(11), fields: { x: 20, y: 20 } },
      { op: 'update', id: id(11), fields: { w: 110, h: 110 } },
    ]);
  });

  it('a sheet keeps the selected item in the upper half of the canvas', async () => {
    await open([el(11), el(12, { y: 900 })]);
    fireEvent(screen.getByTestId('canvas-area'), 'layout', {
      nativeEvent: { layout: { x: 0, y: 0, width: 390, height: 600 } },
    });
    fireEvent.press(screen.getByLabelText('Layers'));
    fireEvent.press(screen.getAllByText('Shape')[0]!);
    const top = () =>
      (
        StyleSheet.flatten(screen.getByTestId('canvas-mini').props.style as object) as {
          top: number;
        }
      ).top;
    const before = top();
    fireEvent.press(screen.getAllByLabelText('More options').at(-1)!);
    expect(top()).toBeLessThan(before);
    expect(top()).toBeLessThan(300);
    // The room is measured, not guessed: a narrow canvas still holds the whole toolbar.
    fireEvent(screen.getByTestId('canvas-area'), 'layout', {
      nativeEvent: { layout: { x: 0, y: 0, width: 160, height: 600 } },
    });
    const at = StyleSheet.flatten(screen.getByTestId('canvas-mini').props.style as object) as {
      left: number;
    };
    expect(at.left + 3 * MINI_TARGET).toBeLessThanOrEqual(160);
  });

  it('a viewer who picks an item gets no small toolbar', async () => {
    await open([el(11)], 'viewer');
    fireEvent.press(screen.getByLabelText('More options'));
    fireEvent.press(screen.getByText('Layers'));
    fireEvent.press(screen.getAllByText('Shape')[0]!);
    expect(screen.queryByTestId('canvas-mini')).toBeNull();
  });

  it('More never lists again what already stands on the screen', async () => {
    await open([el(11)]);
    fireEvent.press(screen.getByLabelText('More options'));
    expect(screen.getByText('Comments')).toBeTruthy();
    // The one in the toolbar; the sheet adds none.
    expect(screen.getAllByText('Layers')).toHaveLength(1);
    screen.unmount();
    mockWidth = 834;
    await open([el(11)]);
    fireEvent.press(screen.getByLabelText('More options'));
    for (const t of ['Layers', 'Comments', 'Versions'])
      expect(screen.getAllByText(t)).toHaveLength(1);
  });

  it('a locked item is not moved, and says so', async () => {
    await open([el(11, { locked: true })]);
    select('Shape · locked');
    fireEvent.press(screen.getAllByLabelText('More options').at(-1)!);
    expect(screen.getByText(POLISH_WORDS.lockedItem)).toBeTruthy();
    fireEvent.press(screen.getByText('Move or resize'));
    expect(screen.queryByLabelText('Move right')).toBeNull();
  });

  it('something copied can be pasted from the toolbar', async () => {
    mockOn = [...ALL, 'smc_canvas_edit'];
    await open([el(11)]);
    expect(screen.queryByLabelText(CANVAS_EDIT.paste)).toBeNull();
    select('Shape');
    fireEvent.press(screen.getAllByLabelText('More options').at(-1)!);
    fireEvent.press(screen.getByText(CANVAS_EDIT.copy));
    fireEvent.press(screen.getByLabelText(CANVAS_EDIT.paste));
    expect(await sent()).toEqual([expect.objectContaining({ op: 'create' })]);
  });

  it('"Plan this" is in More, for someone who may change the canvas', async () => {
    mockOn = [...ALL, 'board_brief', 'plan_generation'];
    await open([el(11)]);
    fireEvent.press(screen.getByLabelText('More options'));
    expect(screen.getByText(CANVAS_WORDS.planThis)).toBeTruthy();
    screen.unmount();
    await open([el(11)], 'viewer');
    fireEvent.press(screen.getByLabelText('More options'));
    expect(screen.queryByText(CANVAS_WORDS.planThis)).toBeNull();
  });

  it('a tablet has the tools down the left and the panels along the bottom', async () => {
    mockWidth = 834;
    mockOn = ['canvas_phone', 'smc_canvas_polish'];
    await open([el(11)]);
    const bars = screen.getAllByTestId('canvas-tools');
    expect(bars).toHaveLength(2);
    expect(StyleSheet.flatten(bars[0]!.props.style as object)).toMatchObject({ width: 80 });
    for (const t of ['Edit', 'Layers', 'Comments', 'Versions'])
      expect(screen.getByLabelText(t)).toBeTruthy();
    fireEvent.press(screen.getByLabelText('Comments'));
    expect(screen.getByTestId('canvas-dock')).toBeTruthy();
    fireEvent.press(screen.getByLabelText('Edit'));
    expect(screen.queryByTestId('canvas-dock')).toBeNull();
  });
});

describe('where the small toolbar stands', () => {
  const area = { w: 390, h: 600 };
  it('above the item, below it near the top, and always whole inside the canvas', () => {
    const mid = miniBarAt({ x: 100, y: 300, w: 100, h: 100 }, area, 3);
    expect(mid.top + MINI_TARGET).toBeLessThan(300);
    expect(miniBarAt({ x: 100, y: 10, w: 100, h: 100 }, area, 3).top).toBeGreaterThan(110);
    for (const r of [
      { x: -500, y: -500, w: 10, h: 10 },
      { x: 900, y: 900, w: 10, h: 10 },
      { x: -50, y: -50, w: 900, h: 900 },
    ]) {
      const at = miniBarAt(r, area, 3);
      expect(at.left).toBeGreaterThanOrEqual(0);
      expect(at.top).toBeGreaterThanOrEqual(0);
      expect(at.left + at.width).toBeLessThanOrEqual(area.w);
      expect(at.top + MINI_TARGET).toBeLessThanOrEqual(area.h);
    }
  });
});
