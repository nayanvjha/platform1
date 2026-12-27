import type { CanvasElement, CanvasOp } from '@tatva/contracts';
import { act, fireEvent, screen } from '@testing-library/react-native';
import { Animated } from 'react-native';
import { BoardHub } from '@/components/canvas/board/BoardHub';
import { PALETTE as W } from '@/components/canvas/board/palette-copy';
import { wrap } from '@/components/canvas/test-utils';

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

/** MB-05 on the phone. Pictures and finishes are TEST FIXTURES. */
jest.mock('@/lib/features', () => ({
  ...jest.requireActual<object>('@/lib/features'),
  useFeatures: () => ({}),
  featureOn: (_f: unknown, name: string) => name === 'mvx_moodboard_palette',
}));
const mockRequest = jest.fn<Promise<unknown>, [string, { method?: string; body?: object }]>();
jest.mock('@/lib/api', () => {
  class ApiError extends Error {
    code = 'NOT_FOUND';
  }
  return {
    ApiError,
    NetworkError: class extends Error {},
    api: { request: (p: string, o: { method?: string; body?: object }) => mockRequest(p, o) },
  };
});
let mockReduced = false;
jest.mock('@/lib/use-reduced-motion', () => ({
  useReducedMotion: () => mockReduced,
  usePhoneReducedMotion: () => mockReduced,
}));
/** The preview is a picture for the eye only, so it is out of the accessibility tree. */
const hidden = (id: string) => screen.queryByTestId(id, { includeHiddenElements: true });
let mockN = 0;
jest.mock('expo-crypto', () => ({ randomUUID: () => `new-${mockN++}` }));
const mockCopy = jest.fn((_s: string) => Promise.resolve(true));
jest.mock('expo-clipboard', () => ({ setStringAsync: (s: string) => mockCopy(s) }));
jest.mock('@/components/canvas/CanvasImage', () => ({ CanvasImage: () => null }));

const el = (n: number, type: CanvasElement['type'], props: object, o: object = {}) =>
  ({
    id: uuid(n),
    type,
    parent_id: null,
    z: n,
    x: n * 120,
    y: 0,
    w: 100,
    h: 100,
    rotation: 0,
    locked: false,
    version: 1,
    file_id: null,
    props,
    ...o,
  }) as CanvasElement;
const ELS = [
  el(1, 'image', { file_id: uuid(90), alt: 'TEST photo' }),
  el(2, 'shape', { shape: 'rectangle', fill: 'sage' }),
  el(3, 'shape', { shape: 'rectangle', fill: 'clay' }, { locked: true }),
  el(4, 'swatch', { hex: '#aa3322', name: 'Red' }),
];
const mockApply = jest.fn<void, [CanvasOp[]]>();
const hub = (selected: string[] = [], o: { offline?: boolean; canEdit?: boolean } = {}) =>
  wrap(
    <BoardHub
      id={uuid(80)}
      offline={o.offline ?? false}
      selected={selected}
      canvas={
        {
          doc: { scene: new Map(ELS.map((e) => [e.id, e])), files: new Map(), version: 1 },
          declared: new Map(),
          canEdit: o.canEdit ?? true,
          apply: mockApply,
          reload: jest.fn(),
        } as unknown as React.ComponentProps<typeof BoardHub>['canvas']
      }
    />,
  );
const JAPANDI = ['#e9dfcf', '#b9a184', '#9a6b4b', '#55604a', '#2c2a25'];
const PHOTO = `/canvas/documents/${uuid(80)}/elements/${uuid(1)}/palette`;
let answers: Record<string, unknown>;
beforeEach(() => {
  jest.clearAllMocks();
  answers = {
    '/canvas/palettes': {
      palettes: [
        {
          id: 'japandi',
          name: 'Japandi',
          kind: 'style',
          colours: JAPANDI.map((hex) => ({ hex, family: `Family ${hex}` })),
        },
      ],
    },
    '/catalogue/finishes': { data: [] },
    [PHOTO]: {
      colours: [
        { hex: '#7d5d2e', weight: 0.7, family: 'Brown' },
        { hex: '#f0ead6', weight: 0.3, family: 'Cream' },
      ],
      from: 'measured',
    },
  };
  mockRequest.mockImplementation((p) =>
    p in answers ? Promise.resolve(answers[p]) : Promise.reject(new Error(p)),
  );
});
const open = () => fireEvent.press(screen.getByTestId('hub-palette'));

it('finds the colours of a photo, copies one, and adds them as one row in one change', async () => {
  hub([uuid(1)]);
  open();
  fireEvent.press(await screen.findByTestId('find-colours'));
  const chip = await screen.findByLabelText('Colour Brown, hex #7D5D2E');
  expect(screen.getByText(W.honest)).toBeOnTheScreen();
  await act(async () => {
    fireEvent(chip, 'longPress');
    await Promise.resolve();
  });
  expect(mockCopy).toHaveBeenCalledWith('#7D5D2E');
  // The colours take the photo's place, so the half-height sheet shows them.
  expect(screen.queryByLabelText(W.photo, { exact: true })).toBeNull();
  fireEvent.press(screen.getByTestId('palette-add'));
  expect(mockApply).toHaveBeenCalledTimes(1);
  expect(
    mockApply.mock.calls[0]![0].map((o) => (o.op === 'create' ? o.element.type : o.op)),
  ).toEqual(['group', 'swatch', 'swatch']);
});

it('a recolour is previewed, then applied once; the photo and the locked shape are left', async () => {
  hub();
  open();
  fireEvent.press(await screen.findByTestId('palette-japandi'));
  fireEvent.press(screen.getByTestId('palette-recolour'));
  expect(screen.getByText(W.previewing('Japandi'))).toBeOnTheScreen();
  expect(screen.getByText('2 items change. 1 locked item kept')).toBeOnTheScreen();
  fireEvent.press(screen.getByText(W.cancel));
  expect(mockApply).not.toHaveBeenCalled();
  fireEvent.press(screen.getByTestId('palette-recolour'));
  fireEvent.press(screen.getByTestId('recolour-apply'));
  expect(mockApply).toHaveBeenCalledTimes(1);
  expect(mockApply.mock.calls[0]![0].map((o) => ('id' in o ? o.id : ''))).toEqual([
    uuid(2),
    uuid(4),
  ]);
});

it('a finish is searched for and set on the chosen colour, with its name', async () => {
  hub([uuid(4)]);
  open();
  const all = await screen.findAllByTestId(/^finish-/);
  fireEvent.press(screen.getByLabelText('Floors'));
  expect(screen.getAllByTestId(/^finish-/).length).toBeLessThan(all.length);
  fireEvent.changeText(screen.getByLabelText(W.search), 'zzz');
  expect(screen.getByText(W.noFinish)).toBeOnTheScreen();
  fireEvent.changeText(screen.getByLabelText(W.search), '');
  fireEvent.press(screen.getAllByTestId(/^finish-/)[0]!);
  const [op] = mockApply.mock.calls[0]![0];
  expect(op).toMatchObject({ op: 'update', id: uuid(4) });
  const props = (op as unknown as { fields: { props: { name: string; finish: { name: string } } } })
    .fields.props;
  expect(props.name).toBe(props.finish.name);
});

it('offline the photo cannot be read and says so; someone who may only look has no entry', async () => {
  hub([uuid(1)], { offline: true });
  open();
  expect(await screen.findByText(W.connect)).toBeOnTheScreen();
  expect(screen.getByTestId('find-colours')).toBeDisabled();
  screen.unmount();
  hub([], { canEdit: false });
  expect(screen.queryByTestId('hub-palette')).toBeNull();
});

it('a photo that cannot be read says so and leaves the way to try again', async () => {
  delete answers[PHOTO];
  hub([uuid(1)]);
  open();
  fireEvent.press(await screen.findByTestId('find-colours'));
  expect(await screen.findByText(W.unreadable)).toBeOnTheScreen();
  expect(screen.getByTestId('find-colours')).toBeOnTheScreen();
});

it('closing the preview, as Android back does, returns to the colours and changes nothing', async () => {
  hub();
  open();
  fireEvent.press(await screen.findByTestId('palette-japandi'));
  fireEvent.press(screen.getByTestId('palette-recolour'));
  expect(screen.getByTestId('recolour-preview')).toBeOnTheScreen();
  fireEvent.press(screen.getByLabelText('Close'));
  expect(screen.queryByTestId('recolour-preview')).toBeNull();
  expect(screen.getByTestId('palette-recolour')).toBeOnTheScreen();
  expect(mockApply).not.toHaveBeenCalled();
});

describe('MB-05 section 6: the recolour preview fades in over the page as it is', () => {
  const preview = async () => {
    hub();
    open();
    fireEvent.press(await screen.findByTestId('palette-japandi'));
    const timing = jest.spyOn(Animated, 'timing');
    fireEvent.press(screen.getByTestId('palette-recolour'));
    const sheet = screen.getByTestId('recolour-preview');
    const box = sheet.findAll((n) => typeof n.props.onLayout === 'function')[0]!;
    act(() => {
      (box.props.onLayout as (e: object) => void)({ nativeEvent: { layout: { width: 300 } } });
    });
    const runs = timing.mock.calls.length;
    const duration = timing.mock.calls[0]?.[1].duration;
    timing.mockRestore();
    return { runs, duration };
  };

  it('in 150 ms', async () => {
    mockReduced = false;
    expect(await preview()).toEqual({ runs: 1, duration: 150 });
    expect(hidden('recolour-before')).toBeTruthy();
    expect(hidden('recolour-after')).toBeTruthy();
  });

  it('at once with reduced motion', async () => {
    mockReduced = true;
    expect(await preview()).toEqual({ runs: 0, duration: undefined });
    expect(hidden('recolour-before')).toBeNull();
    expect(hidden('recolour-after')).toHaveStyle({ opacity: 1 });
    mockReduced = false;
  });
});
