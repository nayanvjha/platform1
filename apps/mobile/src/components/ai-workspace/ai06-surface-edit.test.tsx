import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import { STAGE_SIDE } from './MaskEditor';
import {
  SURFACE_COPY,
  colourName,
  type SurfaceEditsRequest,
  type WorkspaceEdit,
  type WorkspaceProject,
  type WorkspaceSegment,
} from '@tatva/contracts';
import { State } from 'react-native-gesture-handler';
import { fireGestureHandler, getByGestureTestId } from 'react-native-gesture-handler/jest-utils';
import { Pressable, View } from 'react-native';
import { ApiError } from '@/lib/api';
import { wsId, wsProject, wsVersion } from '@/lib/testing/workspace-fixtures';
import { useSurfaceEdit } from './SurfaceEdit';

// AI-06: nothing is spent without the cost line and a press on "Make the preview"; one press is one
// request; a lost answer is the same press again.

const mockBoards = jest.fn<Promise<unknown>, []>();
const mockFromBoard = jest.fn<Promise<unknown>, [string]>();
const mockBoard = jest.fn<Promise<unknown>, [string]>();
jest.mock('@/lib/moodboards', () => ({
  moodboardsApi: { list: () => mockBoards(), fromBoard: (id: string) => mockFromBoard(id) },
}));
jest.mock('@/lib/canvas/api', () => ({
  canvasDocsApi: { read: (id: string) => mockBoard(id) },
}));
jest.mock('@/lib/session/store', () => ({ sessionStore: { get: () => Promise.resolve('token') } }));
jest.mock('@/components/ai/PrivateImage', () => ({ PrivateImage: () => null }));
jest.mock('@/lib/workspace', () => ({
  ...jest.requireActual<object>('@/lib/workspace'),
  workspaceApi: {
    finishes: () =>
      Promise.resolve({
        ok: true,
        data: {
          data: [
            { slug: 'teak', label: 'Teak', family: 'wood', surfaces: ['floor'] },
            { slug: 'kota', label: 'Kota stone', family: 'stone', surfaces: ['floor'] },
          ],
        },
      }),
  },
}));

const grid = { cols: 96, rows: 72, runs: [96 * 72] };
const segment = (label: string): WorkspaceSegment => ({
  label,
  file_id: wsId(91),
  score: 0.9,
  bounds: { x0: 0, y0: 0, x1: 1, y1: 1 },
  hit_grid: grid,
});
const base = wsVersion(2, { kind: 'ai_edit', is_current: true });
const result = wsVersion(3, { kind: 'ai_edit', source_version_id: base.id });

const project = (over: Partial<WorkspaceProject> = {}) =>
  wsProject({
    versions: [base, result],
    current_version_id: base.id,
    edits_state: 'on',
    edits: [],
    edit_uses: { remaining: 9 },
    segments: {
      state: 'ready',
      run_id: wsId(90),
      version_id: base.id,
      items: [segment('wall'), segment('floor')],
    },
    ...over,
  });

type Api = Parameters<typeof useSurfaceEdit>[0]['ws'];
const makeWs = () => ({
  startSurfaceEdits: jest.fn<Promise<unknown>, [SurfaceEditsRequest]>(),
  startSegments: jest.fn(),
  select: jest.fn(),
  restore: jest.fn(),
});

function Flow({
  p,
  ws,
  online = true,
  left = { remaining: 9, limit: 20 },
  onCompare = () => undefined,
  moodboards = false,
}: {
  p: WorkspaceProject;
  ws: ReturnType<typeof makeWs>;
  online?: boolean;
  left?: { remaining: number; limit: number } | null;
  onCompare?: (on: boolean) => void;
  moodboards?: boolean;
}) {
  const api = useSurfaceEdit({
    ws: ws as unknown as Api,
    online,
    withConsent: (run) => run(),
    askConsent: jest.fn(),
    reloadAi: () => undefined,
    onCompare,
    styleSlug: null,
    editsLeft: left,
    moodboards,
  });
  const pc = api.pieces(p);
  return (
    <View>
      <Pressable testID="open" onPress={() => api.start(base)} />
      {pc.canvas}
      {pc.settings()}
      {pc.footer}
      {pc.overlay}
    </View>
  );
}

const flush = () =>
  act(async () => {
    for (let i = 0; i < 10; i += 1) await Promise.resolve();
  });
async function open(p = project(), props: Partial<Parameters<typeof Flow>[0]> = {}) {
  const ws = makeWs();
  const view = render(<Flow p={p} ws={ws} {...props} />);
  fireEvent.press(screen.getByTestId('open'));
  await flush();
  return { ws, view };
}
const press = (id: string) => fireEvent.press(screen.getByTestId(id));
const radio = (name: string) => fireEvent.press(screen.getByRole('radio', { name }));
const GREEN = '#1e5a46';
const green = () => radio(colourName(GREEN));

const done = (over: Partial<WorkspaceEdit> = {}): WorkspaceEdit =>
  ({
    id: wsId(200),
    status: 'done',
    stage: 'saving',
    result_version_id: result.id,
    base_version_id: base.id,
    current_moved: true,
    failure_code: null,
    use_returned: false,
    surfaces: {
      uses: 1,
      changes: ['Walls: emerald'],
      early_light: false,
      colours: [{ surface: 'walls', chosen_hex: GREEN, measured_hex: '#2a6a55', close: true }],
    },
    ...over,
  }) as WorkspaceEdit;

describe('AI-06 surfaces and light: the cost comes first', () => {
  it('sends nothing until the member has seen the count and pressed Make the preview', async () => {
    const { ws } = await open();
    green();
    press('surface-preview');
    expect(ws.startSurfaceEdits).not.toHaveBeenCalled();
    expect(screen.getByTestId('surface-cost')).toHaveTextContent(
      'This uses 1 edit. 9 of 20 edits left.',
    );
    press('surface-not-now');
    expect(ws.startSurfaceEdits).not.toHaveBeenCalled();
  });

  // AI-06 AC-7: ten trials over the times of day.
  it.each(
    (
      [
        ['morning', 'daylight', 'golden_hour', 'evening', 'night'] as const,
        ['morning', 'daylight', 'golden_hour', 'evening', 'night'] as const,
      ] as const
    )
      .flat()
      .map((time, i) => [i + 1, time] as const),
  )(
    'names three uses for three changes, and a fourth is not taken (trial %i, %s)',
    async (_n, time) => {
      const { ws } = await open();
      green();
      radio(SURFACE_COPY.surfaces.floor);
      radio(SURFACE_COPY.floors.wood);
      expect(screen.queryByRole('radio', { name: 'Kota stone' })).toBeNull();
      radio('Teak');
      radio(SURFACE_COPY.tabLight);
      radio(SURFACE_COPY.times[time]);
      expect(screen.getByTestId('surface-line')).toHaveTextContent(/^This uses 3 edits\./);
      radio(SURFACE_COPY.tabSurfaces);
      radio(SURFACE_COPY.surfaces.ceiling);
      radio(SURFACE_COPY.ceilingLighter);
      expect(screen.getByTestId('surface-note')).toHaveTextContent(SURFACE_COPY.tooMany);
      ws.startSurfaceEdits.mockResolvedValue({
        ok: true,
        data: { edit_id: wsId(200), run_id: wsId(201), uses: 3 },
      });
      press('surface-preview');
      press('surface-make');
      await flush();
      const body = ws.startSurfaceEdits.mock.calls[0]![0];
      expect(body).toMatchObject({
        base_version_id: base.id,
        confirmed_uses: 3,
        surfaces: [
          { label: 'walls', colour_hex: GREEN },
          { label: 'floor', floor: 'wood', finish: 'teak' },
        ],
        light: { time_of_day: time, fixtures: 'auto' },
      });
    },
  );

  it('a double tap is one request', async () => {
    const { ws } = await open();
    ws.startSurfaceEdits.mockReturnValue(new Promise(() => undefined));
    green();
    press('surface-preview');
    const make = screen.getByTestId('surface-make');
    // Both taps land before the screen redraws, as two quick taps do.
    act(() => {
      fireEvent.press(make);
      fireEvent.press(make);
    });
    await flush();
    expect(ws.startSurfaceEdits).toHaveBeenCalledTimes(1);
  });

  it('a lost answer sends the very same press again; a new choice is a new press', async () => {
    const { ws } = await open();
    green();
    ws.startSurfaceEdits.mockResolvedValue({ ok: false, status: 0, code: 'NETWORK', details: {} });
    press('surface-preview');
    press('surface-make');
    await flush();
    expect(screen.getByTestId('surface-note')).toHaveTextContent(SURFACE_COPY.lost);
    press('surface-preview');
    await flush();
    const [a, b] = ws.startSurfaceEdits.mock.calls.map((c) => c[0]);
    expect(b).toEqual(a);
    radio(SURFACE_COPY.walls.wallpaper);
    press('surface-preview');
    press('surface-make');
    await flush();
    const last = ws.startSurfaceEdits.mock.calls[2]![0];
    expect(last.nonce).not.toBe(a!.nonce);
  });

  it('cannot be pressed with too few edits left, offline, or with a place not known', async () => {
    const a = await open(project(), { left: { remaining: 0, limit: 20 } });
    green();
    expect(screen.getByTestId('surface-preview')).toBeDisabled();
    a.view.unmount();
    const b = await open(project(), { online: false });
    green();
    expect(screen.getByTestId('surface-line')).toHaveTextContent(SURFACE_COPY.offline);
    expect(screen.getByTestId('surface-preview')).toBeDisabled();
    b.view.unmount();
    await open();
    radio(SURFACE_COPY.surfaces.ceiling);
    expect(screen.getByTestId('surface-place')).toHaveTextContent(SURFACE_COPY.notFound);
    radio(SURFACE_COPY.ceilingLighter);
    expect(screen.getByTestId('surface-preview')).toBeDisabled();
    expect(screen.getByTestId('surface-line')).toHaveTextContent(/Mark the area/);
  });

  it('finding surfaces asks for surfaces only, and says it spends nothing', async () => {
    const { ws } = await open(
      project({ segments: { state: 'none', run_id: null, version_id: null, items: [] } }),
    );
    ws.startSegments.mockResolvedValue({ ok: true, data: { run_id: wsId(5) } });
    expect(ws.startSegments).not.toHaveBeenCalled();
    press('surface-find');
    await flush();
    expect(ws.startSegments).toHaveBeenCalledWith({ version_id: base.id, surfaces: true });
    expect(ws.startSurfaceEdits).not.toHaveBeenCalled();
  });
});

describe('AI-06 surfaces and light: marking and the result', () => {
  it('sends the area marked by hand when finding is not set up', async () => {
    const { ws } = await open(project({ segments: undefined }));
    expect(screen.getByTestId('surface-place')).toHaveTextContent(SURFACE_COPY.notSetUp);
    green();
    press('surface-mark');
    press('surface-mark-cancel');
    expect(screen.queryByTestId('surface-mark-done')).toBeNull();
    press('surface-mark');
    act(() => {
      fireEvent(screen.getByTestId('ws-mask-stage'), 'layout', {
        nativeEvent: { layout: { x: 0, y: 0, width: 400 + 2 * STAGE_SIDE, height: 300 } },
      });
    });
    act(() => {
      fireGestureHandler(getByGestureTestId('ws-mask-paint'), [
        { state: State.BEGAN, x: STAGE_SIDE + 100, y: 150 },
        { state: State.ACTIVE, x: STAGE_SIDE + 100, y: 150 },
        { x: STAGE_SIDE + 300, y: 150 },
        { state: State.END, x: STAGE_SIDE + 300, y: 150 },
      ]);
    });
    press('surface-mark-done');
    ws.startSurfaceEdits.mockResolvedValue({ ok: false, status: 500, code: 'X', details: {} });
    press('surface-preview');
    press('surface-make');
    await flush();
    expect(ws.startSurfaceEdits.mock.calls[0]![0].surfaces[0]!.selection).toMatchObject({
      kind: 'brush',
    });
  });

  async function preview(edit: WorkspaceEdit) {
    const onCompare = jest.fn();
    const { ws, view } = await open(project(), { onCompare });
    ws.startSurfaceEdits.mockResolvedValue({
      ok: true,
      data: { edit_id: edit.id, run_id: wsId(201), uses: 1 },
    });
    green();
    press('surface-preview');
    press('surface-make');
    await flush();
    view.rerender(<Flow p={project({ edits: [edit] })} ws={ws} onCompare={onCompare} />);
    await flush();
    return { ws, onCompare };
  }

  it('shows both colours, and Apply makes the preview current without a new run', async () => {
    const { ws, onCompare } = await preview(done());
    expect(ws.select).toHaveBeenCalledWith({ kind: 'version', versionId: result.id });
    expect(onCompare).toHaveBeenLastCalledWith(true);
    expect(screen.getByText(SURFACE_COPY.youChose)).toBeTruthy();
    expect(screen.getByText(SURFACE_COPY.cameOutAs)).toBeTruthy();
    expect(screen.getByText(SURFACE_COPY.label)).toBeTruthy();
    expect(screen.getByTestId('honesty-label')).toBeTruthy();
    expect(screen.queryByTestId('surface-different')).toBeNull();
    ws.restore.mockResolvedValue({ ok: true, data: {} });
    press('surface-apply');
    await flush();
    expect(ws.restore).toHaveBeenCalledWith(result.id);
    expect(screen.getByTestId('surface-applied')).toBeTruthy();
    expect(ws.startSurfaceEdits).toHaveBeenCalledTimes(1);
  });

  it('a different colour is said, and Try again asks with the cost before anything runs', async () => {
    const e = done();
    e.surfaces!.colours[0]!.close = false;
    const { ws } = await preview(e);
    expect(screen.getByTestId('surface-different')).toHaveTextContent(SURFACE_COPY.different);
    press('surface-again');
    expect(screen.getByTestId('surface-cost')).toBeTruthy();
    expect(ws.startSurfaceEdits).toHaveBeenCalledTimes(1);
    press('surface-make');
    await flush();
    const [a, b] = ws.startSurfaceEdits.mock.calls.map((c) => c[0]);
    expect(b!.nonce).not.toBe(a!.nonce);
  });

  it('Reset goes back to the picture it started from and spends nothing', async () => {
    const { ws } = await preview(done());
    press('surface-reset');
    expect(ws.select).toHaveBeenLastCalledWith({ kind: 'version', versionId: base.id });
    expect(ws.restore).not.toHaveBeenCalled();
    expect(ws.startSurfaceEdits).toHaveBeenCalledTimes(1);
  });

  it('a failure says no edit was used', async () => {
    await preview(
      done({ status: 'failed', result_version_id: null, use_returned: true, surfaces: undefined }),
    );
    expect(screen.getByTestId('surface-failed')).toHaveTextContent(SURFACE_COPY.failed);
  });

  it('shows Vastu lines as words above the colours, and light is marked Early', async () => {
    await open(
      project({
        settings: { vastu: 'on' },
        vastu: { lines: ['Light colours suit a north wall.'] } as WorkspaceProject['vastu'],
      }),
    );
    expect(screen.getByTestId('surface-vastu-line')).toHaveTextContent(/north wall/);
    radio(SURFACE_COPY.tabLight);
    expect(screen.getByTestId('surface-early')).toBeTruthy();
  });
});

describe('AI-06 FR-2 a moodboard gives the colours', () => {
  const RUST = '#aa5533';
  const doc = (n: number, title: string) => ({ id: wsId(n), title });
  const full = (n: number, title: string, hexes: string[]) => ({
    document: doc(n, title),
    elements: hexes.map((hex) => ({ type: 'swatch', props: { name: 'x', hex } })),
  });
  beforeEach(() => {
    mockBoards.mockReset();
    mockBoard.mockReset();
  });
  const tap = async (id: string) => {
    press(id);
    await flush();
  };

  it('offers the moodboard the design came from, and its colour goes on the wall', async () => {
    mockBoard.mockResolvedValue(full(70, 'TEST Calm living', [RUST]));
    const p = project();
    const { ws } = await open(
      {
        ...p,
        references: [
          { id: wsId(71), role: 'style', analysis: null, source: { document_id: wsId(70) } },
        ] as unknown as WorkspaceProject['references'],
      },
      { moodboards: true },
    );
    expect(mockBoard).toHaveBeenCalledWith(wsId(70));
    expect(screen.getByText(SURFACE_COPY.fromMoodboard('TEST Calm living'))).toBeTruthy();
    fireEvent.press(
      within(screen.getByTestId('surface-moodboard-colours')).getByRole('radio', {
        name: colourName(RUST),
      }),
    );
    press('surface-preview');
    ws.startSurfaceEdits.mockReturnValue(new Promise(() => undefined));
    await tap('surface-make');
    expect(ws.startSurfaceEdits.mock.calls[0]![0].surfaces).toEqual([
      expect.objectContaining({ label: 'walls', colour_hex: RUST }),
    ]);
  });

  it('offers a choice, and no error, when the moodboard of the design was deleted since', async () => {
    mockBoard.mockRejectedValue(new ApiError('NOT_FOUND', 404, 'r'));
    await open(
      {
        ...project(),
        references: [
          { id: wsId(71), role: 'style', analysis: null, source: { document_id: wsId(70) } },
        ] as unknown as WorkspaceProject['references'],
      },
      { moodboards: true },
    );
    expect(mockBoard).toHaveBeenCalledWith(wsId(70));
    expect(screen.queryByTestId('surface-moodboard-failed')).toBeNull();
    expect(screen.getByText(SURFACE_COPY.moodboard)).toBeTruthy();
  });

  it('lets the member choose a moodboard, and says when it has no colours', async () => {
    mockBoards.mockResolvedValue({ data: [doc(70, 'TEST Calm living')] });
    mockBoard.mockResolvedValue(full(70, 'TEST Calm living', []));
    await open(project(), { moodboards: true });
    expect(mockBoards).not.toHaveBeenCalled();
    await tap('surface-moodboard-choose');
    await tap(`surface-moodboard-${wsId(70)}`);
    expect(screen.getByTestId('surface-moodboard-empty')).toBeTruthy();
  });

  it('offers a board made from a design too, and opens it as a moodboard when chosen', async () => {
    mockBoards.mockResolvedValue({
      data: [],
      board_stubs: [{ kind: 'board_stub', board_id: wsId(80), title: 'TEST From a design' }],
    });
    mockFromBoard.mockRejectedValueOnce(new Error('lost'));
    mockFromBoard.mockResolvedValue({ document_id: wsId(81), skipped: [] });
    mockBoard.mockResolvedValue(full(81, 'TEST From a design', [RUST]));
    await open(project(), { moodboards: true });
    await tap('surface-moodboard-choose');
    await tap(`surface-moodboard-${wsId(80)}`);
    expect(screen.getByTestId('surface-moodboard-not-opened')).toBeTruthy();
    await tap(`surface-moodboard-${wsId(80)}`);
    expect(mockFromBoard).toHaveBeenLastCalledWith(wsId(80));
    expect(mockBoard).toHaveBeenCalledWith(wsId(81));
    expect(screen.getByText(SURFACE_COPY.fromMoodboard('TEST From a design'))).toBeTruthy();
  });

  it('says a failure and reads again, and is not offered while moodboards are off', async () => {
    mockBoards.mockRejectedValueOnce(new Error('lost')).mockResolvedValue({ data: [] });
    await open(project(), { moodboards: true });
    await tap('surface-moodboard-choose');
    await tap('surface-moodboards-failed-retry');
    expect(screen.getByTestId('surface-moodboards-none')).toBeTruthy();
    screen.unmount();
    await open();
    expect(screen.queryByTestId('surface-moodboard')).toBeNull();
  });
});
