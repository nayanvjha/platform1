import type { CanvasElement } from '@tatva/contracts';
import { scene } from '@tatva/core';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { AccessibilityInfo, Share, StyleSheet } from 'react-native';
import { BoardHub } from '@/components/canvas/board/BoardHub';
import { PRESENT_WORDS, SHARE_WORDS as W } from '@/components/canvas/board/share-copy';
import { hitArea, wrap } from '@/components/canvas/test-utils';
import { ToastProvider } from '@/components/Overlays';
import { fileBody, presentPages } from './canvas/moodboard-share';
import { COPY_LINK } from './copy-link';

/** MB-09: the Share sheet and presenting, on the phone. */
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
let mockOn = ['mvx_moodboard_share'];
jest.mock('@/lib/features', () => ({
  ...jest.requireActual<object>('@/lib/features'),
  useFeatures: () => ({}),
  featureOn: (_f: unknown, name: string) => mockOn.includes(name),
}));
const mockRequest = jest.fn<Promise<unknown>, [string, { method?: string; body?: object }]>();
jest.mock('@/lib/api', () => {
  class ApiError extends Error {
    code = '';
  }
  return {
    ApiError,
    api: { request: (p: string, o: { method?: string; body?: object }) => mockRequest(p, o) },
  };
});
jest.mock('@/lib/share', () => ({ publicUrl: (p: string) => `https://web.example${p}` }));
jest.mock('expo-crypto', () => ({ randomUUID: () => 'key' }));
const mockCopy = jest.fn<Promise<boolean>, [string]>(() => Promise.resolve(true));
jest.mock('expo-clipboard', () => ({ setStringAsync: (t: string) => mockCopy(t) }));
const mockSheet = jest.fn(() => Promise.resolve());
jest.mock('expo-sharing', () => ({ shareAsync: (...a: unknown[]) => mockSheet(...(a as [])) }));
const mockDownload = jest.fn(() => Promise.resolve());
jest.mock('expo-file-system', () => ({
  Paths: { cache: 'cache' },
  File: class {
    static downloadFileAsync(): Promise<void> {
      return mockDownload();
    }
    exists = false;
    uri = 'file:///moodboard';
    delete() {}
  },
}));
const mockAwake = {
  activate: jest.fn(() => Promise.resolve()),
  deactivate: jest.fn(() => Promise.resolve()),
};
jest.mock('expo', () => ({
  ...jest.requireActual<object>('expo'),
  requireOptionalNativeModule: (n: string) => (n === 'ExpoKeepAwake' ? mockAwake : null),
}));
jest.mock('@/components/canvas/CanvasImage', () => ({ CanvasImage: () => null }));

const el = (n: number, o: Partial<CanvasElement>): CanvasElement => ({
  id: uuid(n),
  type: 'text',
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
  props: { text: 'Hello' },
  ...o,
});
const board = [
  el(1, { type: 'frame', w: 400, h: 300, props: { name: 'Living' } }),
  el(2, { parent_id: uuid(1), props: { text: 'Warm oak' } }),
  el(3, { parent_id: uuid(1), type: 'sticky', props: { text: 'Secret budget' } }),
  el(4, { parent_id: uuid(1), type: 'frame', props: { slot: { kind_hint: 'image', order: 0 } } }),
  el(5, { type: 'frame', x: 500, w: 400, h: 300, props: { name: 'Bedroom' } }),
  el(6, { parent_id: uuid(5), type: 'image', props: { made_with_ai: true } }),
];
const canvas = (els = board) =>
  ({
    doc: { scene: new Map(els.map((e) => [e.id, e])), files: new Map() },
    declared: new Map(),
    canEdit: true,
  }) as unknown as React.ComponentProps<typeof BoardHub>['canvas'];
const state = (o: object = {}) => ({
  role: 'owner',
  can_link: true,
  can_export: true,
  links: [],
  own_photos: 0,
  has_tatva_ai: true,
  ...o,
});
const file = (status: string) => ({
  id: uuid(90),
  document_id: uuid(80),
  format: 'pdf',
  status,
  stage: null,
  progress: 0,
  page_count: null,
  download_url: status === 'ready' ? 'https://files.example/x' : null,
  error_code: null,
  created_at: '2026-12-23T00:00:00.000Z',
});
let answers: Record<string, unknown[]>;
const openShare = async (offline = false, els = board) => {
  wrap(
    <ToastProvider>
      <BoardHub id={uuid(80)} canvas={canvas(els)} offline={offline} selected={[]} />
    </ToastProvider>,
  );
  fireEvent.press(screen.getByLabelText(W.title));
  if (!offline) await screen.findByTestId('share-present');
};
beforeEach(() => {
  jest.useRealTimers();
  mockOn = ['mvx_moodboard_share'];
  jest.clearAllMocks();
  answers = {};
  mockRequest.mockImplementation((path, o) => {
    const key = `${o.method ?? 'GET'} ${path.replace(uuid(80), 'D').replace(uuid(90), 'E')}`;
    const list = answers[key];
    if (!list?.length) return Promise.reject(new Error(`no answer for ${key}`));
    return Promise.resolve(list.length > 1 ? list.shift() : list[0]);
  });
  answers['GET /canvas/documents/D/share-state'] = [state()];
});

it('nothing is drawn while the switch is off', () => {
  mockOn = [];
  wrap(
    <ToastProvider>
      <BoardHub id={uuid(80)} canvas={canvas()} offline={false} selected={[]} />
    </ToastProvider>,
  );
  expect(screen.queryByTestId('board-hub')).toBeNull();
});

it('a link goes to the phone share menu with the role, the days and the photo choice', async () => {
  answers['GET /canvas/documents/D/share-state'] = [state({ own_photos: 2 })];
  answers['POST /canvas/documents/D/shares'] = [{ token: 'tok' }];
  const menu = jest.spyOn(Share, 'share').mockResolvedValue({ action: 'sharedAction' });
  await openShare();
  fireEvent.press(await screen.findByTestId('share-link'));
  expect(screen.getByText(W.noLinks)).toBeOnTheScreen();
  expect(screen.getByText(W.photosOut(2))).toBeOnTheScreen();
  fireEvent.press(screen.getByText(W.roles.commenter));
  fireEvent.press(screen.getByText(W.days(90)));
  fireEvent.press(screen.getByTestId('make-link'));
  await waitFor(() => expect(menu).toHaveBeenCalled());
  expect(menu.mock.calls[0]![0]).toEqual({
    message: 'My moodboard: https://web.example/shared/canvas/tok',
  });
  const made = mockRequest.mock.calls.find((c) => c[1].method === 'POST')!;
  expect(made[1].body).toEqual({ role: 'commenter', expires_in_days: 90, include_photos: false });
});

it('Copy link makes a link only when pressed, copies it and says so, without the share menu', async () => {
  answers['POST /canvas/documents/D/shares'] = [{ token: 'tok' }];
  const menu = jest.spyOn(Share, 'share').mockResolvedValue({ action: 'sharedAction' });
  await openShare();
  fireEvent.press(await screen.findByTestId('share-link'));
  const posts = () => mockRequest.mock.calls.filter((c) => c[1].method === 'POST');
  expect(posts()).toHaveLength(0);
  fireEvent.press(screen.getByTestId('copy-link'));
  expect(await screen.findByText(COPY_LINK.copied)).toBeOnTheScreen();
  expect(mockCopy).toHaveBeenCalledWith('https://web.example/shared/canvas/tok');
  expect(posts()).toHaveLength(1);
  expect(posts()[0]![1].body).toEqual({
    role: 'viewer',
    expires_in_days: 30,
    include_photos: false,
  });
  expect(menu).not.toHaveBeenCalled();
});

it('stop sharing is one tap', async () => {
  const link = {
    id: uuid(7),
    role: 'viewer',
    created_at: '2026-12-20T00:00:00.000Z',
    expires_at: '2027-01-20T00:00:00.000Z',
    last_used_at: null,
    include_photos: false,
  };
  answers['GET /canvas/documents/D/share-state'] = [state({ links: [link] }), state()];
  answers[`DELETE /canvas/shares/${uuid(7)}`] = [undefined];
  await openShare();
  fireEvent.press(await screen.findByTestId('share-link'));
  fireEvent.press(screen.getByText(W.stop));
  expect(await screen.findByText(W.stopped)).toBeOnTheScreen();
  expect(await screen.findByText(W.noLinks)).toBeOnTheScreen();
});

it('a file: preparing, ready, then the phone share menu; a failure offers another try', async () => {
  answers['POST /canvas/documents/D/exports'] = [file('queued')];
  answers['GET /canvas/exports/E'] = [file('ready')];
  await openShare();
  fireEvent.press(await screen.findByTestId('share-file'));
  fireEvent.press(screen.getByTestId('make-file'));
  expect(await screen.findByText(W.preparing)).toBeOnTheScreen();
  expect(await screen.findByText(W.ready, {}, { timeout: 4000 })).toBeOnTheScreen();
  await act(async () => {
    fireEvent.press(screen.getByTestId('share-made-file'));
    await Promise.resolve();
  });
  await waitFor(() => expect(mockSheet).toHaveBeenCalled());
  fireEvent.press(screen.getByText(W.another));
  answers['POST /canvas/documents/D/exports'] = [];
  fireEvent.press(screen.getByTestId('make-file'));
  expect(await screen.findByText(W.fileFailed)).toBeOnTheScreen();
  expect(screen.getByText(W.retry)).toBeOnTheScreen();
});

it('a viewer is offered Present only', async () => {
  answers['GET /canvas/documents/D/share-state'] = [
    state({ role: 'viewer', can_link: false, can_export: false }),
  ];
  await openShare();
  await waitFor(() => expect(mockRequest).toHaveBeenCalled());
  await act(async () => Promise.resolve());
  expect(screen.queryByTestId('share-link')).toBeNull();
  expect(screen.queryByTestId('share-file')).toBeNull();
  expect(screen.getByTestId('share-present')).toBeOnTheScreen();
});

it('offline: sharing says why it waits, and presenting works', async () => {
  await openShare(true);
  expect(screen.getByText(W.offline)).toBeOnTheScreen();
  expect(mockRequest).not.toHaveBeenCalled();
  // The one that works comes first: below the two that wait it was under the panel's edge.
  expect(
    screen.getAllByTestId(/^share-(link|file|present)$/).map((r) => r.props.testID as string),
  ).toEqual(['share-present', 'share-link', 'share-file']);
  fireEvent.press(screen.getByTestId('share-link'));
  expect(screen.queryByTestId('share-link-part')).toBeNull();
  fireEvent.press(screen.getByTestId('share-present'));
  expect(await screen.findByTestId('present-board')).toBeOnTheScreen();
  expect(mockAwake.activate).toHaveBeenCalledWith('tatva-present');
  fireEvent.press(screen.getByLabelText(PRESENT_WORDS.exit));
  await waitFor(() => expect(mockAwake.deactivate).toHaveBeenCalledWith('tatva-present'));
});

it('a screen reader finds what is on a presented page', async () => {
  const reader = jest.spyOn(AccessibilityInfo, 'isScreenReaderEnabled').mockResolvedValue(true);
  await openShare(true);
  fireEvent.press(screen.getByTestId('share-present'));
  const flat = (id: string) =>
    StyleSheet.flatten(screen.getByTestId(id).props.style as object) as Record<string, number>;
  const box = flat(`present-drawing-${uuid(1)}`);
  const page = flat(`el-${uuid(1)}`);
  // Android leaves out what lies outside this box.
  for (const [at, size] of [
    ['left', 'width'],
    ['top', 'height'],
  ] as const) {
    expect(page[at]).toBeGreaterThanOrEqual(0);
    expect(page[at]! + page[size]!).toBeLessThanOrEqual(box[size]!);
  }
  expect(screen.getByLabelText('Text, Warm oak, in frame Living').props.accessible).toBe(true);
  // The page behind is no stop then: the controls stay, so there is nothing to show or hide.
  await waitFor(() =>
    expect(screen.getByTestId(`present-page-${uuid(1)}`).props.accessible).toBe(false),
  );
  reader.mockResolvedValue(false);
});

it('the label stays on a page with a Tatva AI picture, also with the controls hidden', async () => {
  // The page's own label; the picture's mark says the same words, smaller.
  const pageLabel = () => within(screen.getByTestId('present-label'));
  await openShare(true);
  fireEvent.press(screen.getByTestId('share-present'));
  await screen.findByTestId('present-board');
  expect(screen.queryByTestId('present-label')).toBeNull();
  fireEvent.press(screen.getByLabelText(PRESENT_WORDS.next));
  expect(screen.getByText(PRESENT_WORDS.page(2, 2))).toBeOnTheScreen();
  expect(pageLabel().getByText(scene.TATVA_AI_LABEL)).toBeOnTheScreen();
  expect(pageLabel().getByTestId('honesty-label')).toBeOnTheScreen();
  fireEvent.press(screen.getByTestId(`present-page-${uuid(5)}`));
  expect(screen.queryByLabelText(PRESENT_WORDS.exit)).toBeNull();
  expect(pageLabel().getByText(scene.TATVA_AI_LABEL)).toBeOnTheScreen();
});

it('present pages hold no note and no empty place; a board without frames is one page', () => {
  const pages = presentPages(board);
  expect(pages.map((p) => [p.name, p.tatvaAi])).toEqual([
    ['Living', false],
    ['Bedroom', true],
  ]);
  expect([...pages[0]!.sc.keys()]).toEqual([uuid(1), uuid(2)]);
  expect(presentPages([el(1, {}), el(2, { x: 300 })])).toHaveLength(1);
  expect(presentPages([el(3, { type: 'sticky' })])).toHaveLength(0);
});

it('a picture lying loose over a page is on it, and only on that one', () => {
  const pages = presentPages([
    el(1, { type: 'frame', w: 500, h: 500 }),
    el(2, { type: 'frame', x: 1000, w: 500, h: 500 }),
    el(3, { x: 400, y: 100, w: 300, h: 300 }),
    el(4, { x: 3000 }),
  ]);
  expect(pages.map((p) => [...p.sc.keys()])).toEqual([[uuid(1), uuid(3)], [uuid(2)]]);
  // The page keeps its own shape; what hangs over the edge does not stretch it.
  expect(pages[0]!.rect.w).toBe(500);
});

it('only a PDF asks for the page of what is on the moodboard', () => {
  expect(fileBody('pdf', 'a4').item_list).toBe(true);
  expect(fileBody('png', '9_16')).not.toHaveProperty('item_list');
  expect(fileBody('png', '9_16').footer).toBe(true);
});

it('the way in is a full target with a name', () => {
  wrap(
    <ToastProvider>
      <BoardHub id={uuid(80)} canvas={canvas()} offline={false} selected={[]} />
    </ToastProvider>,
  );
  const area = hitArea(screen.getByLabelText(W.title));
  expect(area.h).toBeGreaterThanOrEqual(48);
  expect(area.w).toBeGreaterThanOrEqual(48);
});
