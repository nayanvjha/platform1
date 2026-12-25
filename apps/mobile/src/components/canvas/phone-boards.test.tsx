import type { CanvasElement, CanvasTemplate } from '@tatva/contracts';
import {
  act,
  fireEvent,
  render as mount,
  screen,
  waitFor,
  within,
} from '@testing-library/react-native';
import { router } from 'expo-router';
import type { ReactElement } from 'react';
import { BackHandler, Image, StyleSheet, useWindowDimensions } from 'react-native';
import { State } from 'react-native-gesture-handler';
import { fireGestureHandler, getByGestureTestId } from 'react-native-gesture-handler/jest-utils';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { fitRect } from '@/lib/canvas/viewport';
import type { KeptDoc } from '@/lib/canvas/store';
import { CanvasScreen } from './CanvasScreen';
import { planBody } from './PlanThisSheet';
import { TemplatesScreen } from './TemplatesScreen';

/** SMC-06 PR A: templates, fill from a board, "Plan this" and the restore question on the phone. */
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const DOC = id(1);
const PROJECT = id(2);
const mockBoard = id(3);
const mockSecond = id(4);

const render = (ui: ReactElement) =>
  mount(
    <SafeAreaProvider
      initialMetrics={{
        frame: { x: 0, y: 0, width: 390, height: 844 },
        insets: { top: 47, left: 0, right: 0, bottom: 34 },
      }}
    >
      {ui}
    </SafeAreaProvider>,
  );

let mockOn: string[] = [];
let mockKept: KeptDoc | null = null;
const mockFn = () => jest.fn<Promise<unknown>, unknown[]>();
const mockApi = {
  read: mockFn(),
  threads: mockFn(),
  versions: mockFn(),
  ops: mockFn(),
  briefs: mockFn(),
  toPlan: mockFn(),
  fillFromBoard: mockFn(),
  templates: mockFn(),
  template: mockFn(),
  applyTemplate: mockFn(),
};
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
const mockUploads = {
  stuck: 0,
  gone: false,
  sending: false,
  add: jest.fn(() => Promise.resolve()),
  retry: jest.fn(),
  remove: jest.fn(),
};
const mockUse = jest.fn<typeof mockUploads, unknown[]>(() => mockUploads);
jest.mock('@/lib/canvas/uploads', () => ({
  useCanvasUploads: (...a: unknown[]) => mockUse(...a),
}));
const mockPicked = { uri: 'x', width: 1, height: 1, mimeType: null, fileSize: null };
const mockUpload = jest.fn(() => Promise.reject(new Error('not used')));
jest.mock('@/lib/upload', () => ({
  pickImage: () => Promise.resolve(mockPicked),
  uploadFile: () => mockUpload(),
}));
let mockIds = 0;
jest.mock('expo-crypto', () => ({ randomUUID: () => `key-${++mockIds}` }));
jest.mock('@/lib/canvas/store', () => ({
  readKeptDoc: () => Promise.resolve(mockKept),
  writeKeptDoc: (_id: string, v: KeptDoc) => (mockKept = v),
  dropKeptDoc: () => (mockKept = null),
}));
jest.mock('@/lib/features', () => ({
  ...jest.requireActual<object>('@/lib/features'),
  useFeatures: () => ({}),
  featureOn: (_f: unknown, name: string) => mockOn.includes(name),
}));
jest.mock('@/lib/boards', () => ({
  boardsApi: {
    list: () =>
      Promise.resolve({
        data: [
          { id: mockBoard, name: 'Living room ideas' },
          { id: mockSecond, name: 'Kitchen ideas' },
        ],
      }),
  },
}));
jest.mock('@/lib/session/store', () => ({
  ...jest.requireActual<object>('@/lib/session/store'),
  sessionStore: { get: () => Promise.resolve('a-session') },
}));
jest.mock('@/lib/connection', () => ({
  ...jest.requireActual<object>('@/lib/connection'),
  useIsOffline: () => false,
}));
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn(), back: jest.fn() },
  useLocalSearchParams: () => ({}),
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
const place = (n: number, o: Partial<CanvasElement> = {}) =>
  el(n, {
    type: 'frame',
    props: { name: 'Sofa', slot: { label: 'Sofa', kind_hint: 'image' } },
    ...o,
  });
const open = async (elements: CanvasElement[], role = 'owner', openPlan = false) => {
  mockApi.read.mockResolvedValue({
    document: { id: DOC, title: 'Our home', version: 4, role, project_id: PROJECT },
    elements,
  });
  render(<CanvasScreen id={DOC} openPlan={openPlan} />);
  await screen.findByText('Our home');
};
const pick = (field: RegExp, option: string) => {
  fireEvent.press(screen.getByLabelText(field));
  fireEvent.press(screen.getByRole('radio', { name: option }));
};

/** An answer arrives, and what waited for it has run. */
const arrive = (answer: () => void) =>
  act(() => {
    answer();
    return Promise.resolve();
  });
const isOff = (field: RegExp) =>
  (screen.getByLabelText(field).props.accessibilityState as { disabled?: boolean })?.disabled;

const ALL = ['canvas_phone', 'smc_phone_boards', 'smc_templates', 'board_brief', 'plan_generation'];
beforeEach(() => {
  mockOn = ALL;
  mockKept = null;
  mockWidth = 390;
  Object.assign(mockUploads, { stuck: 0, gone: false, sending: false });
  [mockUploads.add, mockUploads.retry, mockUploads.remove, mockUse, mockUpload].forEach((f) =>
    f.mockClear(),
  );
  Object.values(mockApi).forEach((f) => f.mockReset());
  mockApi.threads.mockResolvedValue({ data: [] });
  mockApi.versions.mockResolvedValue({ data: [] });
  mockApi.ops.mockResolvedValue({ version: 5, merged: false, elements: [] });
  jest.mocked(router.push).mockClear();
  jest.mocked(router.replace).mockClear();
});

describe('what the phone canvas offers', () => {
  it('each new button needs its own switches, and a viewer sees none', async () => {
    await open([el(11)]);
    expect(screen.getByLabelText('Templates')).toBeTruthy();
    expect(screen.getByLabelText('Plan this')).toBeTruthy();
    for (const [off, gone] of [
      ['smc_phone_boards', ['Templates', 'Plan this']],
      ['smc_templates', ['Templates']],
      ['board_brief', ['Plan this']],
      ['plan_generation', ['Plan this']],
    ] as const) {
      mockOn = ALL.filter((f) => f !== off);
      screen.unmount();
      await open([el(11)]);
      for (const name of gone) expect(screen.queryByLabelText(name)).toBeNull();
    }
    mockOn = ALL;
    screen.unmount();
    await open([el(11)], 'viewer');
    expect(screen.queryByLabelText('Templates')).toBeNull();
    expect(screen.queryByLabelText('Plan this')).toBeNull();
  });

  it('holding three items one after another selects them, and Align left lines them up', async () => {
    const items = [el(11, { x: 0, y: 0 }), el(12, { x: 40, y: 200 }), el(13, { x: 90, y: 400 })];
    await open(items);
    let win = { width: 0, height: 0 };
    let edge = { top: 0, bottom: 0 };
    const Size = () => {
      win = useWindowDimensions();
      edge = useSafeAreaInsets();
      return null;
    };
    render(<Size />);
    const v = fitRect(
      { x: 0, y: 0, w: 190, h: 500 },
      win.width,
      win.height - 180 - edge.top - edge.bottom,
    );
    screen.unmount();
    await open(items);
    for (const e of items)
      await act(async () => {
        const at = { x: v.x + (e.x + 50) * v.scale, y: v.y + (e.y + 50) * v.scale };
        fireGestureHandler(getByGestureTestId('canvas-long'), [
          { state: State.BEGAN, ...at },
          { state: State.ACTIVE, ...at },
          { state: State.END, ...at },
        ]);
        await Promise.resolve();
      });
    fireEvent.press(screen.getByLabelText('Align left'));
    await waitFor(() => expect(mockApi.ops).toHaveBeenCalledTimes(1), { timeout: 4000 });
    expect(mockApi.ops.mock.calls[0]).toEqual([
      DOC,
      4,
      [
        { op: 'update', id: id(12), fields: { x: 0 } },
        { op: 'update', id: id(13), fields: { x: 0 } },
      ],
    ]);
  });
});

describe('unsaved changes from earlier', () => {
  const kept = (): KeptDoc => ({
    version: 3,
    elements: [el(11)],
    pending: [{ op: 'update', id: id(11), fields: { x: 70 } }],
  });

  it('asks on opening; Restore saves them, Discard does not', async () => {
    mockKept = kept();
    await open([el(11)]);
    // On iOS a dialog opens one step after the page, once nothing else is closing (`TurnModal`).
    expect(await screen.findByText('You have unsaved changes from earlier')).toBeTruthy();
    fireEvent.press(screen.getByLabelText('Restore'));
    await waitFor(() => expect(mockApi.ops).toHaveBeenCalledTimes(1), { timeout: 4000 });
    expect(screen.queryByText('You have unsaved changes from earlier')).toBeNull();

    screen.unmount();
    mockApi.ops.mockClear();
    mockKept = kept();
    await open([el(11)]);
    fireEvent.press(await screen.findByLabelText('Discard'));
    expect(screen.queryByText('You have unsaved changes from earlier')).toBeNull();
    await waitFor(() => expect(mockKept!.pending).toEqual([]));
    expect(mockApi.ops).not.toHaveBeenCalled();
  });

  it('does not ask while the switch is off', async () => {
    mockOn = ['canvas_phone'];
    mockKept = kept();
    await open([el(11)]);
    expect(screen.queryByText('You have unsaved changes from earlier')).toBeNull();
  });
});

describe('Fill from board', () => {
  const planned = { assignments: [{ slot_id: id(20), item_id: id(30) }], slots_left: 1 };
  const made = el(31, { type: 'image', parent_id: id(20), file_id: id(40), props: {} });

  it('says what will happen, changes nothing until asked, then offers Keep or Undo', async () => {
    mockApi.fillFromBoard.mockImplementation((_d, _b, apply) =>
      Promise.resolve({
        ...planned,
        result: apply ? { version: 5, merged: false, elements: [place(20), made] } : null,
      }),
    );
    await open([place(20), place(21, { x: 200 })]);
    fireEvent.press(screen.getByLabelText('Templates'));
    await waitFor(() => screen.getByLabelText(/^Fill from a board/));
    await act(async () => Promise.resolve());
    pick(/^Fill from a board/, 'Living room ideas');
    await screen.findByText(
      '1 place will be filled and 1 will stay as it is. Nothing has changed yet.',
    );
    expect(mockApi.fillFromBoard.mock.calls).toEqual([[DOC, mockBoard, false]]);
    expect(screen.queryByTestId(`el-${id(31)}`)).toBeNull();

    fireEvent.press(screen.getByLabelText('Fill from board'));
    await screen.findByText('Filled from your board.');
    expect(mockApi.fillFromBoard.mock.calls[1]).toEqual([DOC, mockBoard, true]);
    expect(screen.getByTestId(`el-${id(31)}`)).toBeTruthy();
    // The server has it already, so nothing is sent again.
    expect(mockApi.ops).not.toHaveBeenCalled();

    // The sheet's Undo is the last of the two on screen (the canvas has its own in the bar).
    fireEvent.press(screen.getAllByLabelText('Undo').at(-1)!);
    expect(screen.queryByTestId(`el-${id(31)}`)).toBeNull();
    await waitFor(() => expect(mockApi.ops).toHaveBeenCalledTimes(1), { timeout: 4000 });
    expect(mockApi.ops.mock.calls[0]!.slice(0, 2)).toEqual([DOC, 5]);
    expect(mockApi.ops.mock.calls[0]![2]).toContainEqual({ op: 'delete', id: id(31) });
  });

  it('on a tablet, offers no Undo of the fill once something else has changed', async () => {
    mockWidth = 1024;
    mockApi.fillFromBoard.mockImplementation((_d, _b, apply) =>
      Promise.resolve({
        ...planned,
        result: apply ? { version: 5, merged: false, elements: [place(20), made] } : null,
      }),
    );
    await open([place(20), place(21, { x: 200 })]);
    fireEvent.press(screen.getByLabelText('Templates'));
    await waitFor(() => screen.getByLabelText(/^Fill from a board/));
    await act(async () => Promise.resolve());
    pick(/^Fill from a board/, 'Living room ideas');
    await screen.findByText(/^1 place will be filled/);
    fireEvent.press(screen.getByLabelText('Fill from board'));
    await screen.findByText('Filled from your board.');
    expect(screen.getAllByLabelText('Undo')).toHaveLength(2);
    // The canvas beside the sheet is still in use: its own Undo and Redo are two later changes.
    fireEvent.press(screen.getAllByLabelText('Undo')[0]!);
    expect(screen.getByText('Filled from your board.')).toBeTruthy();
    expect(screen.getAllByLabelText('Undo')).toHaveLength(1);
    fireEvent.press(screen.getByLabelText('Redo'));
    expect(screen.getByTestId(`el-${id(31)}`)).toBeTruthy();
    expect(screen.getAllByLabelText('Undo')).toHaveLength(1);
  });

  it('shows the plan of the board chosen last, whichever answer comes last', async () => {
    const answer: Record<string, { ok: (v: unknown) => void; no: (e: Error) => void }> = {};
    mockApi.fillFromBoard.mockImplementation(
      (_d, b) => new Promise((ok, no) => (answer[b as string] = { ok, no })),
    );
    await open([place(20), place(21, { x: 200 })]);
    fireEvent.press(screen.getByLabelText('Templates'));
    await waitFor(() => screen.getByLabelText(/^Fill from a board/));
    await act(async () => Promise.resolve());
    const two = '2 places will be filled and 0 will stay as they are. Nothing has changed yet.';
    const last = { assignments: planned.assignments, slots_left: 1, result: null };
    pick(/^Fill from a board/, 'Living room ideas');
    pick(/^Fill from a board/, 'Kitchen ideas');
    await arrive(() => answer[mockSecond]!.ok(last));
    const words = screen.getByText(/^1 place will be filled/);
    await arrive(() =>
      answer[mockBoard]!.ok({
        assignments: [...planned.assignments, { slot_id: id(21), item_id: id(32) }],
        slots_left: 0,
        result: null,
      }),
    );
    expect(words).toBeTruthy();
    expect(screen.getByText(/^1 place will be filled/)).toBeTruthy();
    expect(screen.queryByText(two)).toBeNull();

    // Nor does a late failure, and while the server writes no other board can be chosen.
    pick(/^Fill from a board/, 'Living room ideas');
    pick(/^Fill from a board/, 'Kitchen ideas');
    await arrive(() => answer[mockSecond]!.ok(last));
    await arrive(() => answer[mockBoard]!.no(new Error('late')));
    expect(screen.getByText(/^1 place will be filled/)).toBeTruthy();
    fireEvent.press(screen.getByLabelText('Fill from board'));
    expect(mockApi.fillFromBoard).toHaveBeenLastCalledWith(DOC, mockSecond, true);
    expect(isOff(/^Fill from a board/)).toBe(true);
    await arrive(() =>
      answer[mockSecond]!.ok({
        ...last,
        result: { version: 5, merged: false, elements: [place(20), made] },
      }),
    );
    expect(screen.getByText('Filled from your board.')).toBeTruthy();
    expect(screen.getByTestId(`el-${id(31)}`)).toBeTruthy();
  });

  it('a canvas with no places leads to the templates, in the same project', async () => {
    await open([el(11)]);
    fireEvent.press(screen.getByLabelText('Templates'));
    expect(screen.getByText(/This moodboard has no places to fill/)).toBeTruthy();
    await act(async () => Promise.resolve());
    fireEvent.press(screen.getByLabelText('Browse all templates'));
    expect(router.push).toHaveBeenCalledWith({
      pathname: '/canvases/templates',
      params: { project: PROJECT },
    });
  });
});

describe('Plan this', () => {
  const brief = (n: number, state: string) => ({
    run_id: id(n),
    document_id: DOC,
    state,
    fields: [{ id: 'f', kept: true, text: 'A calm living room' }],
    words_only_ids: [],
    used: false,
    version: 1,
  });

  it('SMC-26: a link opens the panel once, reads only, and not for a viewer', async () => {
    mockApi.briefs.mockResolvedValue({ items: [brief(51, 'approved')] });
    await open([el(11)], 'owner', true);
    await screen.findByLabelText('Start the plan');
    expect(mockApi.toPlan).not.toHaveBeenCalled();
    fireEvent.press(screen.getByLabelText('Close'));
    await waitFor(() => expect(screen.queryByLabelText('Start the plan')).toBeNull());
    screen.unmount();
    mockApi.briefs.mockClear();
    await open([el(11)], 'viewer', true);
    expect(mockApi.briefs).not.toHaveBeenCalled();
    screen.unmount();
    mockOn = ALL.filter((k) => k !== 'board_brief');
    await open([el(11)], 'owner', true);
    expect(mockApi.briefs).not.toHaveBeenCalled();
  });

  it('needs an approved brief first', async () => {
    mockApi.briefs.mockResolvedValue({ items: [brief(50, 'draft')] });
    await open([el(11)]);
    fireEvent.press(screen.getByLabelText('Plan this'));
    await screen.findByText('Approve a brief first');
    expect(screen.queryByLabelText('Start the plan')).toBeNull();
  });

  it('asks for the sizes the server names, sends what was typed and opens the plan', async () => {
    mockApi.briefs.mockResolvedValue({ items: [brief(50, 'draft'), brief(51, 'approved')] });
    mockApi.toPlan
      .mockResolvedValueOnce({
        status: 'needs_measurements',
        missing: [{ field: 'room_length_mm', reason: 'How long is the room inside?' }],
      })
      .mockResolvedValueOnce({
        status: 'ready',
        plan_id: id(60),
        placed: 2,
        left_out: [{ words: 'Swing', reason: 'No furniture like it yet' }],
        assumed: ['Ceiling height'],
      });
    await open([el(11)]);
    fireEvent.press(screen.getByLabelText('Plan this'));
    fireEvent.press(await screen.findByRole('radio', { name: 'Just one room' }));
    fireEvent.press(screen.getByLabelText('Start the plan'));
    await screen.findByText('How long is the room inside?');
    // Nothing typed: no size is named, and none is made up.
    expect(mockApi.toPlan.mock.calls[0]).toEqual([DOC, { brief_run_id: id(51), mode: 'one_room' }]);
    fireEvent.changeText(screen.getByLabelText(/Inside length/), '4200');
    fireEvent.changeText(screen.getByLabelText(/Inside width/), '3600');
    fireEvent.press(screen.getByLabelText('Start the plan'));
    await screen.findByText(/Your plan is ready/);
    expect(mockApi.toPlan.mock.calls[1]![1]).toEqual({
      brief_run_id: id(51),
      mode: 'one_room',
      measurements: { room: { type: 'living', length_mm: 4200, width_mm: 3600 } },
    });
    expect(screen.getByText('Swing: No furniture like it yet')).toBeTruthy();
    expect(screen.getByText(/please check: Ceiling height/)).toBeTruthy();
    fireEvent.press(screen.getByLabelText('Open the plan'));
    expect(router.push).toHaveBeenCalledWith({ pathname: '/plans/[id]', params: { id: id(60) } });
  });

  it('names a size only when both were typed, in the fields the web sends', () => {
    const s = { mode: 'whole_home' as const, room: 'living' as const, a: '9000', b: '' };
    expect(planBody('r', s)).toEqual({ brief_run_id: 'r', mode: 'whole_home' });
    expect(planBody('r', { ...s, b: '12000' }).measurements).toEqual({
      plot_width_mm: 9000,
      plot_depth_mm: 12000,
    });
  });
});

describe('the template gallery', () => {
  const t = (n: number, o: Partial<CanvasTemplate>): CanvasTemplate => ({
    id: id(n),
    title: `Template ${n}`,
    category: 'living',
    styles: [{ slug: 'calm', name: 'Calm' }],
    room_types: ['living'],
    page: { preset: 'a4', width_mm: 210, height_mm: 297 },
    slot_count: 1,
    ...o,
  });
  const living = t(70, { title: 'Quiet living room' });
  const kitchen = t(71, { title: 'Bright kitchen', category: 'kitchen', room_types: ['kitchen'] });
  beforeEach(() => {
    mockApi.templates.mockResolvedValue({ data: [living, kitchen] });
    mockApi.template.mockImplementation((tid) =>
      Promise.resolve({
        template: [living, kitchen].find((x) => x.id === tid),
        elements: [
          el(80, { type: 'frame', w: 210, h: 297, props: { name: 'Page', artboard: living.page } }),
          place(81, { parent_id: id(80) }),
          el(82, { type: 'image', parent_id: id(80), file_id: id(83), props: {} }),
        ],
      }),
    );
  });

  it('filters by room, and ranks by one of my boards when asked', async () => {
    render(<TemplatesScreen projectId={PROJECT} />);
    await screen.findByLabelText(/^Quiet living room/);
    expect(screen.getByLabelText(/^Bright kitchen/)).toBeTruthy();
    pick(/^Room:/, 'Kitchen');
    expect(screen.queryByLabelText(/^Quiet living room/)).toBeNull();
    expect(screen.getByLabelText(/^Bright kitchen/)).toBeTruthy();
    mockApi.templates.mockResolvedValue({
      data: [{ ...kitchen, matches: { styles: ['calm'], rooms: [] } }],
    });
    pick(/^Closest to my board:/, 'Living room ideas');
    await screen.findByText('Like your board: Calm');
    expect(mockApi.templates).toHaveBeenLastCalledWith(mockBoard);
  });

  it('shows the order for the board chosen last, and no old order while it is read', async () => {
    render(<TemplatesScreen projectId={PROJECT} />);
    await screen.findByLabelText(/^Quiet living room/);
    const answer: Record<string, (v: unknown) => void> = {};
    mockApi.templates.mockImplementation((b) => new Promise((r) => (answer[b as string] = r)));
    pick(/^Closest to my board:/, 'Living room ideas');
    // The choices stay; the cards of the old order do not.
    expect(screen.queryByLabelText(/^Quiet living room/)).toBeNull();
    pick(/^Closest to my board:/, 'Kitchen ideas');
    await arrive(() => answer[mockSecond]!({ data: [kitchen] }));
    expect(screen.getByLabelText(/^Bright kitchen/)).toBeTruthy();
    await arrive(() => answer[mockBoard]!({ data: [living] }));
    expect(screen.getByLabelText(/^Bright kitchen/)).toBeTruthy();
    expect(screen.queryByLabelText(/^Quiet living room/)).toBeNull();
  });

  it('a preview makes one new canvas in the project, even after a lost answer', async () => {
    mockApi.applyTemplate
      .mockRejectedValueOnce(new Error('lost'))
      .mockResolvedValueOnce({ id: id(90) });
    render(<TemplatesScreen projectId={PROJECT} />);
    fireEvent.press(await screen.findByLabelText(/^Quiet living room/));
    await screen.findByText('Places for 1 picture');
    // A template's pictures come through the template's own route: small on a card, large here.
    const uris = () =>
      screen
        .UNSAFE_getAllByType(Image)
        .flatMap((n) => n.props.source as { uri?: string } | { uri?: string }[])
        .map((s) => s?.uri ?? '');
    const picture = `/canvas/templates/${living.id}/files/${id(83)}?variant=`;
    await waitFor(() => expect(uris().some((u) => u.endsWith(`${picture}thumb`))).toBe(true));
    expect(uris().some((u) => u.endsWith(`${picture}display`))).toBe(true);
    expect(uris().some((u) => u.includes('/documents/'))).toBe(false);
    fireEvent.press(screen.getByLabelText('Use this template'));
    await screen.findByText(/That did not go through/);
    fireEvent.press(screen.getByLabelText('Use this template'));
    await waitFor(() =>
      expect(router.replace).toHaveBeenCalledWith({
        pathname: '/canvases/[id]',
        params: { id: id(90) },
      }),
    );
    const [first, second] = mockApi.applyTemplate.mock.calls as [string, string, string][];
    expect(first!.slice(0, 2)).toEqual([living.id, PROJECT]);
    expect(second).toEqual(first);
  });

  it('offers no way to use one outside a home project, and says so when none exist', async () => {
    render(<TemplatesScreen projectId={null} />);
    fireEvent.press(await screen.findByLabelText(/^Quiet living room/));
    await screen.findByText(/from a moodboard in a home project/);
    expect(screen.queryByLabelText('Use this template')).toBeNull();
    screen.unmount();
    mockApi.templates.mockResolvedValue({ data: [] });
    render(<TemplatesScreen projectId={PROJECT} />);
    await screen.findByText('No templates yet');
  });
});

describe('sheets beside the canvas on a tablet', () => {
  const panel = () => screen.queryByTestId('canvas-dock');
  // Templates is a tool; the other panels are listed under More options.
  const openPanel = (name: string) => {
    if (name === 'Templates') return fireEvent.press(screen.getByLabelText(name));
    fireEvent.press(screen.getByLabelText('More options'));
    fireEvent.press(screen.getByText(name));
  };

  it('stand at the side at 768 and 1024, and come from the bottom at 767 or with the switch off', async () => {
    for (const [width, on, beside] of [
      [768, ALL, true],
      [1024, ALL, true],
      [767, ALL, false],
      [1024, ['canvas_phone'], false],
    ] as const) {
      mockWidth = width;
      mockOn = [...on];
      await open([el(11)]);
      for (const name of ['Layers', 'Comments', 'Versions', ...(beside ? ['Templates'] : [])]) {
        openPanel(name);
        await act(async () => Promise.resolve());
        expect(panel() !== null).toBe(beside);
        if (beside) expect(within(panel()!).getByRole('header', { name })).toBeTruthy();
      }
      screen.unmount();
    }
  });

  it('take room from the canvas, which fits itself again, and Android back closes them first', async () => {
    const back = jest.spyOn(BackHandler, 'addEventListener');
    mockWidth = 1024;
    await open([el(11, { w: 1000, h: 100 })]);
    const scale = () => {
      // The page's own view: the nearest one round the item that is zoomed.
      for (let n = screen.getByTestId(`el-${id(11)}`).parent; n; n = n.parent) {
        const style = StyleSheet.flatten(n.props.style as object) as
          { transform?: object[] } | undefined;
        const t = style?.transform?.find((x) => 'scale' in x) as { scale: number } | undefined;
        if (t) return t.scale;
      }
      return undefined;
    };
    const wide = scale();
    openPanel('Layers');
    expect(panel()).not.toBeNull();
    expect(scale()).toBeCloseTo(fitRect({ x: 0, y: 0, w: 1000, h: 100 }, 1024 - 360, 583).scale);
    expect(scale()).toBeLessThan(wide!);
    const press = back.mock.calls
      .filter(([e]) => e === 'hardwareBackPress')
      .at(-1)![1] as () => boolean;
    let handled: boolean | null | undefined;
    act(() => {
      handled = press();
    });
    expect(handled).toBe(true);
    expect(panel()).toBeNull();
    expect(scale()).toBeCloseTo(wide!);
  });
});

describe('a photo that did not finish', () => {
  it('is named on the canvas with Retry and Remove', async () => {
    mockUploads.stuck = 1;
    await open([el(11)]);
    expect(screen.getByText("1 picture didn't finish uploading")).toBeTruthy();
    fireEvent.press(screen.getByLabelText('Retry'));
    expect(mockUploads.retry).toHaveBeenCalledTimes(1);
    fireEvent.press(screen.getByLabelText('Remove'));
    expect(mockUploads.remove).toHaveBeenCalledTimes(1);
  });

  it('that the phone no longer has asks for the picture again', async () => {
    Object.assign(mockUploads, { stuck: 2, gone: true });
    await open([el(11)]);
    expect(screen.getByText("2 pictures didn't finish uploading")).toBeTruthy();
    expect(screen.queryByLabelText('Retry')).toBeNull();
    fireEvent.press(screen.getByLabelText('Choose again'));
    await waitFor(() => expect(mockUploads.add).toHaveBeenCalledTimes(1));
    expect(mockUploads.remove).toHaveBeenCalledTimes(1);
  });

  it('is written down only with the switch on, for someone who may change the canvas', async () => {
    const enabled = () => mockUse.mock.calls.at(-1)!.slice(0, 2);
    await open([el(11)]);
    expect(enabled()).toEqual([DOC, true]);
    fireEvent.press(screen.getByLabelText('Photo'));
    await waitFor(() => expect(mockUploads.add).toHaveBeenCalledTimes(1));
    expect(mockUpload).not.toHaveBeenCalled();
    screen.unmount();

    mockOn = ['canvas_phone'];
    await open([el(11)]);
    expect(enabled()).toEqual([DOC, false]);
    fireEvent.press(screen.getByLabelText('Photo'));
    await waitFor(() => expect(mockUpload).toHaveBeenCalledTimes(1));
    screen.unmount();

    mockOn = ALL;
    await open([el(11)], 'viewer');
    expect(enabled()).toEqual([DOC, false]);
  });
});
