import type { CanvasTemplate } from '@tatva/contracts';
import { scene } from '@tatva/core';
import { act, fireEvent, screen } from '@testing-library/react-native';
import { router } from 'expo-router';
import { TemplatesScreen } from '@/components/canvas/TemplatesScreen';
import { CANVAS_WORDS } from '@/components/canvas/phone-boards-copy';
import { wrap } from '@/components/canvas/test-utils';
import { BriefSteps } from '@/components/moodboards/BriefSteps';
import { MOODBOARD_BRIEF as B } from '@/components/moodboards/copy';

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const W = CANVAS_WORDS.gallery;

/** MB-02 on the phone. Every template is a TEST FIXTURE. */
let mockKeys = 0;
jest.mock('expo-crypto', () => ({
  ...jest.requireActual<object>('expo-crypto'),
  randomUUID: () => `key-${(mockKeys += 1)}`,
}));
let mockOffline = false;
jest.mock('@/lib/connection', () => ({
  ...jest.requireActual<object>('@/lib/connection'),
  useIsOffline: () => mockOffline,
}));
jest.mock('expo-router', () => ({
  ...jest.requireActual<object>('expo-router'),
  router: { push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => true },
}));
jest.mock('@/lib/features', () => ({
  ...jest.requireActual<object>('@/lib/features'),
  useFeatures: () => ({}),
  featureOn: (_f: unknown, name: string) => name === 'mvx_moodboard_brief',
}));
jest.mock('@/components/projects/ProjectChip', () => ({ ProjectChip: () => null }));
jest.mock('@/components/canvas/use-board-choices', () => ({ useBoardChoices: () => [] }));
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

const template = (
  n: number,
  title: string,
  room: CanvasTemplate['room_types'][number],
  slug: string,
  size: scene.PageSize,
): CanvasTemplate => ({
  id: uuid(n),
  title,
  category: 'living',
  styles: [{ slug, name: slug }],
  room_types: [room],
  page: scene.pageFor(size),
  slot_count: 6,
});
const LIST = [
  template(1, 'TEST living', 'living', 'japandi', '4_3'),
  template(2, 'TEST pooja', 'pooja', 'traditional-indian', 'a4'),
];
const doc = { id: uuid(70) };
beforeEach(() => {
  jest.clearAllMocks();
  mockOffline = false;
  mockRequest.mockImplementation((p, o) =>
    p === '/canvas/templates'
      ? Promise.resolve({ data: LIST })
      : o.method === 'POST'
        ? Promise.resolve(doc)
        : Promise.resolve({
            template: LIST[0],
            elements: [],
          }),
  );
});
const posted = () => mockRequest.mock.calls.filter(([, o]) => o.method === 'POST');

it('opens narrowed to the brief; using one sends the brief along', async () => {
  wrap(<TemplatesScreen projectId={uuid(9)} brief={{ room: 'living', style: 'japandi' }} />);
  expect(await screen.findByText('TEST living')).toBeOnTheScreen();
  expect(screen.queryByText('TEST pooja')).toBeNull();
  expect(screen.getByText('4:3 landscape, 6 places to fill')).toBeOnTheScreen();
  fireEvent.press(screen.getByText('TEST living'));
  await act(async () => {
    fireEvent.press(await screen.findByLabelText(W.use));
    await Promise.resolve();
  });
  expect(posted()[0]![1].body).toEqual({
    home_project_id: uuid(9),
    brief: { room: 'living', style: 'japandi' },
  });
});

it('Use on the card makes the moodboard at once, with the brief; the preview is not needed', async () => {
  wrap(<TemplatesScreen projectId={uuid(9)} brief={{ room: 'living', style: 'japandi' }} />);
  const use = await screen.findByLabelText('Use TEST living');
  await act(async () => {
    fireEvent.press(use);
    await Promise.resolve();
  });
  expect(posted()).toHaveLength(1);
  expect(posted()[0]![0]).toBe(`/canvas/templates/${uuid(1)}/apply`);
  expect(posted()[0]![1].body).toEqual({
    home_project_id: uuid(9),
    brief: { room: 'living', style: 'japandi' },
  });
  expect(router.replace).toHaveBeenCalledWith({
    pathname: '/canvases/[id]',
    params: { id: uuid(70) },
  });
});

it('a Use that fails says so and can be tried again', async () => {
  const ok = mockRequest.getMockImplementation()!;
  let fail = true;
  mockRequest.mockImplementation((p, o) =>
    o.method === 'POST' && fail ? Promise.reject(new Error('offline')) : ok(p, o),
  );
  wrap(<TemplatesScreen projectId={uuid(9)} brief={{ room: 'living' }} />);
  const use = await screen.findByLabelText('Use TEST living');
  await act(async () => {
    fireEvent.press(use);
    await Promise.resolve();
  });
  expect(await screen.findByText(W.useFailed)).toBeOnTheScreen();
  expect(posted()).toHaveLength(1);
  fail = false;
  await act(async () => {
    fireEvent.press(screen.getByLabelText(W.use));
    await Promise.resolve();
  });
  expect(posted()).toHaveLength(2);
  expect(router.replace).toHaveBeenCalledTimes(1);
  // MB-02 step 7: the first try may have made the copy before its answer was lost. Both tries carry
  // the same key, so the server gives back that copy and does not make a second one.
  const keys = posted().map(([, o]) => (o as { idempotencyKey?: string }).idempotencyKey);
  expect(keys[0]).toBeTruthy();
  expect(keys[1]).toBe(keys[0]);
});

it('a mix with no template starts a blank page with the same brief', async () => {
  wrap(<TemplatesScreen projectId={uuid(9)} brief={{ room: 'pooja', style: 'japandi' }} />);
  expect(await screen.findByText(W.noMix)).toBeOnTheScreen();
  await act(async () => {
    fireEvent.press(screen.getByLabelText(W.startBlank));
    await Promise.resolve();
  });
  expect(posted()[0]![0]).toBe('/canvas/documents');
  expect(posted()[0]![1].body).toMatchObject({ brief: { room: 'pooja', style: 'japandi' } });
  expect(router.replace).toHaveBeenCalledWith({
    pathname: '/canvases/[id]',
    params: { id: uuid(70) },
  });
});

it('offline a template can be looked at but not used, and says why', async () => {
  mockOffline = true;
  wrap(<TemplatesScreen projectId={uuid(9)} brief={{ room: 'living' }} />);
  fireEvent.press(await screen.findByText('TEST living'));
  expect(await screen.findByLabelText(W.use)).toBeDisabled();
  expect(screen.getByText(W.offline)).toBeOnTheScreen();
  expect(posted()).toHaveLength(0);
  expect(screen.queryByLabelText('Use TEST living')).toBeNull();
});

it('the brief asks for a page shape before a blank page, not before a template', () => {
  const onDone = jest.fn();
  const view = wrap(<BriefSteps busy={false} onDone={onDone} />);
  fireEvent.press(screen.getByTestId('brief-room-pooja'));
  fireEvent.press(screen.getByTestId('brief-next'));
  fireEvent.press(screen.getByTestId('brief-next'));
  fireEvent.press(screen.getByTestId('brief-page-9_16'));
  fireEvent.press(screen.getByTestId('brief-start'));
  expect(onDone).toHaveBeenCalledWith({ room: 'pooja', page_size: '9_16' });
  view.unmount();
  wrap(<BriefSteps busy={false} forTemplate onDone={onDone} />);
  fireEvent.press(screen.getByTestId('brief-next'));
  fireEvent.press(screen.getByTestId('brief-next'));
  expect(screen.queryByTestId('brief-page-9_16')).toBeNull();
  expect(screen.getByText(B.seeTemplates)).toBeOnTheScreen();
});
