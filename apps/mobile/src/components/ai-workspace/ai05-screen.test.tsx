/*
 * AI-05: the way in, on the real design screen. "Edit" opens "Edit one object" only while
 * `mvx_ai_object_edit` is on; with it off the screen opens the editor it always had. The server
 * and the phone's own state are TEST FIXTURES.
 */
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ToastProvider } from '@/components/Overlays';
import { wsConcept, wsProject, wsRun, wsVersion } from '@/lib/testing/workspace-fixtures';
import { aiApi } from '@/lib/ai';
import WorkspaceHomeRoute from '@/app/ai/workspace/index';
import { WorkspaceProjectScreen } from './WorkspaceScreens';

let mockFlags: Record<string, { state: 'on' | 'off' }> = {};
let mockProject: unknown = null;
let mockRole = 'homeowner';
const mockWs: Record<string, unknown> = {};

jest.mock('@/lib/session/store', () => ({ sessionStore: { get: () => Promise.resolve('token') } }));
jest.mock('@/components/ai/PrivateImage', () => ({ PrivateImage: () => null }));
jest.mock('@/lib/auth', () => ({
  ...jest.requireActual<object>('@/lib/auth'),
  useAuth: () => ({ state: { kind: 'signed_in', me: { id: 'me', active_role: mockRole } } }),
}));
jest.mock('@/lib/connection', () => ({
  ...jest.requireActual<object>('@/lib/connection'),
  useIsOffline: () => false,
}));
jest.mock('@/lib/features', () => ({
  ...jest.requireActual<object>('@/lib/features'),
  useFeatures: () => mockFlags,
  useFeaturesLoaded: () => true,
}));
jest.mock('@/lib/workspace', () => ({
  ...jest.requireActual<object>('@/lib/workspace'),
  useWorkspaceProject: () =>
    new Proxy(mockWs, {
      get: (own, key: string) =>
        key === 'project'
          ? mockProject
          : key in own
            ? own[key]
            : () => Promise.resolve({ ok: false, status: 404, code: 'NOT_FOUND', details: {} }),
    }),
}));

const made = wsVersion(2, { kind: 'ai_edit', is_current: true });

async function open(
  objectEdit: 'on' | 'off',
  press = 'ws-edit-region',
  runs: ReturnType<typeof wsRun>[] = [],
  flags: string[] = [],
) {
  mockFlags = {
    ai_workspace: { state: 'on' },
    mvx_ai_object_edit: { state: objectEdit },
    ...Object.fromEntries(flags.map((f) => [f, { state: 'on' as const }])),
  };
  mockProject = wsProject({
    versions: [wsVersion(1), made],
    current_version_id: made.id,
    runs,
    edits_state: 'on',
  });
  Object.assign(mockWs, {
    status: 'ready',
    cachedAt: null,
    draft: {},
    refresh: 'ok',
    save: 'idle',
    selected: { kind: 'version', versionId: made.id },
  });
  render(
    <GestureHandlerRootView>
      <SafeAreaProvider
        initialMetrics={{
          frame: { x: 0, y: 0, width: 390, height: 844 },
          insets: { top: 0, left: 0, right: 0, bottom: 0 },
        }}
      >
        <ToastProvider>
          <WorkspaceProjectScreen projectId={made.project_id} />
        </ToastProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>,
  );
  await act(async () => {
    for (let i = 0; i < 10; i += 1) await Promise.resolve();
  });
  // The way a person gets there: the picture's menu, then "Change one part".
  fireEvent.press(screen.getByTestId('ws-more'));
  if (press) fireEvent.press(screen.getByTestId(press));
}
const there = (id: string) => screen.queryByTestId(id, { includeHiddenElements: true }) !== null;

describe('AI-05 on the design screen', () => {
  it('Edit opens "Edit one object" while its switch is on', async () => {
    await open('on');
    expect(there('object-panel')).toBe(true);
    expect(there('object-preview')).toBe(true);
    expect(there('ws-edit-apply')).toBe(false);
  });

  it('Edit opens the editor it always had while the switch is off', async () => {
    await open('off');
    expect(there('object-panel')).toBe(false);
    expect(there('ws-edit-apply')).toBe(true);
  });
});

describe('AI-06 FR-2 on the design screen', () => {
  it('offers the colours of a moodboard only while moodboards and their palettes are on', async () => {
    const surfaces = ['mvx_ai_surfaces', 'canvas_phone'];
    await open('on', 'ws-surfaces', [], [...surfaces, 'mvx_moodboard_palette']);
    expect(there('surface-moodboard')).toBe(true);
    screen.unmount();
    await open('on', 'ws-surfaces', [], surfaces);
    expect(there('surface-moodboard')).toBe(false);
  });
});

describe('what was said is wrong with a picture (AI-11 walk step 5)', () => {
  const picture = wsConcept(2, true, { version_id: made.id });
  const run = wsRun({ status: 'done', concepts: [picture] });
  const said = (feedback: 'changed_structure' | 'liked') =>
    jest.spyOn(aiApi, 'run').mockResolvedValue({
      outputs: [{ id: picture.output_id, feedback, feedback_text: null }],
    } as never);
  const row = async () => {
    await open('off', '', [run]);
    await act(async () => {
      for (let i = 0; i < 10; i += 1) await Promise.resolve();
    });
    return screen.getByTestId('ws-problem');
  };

  it('is there when the design is opened again', async () => {
    const read = said('changed_structure');
    expect(await row()).toHaveTextContent('Feedback sent. Change it');
    expect(read).toHaveBeenCalledWith(run.run_id);
    expect(read).toHaveBeenCalledTimes(1);
  });

  it('a like is not a complaint, and an unread answer asks again', async () => {
    said('liked');
    expect(await row()).toHaveTextContent('What is wrong?');
    screen.unmount();
    jest.spyOn(aiApi, 'run').mockRejectedValue(new Error('offline'));
    expect(await row()).toHaveTextContent('What is wrong?');
  });
});

describe('a design that cannot be opened', () => {
  const cannot = (code: string, status: number) => {
    mockFlags = { ai_workspace: { state: 'on' } };
    mockProject = null;
    Object.assign(mockWs, {
      status: 'failed',
      cachedAt: null,
      failure: { ok: false, status, code, details: {} },
    });
    render(
      <GestureHandlerRootView>
        <SafeAreaProvider
          initialMetrics={{
            frame: { x: 0, y: 0, width: 390, height: 844 },
            insets: { top: 0, left: 0, right: 0, bottom: 0 },
          }}
        >
          <ToastProvider>
            <WorkspaceProjectScreen projectId={made.project_id} />
          </ToastProvider>
        </SafeAreaProvider>
      </GestureHandlerRootView>,
    );
  };

  it('tells a professional that it is for the homeowner side, not that the connection failed', () => {
    cannot('ROLE_REQUIRED', 403);
    expect(screen.getByText(/Switch to homeowner from your account/)).toBeTruthy();
    expect(screen.queryByText(/Check your connection/)).toBeNull();
  });

  it('says so when Tatva could not be reached', () => {
    cannot('NETWORK', 0);
    expect(screen.getByText(/Check your connection/)).toBeTruthy();
  });

  it('a professional is told before choosing a photo, and is offered no upload', () => {
    mockRole = 'professional';
    mockFlags = { ai_workspace: { state: 'on' } };
    render(
      <SafeAreaProvider
        initialMetrics={{
          frame: { x: 0, y: 0, width: 390, height: 844 },
          insets: { top: 0, left: 0, right: 0, bottom: 0 },
        }}
      >
        <WorkspaceHomeRoute />
      </SafeAreaProvider>,
    );
    mockRole = 'homeowner';
    expect(screen.getByText(/Switch to homeowner from your account/)).toBeTruthy();
    expect(screen.queryByText('Upload room photo')).toBeNull();
  });
});
