import { act } from '@testing-library/react-native';
import type * as ReactModule from 'react';
import DesignerRoute from '@/app/ai/designer';
import type * as ApiModule from '@/lib/api';
import { refreshFeatures, resetFeatures } from '@/lib/features';
import { show } from '@/lib/testing/fixtures';
import { WS_PROJECT, wsId } from '@/lib/testing/workspace-fixtures';

// UX-05 FR-5: the first project rides into Tatva AI's room design. TEST FIXTURES only.
type RequestOpts = { method?: string; body?: unknown };
const mockRequest = jest.fn<Promise<unknown>, [string, RequestOpts?]>();
jest.mock('@/lib/api', () => ({
  ...jest.requireActual<typeof ApiModule>('@/lib/api'),
  api: { request: (path: string, opts?: RequestOpts) => mockRequest(path, opts) },
}));
let mockParams: Record<string, string | undefined> = {};
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => true },
  useLocalSearchParams: () => mockParams,
  useFocusEffect: (cb: () => void) => {
    const React = jest.requireActual<typeof ReactModule>('react');
    React.useEffect(cb, [cb]);
  },
}));
jest.mock('@/lib/auth', () => ({
  useAuth: () => ({ state: { kind: 'signed_in', me: { active_role: 'homeowner' } } }),
}));
let mockPhotoReady: ((setId: string) => Promise<unknown>) | null = null;
jest.mock('@/components/ai-workspace/PhotoIntake', () => ({
  usePhotoIntake: (onReady: (setId: string) => Promise<unknown>) => {
    mockPhotoReady = onReady;
    return {};
  },
  PhotoIntake: () => null,
}));

const flags = (ids: string[]) => ({
  flags: Object.fromEntries(ids.map((id) => [id, { state: 'on', missing: [] }])),
});
const HOME = wsId(40);

async function createdWith(on: string[], homeProject: string | undefined) {
  mockRequest.mockClear();
  mockRequest.mockImplementation((path, opts) => {
    if (path === '/app/features') return Promise.resolve(flags(on));
    // Only the create is answered: the rest of the screen stays in its loading state.
    if (opts?.method === 'POST') return Promise.resolve({ id: WS_PROJECT });
    return new Promise(() => undefined);
  });
  resetFeatures();
  await refreshFeatures();
  mockParams = { home_project: homeProject };
  const { unmount } = show(<DesignerRoute />);
  await act(async () => {
    await mockPhotoReady!(wsId(41));
  });
  unmount();
  return mockRequest.mock.calls.find(([p]) => p === '/workspace/projects')![1]!.body;
}

const BASE = ['ai', 'ai_workspace', 'mvx_ai_designer_entry'];

describe('the project attached to Redesign my room', () => {
  it('is sent with the photo while the Studio switch takes it', async () => {
    expect(await createdWith([...BASE, 'studio_workspace_v2'], HOME)).toEqual({
      source_photo_set_id: wsId(41),
      home_project_id: HOME,
    });
  });

  it('is left out while that switch is off, and when the link is not an id', async () => {
    expect(await createdWith(BASE, HOME)).toEqual({ source_photo_set_id: wsId(41) });
    expect(await createdWith([...BASE, 'studio_workspace_v2'], 'my home')).toEqual({
      source_photo_set_id: wsId(41),
    });
  });
});
