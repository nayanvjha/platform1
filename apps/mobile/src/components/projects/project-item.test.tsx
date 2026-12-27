import type { ProjectAsset } from '@tatva/contracts';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import type { ReactElement } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { assetRoute, pictureOfAsset } from '@/lib/project-spine';
import { ProjectItemScreen } from './ProjectItemScreen';
import { useAttachToProject } from './SaveToProject';
import { Button } from '../Button';

const mockLink = jest.fn();
const mockRequest = jest.fn<Promise<unknown>, [string, { method?: string; body?: unknown }?]>();
jest.mock('@/lib/api', () => ({
  ...jest.requireActual<object>('@/lib/api'),
  api: { request: (...a: [string, { method?: string }?]) => mockRequest(...a) },
}));
jest.mock('@/lib/private-link-fetch', () => ({
  fetchPrivateLink: (...a: unknown[]) => {
    mockLink(...a);
    return Promise.resolve({ url: 'https://api.test/p.jpg', expiresAt: Date.now() + 300_000 });
  },
}));
jest.mock('@/lib/connection', () => ({
  ...jest.requireActual<object>('@/lib/connection'),
  useOfflineGate: () => ({ disabled: false, reason: undefined }),
}));
let mockLook = false;
jest.mock('@/lib/features', () => ({
  ...jest.requireActual<object>('@/lib/features'),
  useFeatures: () => (mockLook ? { mvx_look_search: { state: 'on' } } : {}),
}));
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn(), replace: jest.fn(), canGoBack: () => true },
  useFocusEffect: jest.fn(),
}));

const HP = '00000000-0000-4000-8000-000000000001';
const ITEM = '00000000-0000-4000-8000-000000000002';
const FILE = '00000000-0000-4000-8000-000000000003';
const VERSION = '00000000-0000-4000-8000-000000000004';
const asset = (over: Partial<ProjectAsset> = {}) =>
  ({
    id: ITEM,
    project_id: HP,
    kind: 'redesign_version',
    ref_id: VERSION,
    plan_version: null,
    title: 'Living room, warm wood',
    file_id: FILE,
    source_kind: 'studio',
    made_with_ai: true,
    credit: null,
    available: true,
    added_by_first_name: 'Asha',
    created_at: '2026-12-14T06:00:00.000Z',
    ...over,
  }) as ProjectAsset;
const metrics = {
  frame: { x: 0, y: 0, width: 360, height: 800 },
  insets: { top: 24, bottom: 0, left: 0, right: 0 },
};
const show = (ui: ReactElement) =>
  render(<SafeAreaProvider initialMetrics={metrics}>{ui}</SafeAreaProvider>);
const flush = () => act(() => new Promise<void>((r) => setTimeout(r, 0)));
let role: string;
let items: ProjectAsset[];

beforeEach(() => {
  role = 'owner';
  items = [asset()];
  jest.clearAllMocks();
  mockRequest.mockImplementation((path, o) => {
    if (o?.method === 'DELETE') return Promise.resolve(undefined);
    if (path === '/me/projects')
      return Promise.resolve({ data: [{ id: HP, name: 'My home', role, invite_id: null }] });
    return Promise.resolve({ data: items, next_cursor: null, counts: {}, viewer_role: role });
  });
});

describe('one picture saved in a project (024)', () => {
  it('opens from the list only when there is a picture the phone may draw', () => {
    expect(assetRoute(asset())).toBe(`/home-projects/item/${ITEM}?project=${HP}`);
    expect(pictureOfAsset(asset({ kind: 'library_asset' }))).toBe('public');
    expect(assetRoute(asset({ available: false }))).toBeUndefined();
    expect(assetRoute(asset({ kind: 'video_job' }))).toBeUndefined();
    expect(assetRoute(asset({ kind: 'canvas_document', ref_id: ITEM }))).toBe(`/canvases/${ITEM}`);
    expect(
      assetRoute(asset({ kind: 'canvas_document', ref_id: ITEM, available: false })),
    ).toBeUndefined();
    expect(assetRoute(asset({ kind: 'product', ref_id: ITEM }))).toBe(`/products/${ITEM}`);
  });

  it('shows what it is and who added it, and reads the picture through the project', async () => {
    show(<ProjectItemScreen projectId={HP} itemId={ITEM} />);
    await flush();
    await flush();
    expect(screen.getByText('Living room, warm wood')).toBeTruthy();
    expect(screen.getByText(/^Added by Asha, .*14 Dec 2026$/)).toBeTruthy();
    expect(screen.getByTestId('item-concept-note')).toHaveTextContent(
      'Tatva AI concept, not measured',
    );
    expect(mockLink).toHaveBeenCalledWith(
      FILE,
      'display',
      `/home-projects/${HP}/assets/${ITEM}/link`,
    );
  });

  it('the owner takes it off the project, after being asked', async () => {
    show(<ProjectItemScreen projectId={HP} itemId={ITEM} />);
    await flush();
    fireEvent.press(screen.getByTestId('item-remove'));
    expect(mockRequest.mock.calls.some(([, o]) => o?.method === 'DELETE')).toBe(false);
    fireEvent.press(screen.getByRole('button', { name: 'Remove' }));
    await flush();
    expect(mockRequest.mock.calls.some(([, o]) => o?.method === 'DELETE')).toBe(true);
    expect(router.back).toHaveBeenCalled();
  });

  it('INT-03: a Tatva AI concept leads to professionals for it, never for a professional', async () => {
    mockLook = true;
    const view = show(<ProjectItemScreen projectId={HP} itemId={ITEM} />);
    await flush();
    fireEvent.press(screen.getByTestId('item-find-pros'));
    expect(router.push).toHaveBeenCalledWith({
      pathname: '/discover/look',
      params: { concept: VERSION, project: HP, picture: FILE, asset: ITEM },
    });
    view.unmount();
    role = 'professional';
    show(<ProjectItemScreen projectId={HP} itemId={ITEM} />);
    await flush();
    expect(screen.queryByTestId('item-find-pros')).toBeNull();
    mockLook = false;
  });

  it('a moodboard, plan or product opens from here too, and can be taken off', async () => {
    items = [asset({ kind: 'canvas_document', file_id: null, made_with_ai: false })];
    show(<ProjectItemScreen projectId={HP} itemId={ITEM} />);
    await flush();
    expect(screen.getByText('Saved item')).toBeTruthy();
    expect(screen.queryByTestId('item-download')).toBeNull();
    fireEvent.press(screen.getByTestId('item-open'));
    expect(router.push).toHaveBeenCalledWith(`/canvases/${VERSION}`);
    expect(screen.getByTestId('item-remove')).toBeTruthy();
  });

  it('someone who can only view has no Remove', async () => {
    role = 'viewer';
    show(<ProjectItemScreen projectId={HP} itemId={ITEM} />);
    await flush();
    expect(screen.getByTestId('item-download')).toBeTruthy();
    expect(screen.queryByTestId('item-remove')).toBeNull();
  });

  it('a picture taken off meanwhile says so', async () => {
    items = [];
    show(<ProjectItemScreen projectId={HP} itemId={ITEM} />);
    await flush();
    expect(screen.getByText('This is not in the project')).toBeTruthy();
  });

  it('a room design version is saved into the project the person picks', async () => {
    function Host() {
      const keep = useAttachToProject();
      return (
        <>
          <Button
            label="Save"
            onPress={() => keep.open({ kind: 'redesign_version', redesign_version_id: VERSION })}
          />
          {keep.sheet}
        </>
      );
    }
    show(<Host />);
    fireEvent.press(screen.getByRole('button', { name: 'Save' }));
    await flush();
    fireEvent.press(screen.getByTestId(`pick-${HP}`));
    await flush();
    const post = mockRequest.mock.calls.find(([, o]) => o?.method === 'POST');
    expect(post?.[0]).toBe(`/home-projects/${HP}/assets`);
    expect(post?.[1]?.body).toEqual({ kind: 'redesign_version', redesign_version_id: VERSION });
  });
});
