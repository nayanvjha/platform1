import type { MoodboardAssistState } from '@tatva/contracts';
import { act, fireEvent, screen } from '@testing-library/react-native';
import { ASSIST as W } from '@/components/canvas/board/assist-copy';
import { BoardHub } from '@/components/canvas/board/BoardHub';
import { wrap } from '@/components/canvas/test-utils';

/** MB-08 on the phone, on made-up answers: no model is called. */
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const AT = `/canvas/documents/${uuid(80)}/assist`;
let mockOn = true;
jest.mock('@/lib/features', () => ({
  ...jest.requireActual<object>('@/lib/features'),
  useFeatures: () => ({}),
  featureOn: (_f: unknown, name: string) =>
    mockOn && ['mvx_moodboard_assist', 'canvas_interior_tools'].includes(name),
}));
const mockRequest = jest.fn<Promise<unknown>, [string, { method?: string; body?: object }]>();
jest.mock('@/lib/api', () => {
  class ApiError extends Error {
    status: number;
    code: string;
    details: object;
    constructor(status: number, code: string, details: object = {}) {
      super(code);
      this.status = status;
      this.code = code;
      this.details = details;
    }
  }
  return {
    ApiError,
    NetworkError: class extends Error {},
    api: { request: (p: string, o: { method?: string; body?: object }) => mockRequest(p, o) },
  };
});
const { ApiError } = jest.requireMock<{
  ApiError: new (s: number, c: string, d?: object) => Error;
}>('@/lib/api');
let mockStatus: object;
const mockReload = jest.fn();
jest.mock('@/lib/ai', () => ({
  ...jest.requireActual<object>('@/lib/ai'),
  useAiStatus: () => ({ status: mockStatus, failed: false, reload: mockReload }),
}));
const mockFirstUse = jest.fn();
jest.mock('@/components/ai/useAiConsent', () => ({
  useAiConsent: () => ({ sheet: { visible: false }, openFirstUse: mockFirstUse }),
}));
jest.mock('@/components/ai/AIConsentSheet', () => ({ AIConsentSheet: () => null }));
jest.mock('expo-crypto', () => ({ randomUUID: () => 'key' }));

const NOTICE = W.notice as MoodboardAssistState['notice'];
const direction = (name: string) => ({
  name,
  palette: [
    { hex: '#c8b89a', name: 'Sand' },
    { hex: '#55604a', name: 'Olive' },
  ],
  materials: ['oak'],
  furniture: ['sofa'],
  why: 'Built from your brief for the living room, led by sand.',
  picks: { saves: [uuid(1)], products: [uuid(2), uuid(3)] },
});
const state = (o: Partial<MoodboardAssistState> = {}): MoodboardAssistState => ({
  run_id: uuid(7),
  brief: { room: 'kitchen' },
  status: 'done',
  message: 'Ready',
  notice: NOTICE,
  directions: [direction('Sand and oak'), direction('Olive and cane')],
  applied_direction: null,
  ...o,
});
const save = (n: number) => ({
  source: 'board_item',
  id: uuid(n),
  title: `TEST save ${n}`,
  file_id: null,
  hex: '#c8b89a',
  credit: null,
  made_with_ai: false,
});
const status = (o: { required?: boolean; remaining?: number; enabled?: boolean } = {}) => ({
  consent: { required: o.required ?? false },
  capabilities: {
    moodboard: {
      enabled: o.enabled ?? true,
      remaining: o.remaining ?? 7,
      reset_at: '2027-01-01T06:00:00Z',
    },
  },
});
const made = { version: 6, elements: [{ id: uuid(30) }] };
const mockFilled = jest.fn();
const mockUndo = jest.fn();
let answers: Record<string, unknown>;
const flush = () =>
  act(async () => {
    for (let i = 0; i < 6; i++) await Promise.resolve();
  });
const open = async (o: { offline?: boolean; pending?: object[]; version?: number } = {}) => {
  wrap(
    <BoardHub
      id={uuid(80)}
      offline={o.offline ?? false}
      selected={[]}
      canvas={
        {
          doc: {
            scene: new Map(),
            files: new Map(),
            version: o.version ?? 5,
            pending: o.pending ?? [],
            sending: [],
          },
          declared: new Map(),
          canEdit: true,
          filled: mockFilled,
          fillUndoable: true,
          undo: mockUndo,
        } as unknown as React.ComponentProps<typeof BoardHub>['canvas']
      }
    />,
  );
  fireEvent.press(screen.getByTestId('hub-assist'));
  await flush();
};
const press = async (label: string) => {
  fireEvent.press(screen.getByLabelText(label));
  await flush();
};
const writes = () => mockRequest.mock.calls.filter(([, o]) => o.method === 'POST');

beforeEach(() => {
  jest.clearAllMocks();
  mockOn = true;
  mockStatus = status();
  answers = {
    [AT]: { run: null },
    [`/canvas/documents/${uuid(80)}/import-candidates?tab=boards`]: {
      tab: 'boards',
      data: Array.from({ length: 14 }, (_, i) => save(i + 1)),
    },
    [`POST ${AT}`]: { run_id: uuid(7) },
    [`${AT}/${uuid(7)}`]: state(),
    [`${AT}/${uuid(7)}/preview/0`]: {
      items: [{ x: 0, y: 0, w: 160, h: 200, name: 'Sand', hex: '#c8b89a', picture_url: null }],
    },
    [`${AT}/${uuid(7)}/preview/1`]: {
      items: [{ x: 0, y: 0, w: 160, h: 200, name: 'Olive', hex: '#55604a', picture_url: null }],
    },
    [`POST ${AT}/${uuid(7)}/apply`]: made,
  };
  mockRequest.mockImplementation((p, o) => {
    const a = answers[o.method ? `${o.method} ${p}` : p];
    return a instanceof Error ? Promise.reject(a) : Promise.resolve(a);
  });
});
afterEach(() => jest.useRealTimers());

it('is not there while its switch is off', () => {
  mockOn = false;
  wrap(
    <BoardHub
      id={uuid(80)}
      offline={false}
      selected={[]}
      canvas={
        {
          doc: { scene: new Map(), files: new Map() },
          canEdit: true,
        } as unknown as React.ComponentProps<typeof BoardHub>['canvas']
      }
    />,
  );
  expect(screen.queryByTestId('hub-assist')).toBeNull();
});

it('asks with the brief and six saves, waits honestly, then shows the directions', async () => {
  jest.useFakeTimers();
  await open();
  expect(screen.getByText(NOTICE)).toBeOnTheScreen();
  expect(screen.getByText(W.picked(6))).toBeOnTheScreen();
  await press('Kitchen');
  await press('Blue');
  await press(W.suggest);
  expect(writes()[0]![1].body).toEqual({
    brief: { room: 'kitchen', avoid_colours: ['#2f5d9b'] },
    save_item_ids: [1, 2, 3, 4, 5, 6].map(uuid),
  });
  expect(screen.getByText('Reading your saves')).toBeOnTheScreen();
  await act(async () => {
    await jest.advanceTimersByTimeAsync(2000);
  });
  expect(screen.getAllByTestId('assist-direction')).toHaveLength(2);
  expect(
    screen.getByLabelText(/^Direction Sand and oak, palette Sand, Olive, 3 items/),
  ).toBeOnTheScreen();
});

// MB-08 AC-6: ten trials over both directions and different document versions.
it.each(Array.from({ length: 10 }, (_, i) => [i + 1, i % 2, 5 + i * 3]))(
  'the last run is here without a new one; preview writes nothing; Apply is one step (trial %i)',
  async (_trial, direction_, version) => {
    const name = ['Sand and oak', 'Olive and cane'][direction_]!;
    answers[AT] = { run: state() };
    await open({ version });
    expect(screen.getByText(W.recent)).toBeOnTheScreen();
    await press(`${W.preview} ${name}`);
    expect(screen.getByText(W.previewNote)).toBeOnTheScreen();
    await press(W.discard);
    expect(writes()).toHaveLength(0);
    expect(mockFilled).not.toHaveBeenCalled();
    await press(`${W.preview} ${name}`);
    await press(W.apply);
    expect(writes()).toHaveLength(1);
    expect(writes()[0]![1].body).toEqual({ direction: direction_, base_version: version });
    expect(mockFilled).toHaveBeenCalledTimes(1);
    expect(mockFilled).toHaveBeenCalledWith([], made);
    await press(W.undo);
    expect(mockUndo).toHaveBeenCalledTimes(1);
  },
);

it('waits for unsaved changes before laying picks on the moodboard', async () => {
  answers[AT] = { run: state() };
  await open({ pending: [{}] });
  await press(`${W.preview} Olive and cane`);
  await press(W.apply);
  expect(screen.getByText(W.saveFirst)).toBeOnTheScreen();
  expect(writes()).toHaveLength(0);
});

it('consent first, then the limit, a failed run and no connection each say so', async () => {
  mockStatus = status({ required: true });
  await open();
  expect(screen.queryByTestId('assist-suggest')).toBeNull();
  await press(W.consent);
  expect(mockFirstUse).toHaveBeenCalled();
  screen.unmount();

  mockStatus = status({ remaining: 0 });
  await open();
  expect(
    screen.getByText(/^You have used this month's Tatva AI allowance\. It resets on /),
  ).toBeOnTheScreen();
  expect(screen.getByTestId('assist-suggest')).toBeDisabled();
  screen.unmount();

  mockStatus = status();
  answers[`POST ${AT}`] = new ApiError(429, 'AI_LIMIT_REACHED', {
    reset_at: '2027-01-01T06:00:00Z',
  });
  await open();
  await press(W.suggest);
  expect(screen.getByText(/^You have used this month's Tatva AI allowance/)).toBeOnTheScreen();
  screen.unmount();

  answers[AT] = { run: state({ status: 'failed', message: W.failed, directions: [] }) };
  await open();
  expect(screen.getByText(W.failed)).toBeOnTheScreen();
  expect(screen.getByLabelText(W.retry)).toBeEnabled();
  screen.unmount();

  await open({ offline: true });
  expect(screen.getByText(W.offline)).toBeOnTheScreen();
  expect(screen.getByTestId('assist-suggest')).toBeDisabled();
});
