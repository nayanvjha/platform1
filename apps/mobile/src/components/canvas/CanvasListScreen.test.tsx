import { act, fireEvent, screen } from '@testing-library/react-native';
import type * as ReactModule from 'react';
import type * as ApiModule from '@/lib/api';
import { show } from '@/lib/testing/fixtures';
import { resolveModes } from '../projects/project-modes';
import { CANVAS_LIST, CanvasListScreen } from './CanvasListScreen';

/**
 * G-17: the way to a project's canvases on the phone. Before this the phone could open a canvas by
 * its id, but nothing in the app listed one or made one. Every name is a TEST FIXTURE.
 */
type Opts = { method?: string; body?: unknown };
const mockRequest = jest.fn<Promise<unknown>, [string, Opts?]>();
jest.mock('expo-crypto', () => ({ randomUUID: () => 'a-key' }));
jest.mock('@/lib/api', () => {
  const actual = jest.requireActual<typeof ApiModule>('@/lib/api');
  return { ...actual, api: { request: (path: string, opts?: Opts) => mockRequest(path, opts) } };
});
jest.mock('@/lib/analytics', () => ({ track: jest.fn(), useScreenView: () => undefined }));
const mockPush = jest.fn<void, unknown[]>();
jest.mock('expo-router', () => {
  const React = jest.requireActual<typeof ReactModule>('react');
  return {
    router: { push: (...a: unknown[]) => mockPush(...a), back: jest.fn(), canGoBack: () => true },
    useFocusEffect: (cb: () => void | (() => void)) => React.useEffect(cb, [cb]),
  };
});
const mockOn = { canvas: true };
jest.mock('@/lib/features', () => ({
  ...jest.requireActual<Record<string, unknown>>('@/lib/features'),
  useFeatures: () => (mockOn.canvas ? { canvas_phone: { state: 'on', missing: [] } } : {}),
}));

const HP = '00000000-0000-4000-8000-000000004001';
const OTHER = '00000000-0000-4000-8000-000000004002';
const NEW = '00000000-0000-4000-8000-000000004019';
const doc = (n: number, project: string) => ({
  id: `00000000-0000-4000-8000-00000000401${n}`,
  project_id: project,
  title: `TEST Canvas ${n}`,
  kind: 'infinite',
  source_board_id: null,
  version: 1,
  role: 'owner',
  element_count: n,
  updated_at: `2026-12-1${n}T06:00:00.000Z`,
});
const serve = (role: string, docs: unknown[]) =>
  mockRequest.mockImplementation((path, o) =>
    Promise.resolve(
      path.endsWith('/people')
        ? { people: [{ role, is_me: true }] }
        : o?.method === 'POST'
          ? { ...doc(9, HP), id: NEW }
          : { data: docs },
    ),
  );
const flush = () => act(async () => void (await new Promise((r) => setTimeout(r, 0))));

beforeEach(() => {
  mockRequest.mockReset();
  mockPush.mockReset();
  mockOn.canvas = true;
});

it('is offered in the More sheet only while the phone canvas is on', () => {
  const ctx = { projectId: HP, planIds: [], jobs: [], boardIds: null, spine: false };
  const keys = (canvas: boolean) => resolveModes({ ...ctx, canvas }).more.map((m) => m.mode.key);
  expect(keys(true)).toContain('canvas');
  expect(keys(false)).not.toContain('canvas');
  expect(resolveModes({ ...ctx, canvas: true }).more[0]?.target).toEqual({
    kind: 'route',
    href: `/canvases?project=${HP}`,
  });
});

it("lists this project's canvases only, newest first, and opens one", async () => {
  serve('owner', [doc(1, HP), doc(3, OTHER), doc(2, HP)]);
  show(<CanvasListScreen projectId={HP} />);
  await flush();
  expect(screen.queryByText('TEST Canvas 3')).toBeNull();
  expect(screen.getAllByText(/^TEST Canvas/).map((n) => String(n.props.children))).toEqual([
    'TEST Canvas 2',
    'TEST Canvas 1',
  ]);
  expect(screen.getByText('1 item')).toBeTruthy();
  fireEvent.press(screen.getByTestId(`canvas-row-${doc(1, HP).id}`));
  expect(mockPush).toHaveBeenCalledWith({
    pathname: '/canvases/[id]',
    params: { id: doc(1, HP).id },
  });
});

it('New canvas files it under this project and opens it', async () => {
  serve('owner', [doc(1, HP)]);
  show(<CanvasListScreen projectId={HP} />);
  await flush();
  fireEvent.press(screen.getByTestId('canvas-new'));
  await flush();
  expect(mockRequest).toHaveBeenCalledWith(
    '/canvas/documents',
    expect.objectContaining({
      method: 'POST',
      // The server refuses a canvas without one (IDEMPOTENCY_KEY_REQUIRED).
      idempotencyKey: expect.any(String) as string,
      body: { title: CANVAS_LIST.name(2), home_project_id: HP },
    }),
  );
  expect(mockPush).toHaveBeenCalledWith({ pathname: '/canvases/[id]', params: { id: NEW } });
});

it('a viewer reads the list and is never offered New canvas', async () => {
  serve('viewer', []);
  show(<CanvasListScreen projectId={HP} />);
  await flush();
  expect(screen.getByText(CANVAS_LIST.emptyView)).toBeTruthy();
  expect(screen.queryByTestId('canvas-new')).toBeNull();
});
