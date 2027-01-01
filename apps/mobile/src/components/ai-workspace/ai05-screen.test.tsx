/*
 * AI-05: the way in, on the real design screen. "Edit" opens "Edit one object" only while
 * `mvx_ai_object_edit` is on; with it off the screen opens the editor it always had. The server
 * and the phone's own state are TEST FIXTURES.
 */
import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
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
const mockChip = jest.fn((_: string) => null);

jest.mock('@/components/projects/ProjectChip', () => ({
  ProjectChip: ({ projectId }: { projectId: string }) => mockChip(projectId),
}));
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
  home?: string | null,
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
    ...(home === undefined ? {} : { home_project_id: home }),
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

describe('INT-01 FR-5: the home project a finished design is filed in', () => {
  it.each([
    ['is named', 'home-1', ['home-1']],
    ['is left out for a design in no project', null, []],
    ['is left out when the server says nothing', undefined, []],
  ])('%s', async (_, home, want) => {
    mockChip.mockClear();
    await open('off', '', [], [], home);
    expect([...new Set(mockChip.mock.calls.map(([id]) => id))]).toEqual(want);
  });
});

describe('AI-05 on the design screen', () => {
  it('Edit opens "Edit one object" while its switch is on', async () => {
    await open('on');
    expect(there('object-panel')).toBe(true);
    expect(there('object-preview')).toBe(true);
    expect(there('ws-edit-apply')).toBe(false);
  });

  // With the photo tools on (as on the test server), "Continue from this" stands in for the menu row.
  it.each([
    ['on', true],
    ['off', false],
  ] as const)('Continue from this follows the same switch: %s', async (state, objects) => {
    await open(state, 'ws-continue', [], ['ahs_photo_tools']);
    expect(there('ws-edit-region')).toBe(false);
    expect(there('object-panel')).toBe(objects);
    expect(there('ws-edit-apply')).toBe(!objects);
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

describe('thumbs on a Tatva AI picture (AI-11 walk steps 1 and 5)', () => {
  const picture = wsConcept(2, true, { version_id: made.id });
  const run = wsRun({ status: 'done', concepts: [picture] });
  const output = (feedback: string | null) =>
    ({ id: picture.output_id, feedback, feedback_text: null }) as never;
  const look = async (before: string | null | Error) => {
    const read = jest.spyOn(aiApi, 'run');
    if (before instanceof Error) read.mockRejectedValue(before);
    else read.mockResolvedValue({ outputs: [output(before)] } as never);
    await open('off', '', [run]);
    await settle();
    return read;
  };
  const settle = () =>
    act(async () => {
      for (let i = 0; i < 10; i += 1) await Promise.resolve();
    });
  const up = () => screen.getByRole('button', { name: 'This is good' });
  const down = () => screen.getByRole('button', { name: 'Something is wrong' });

  it('stand under an edited look too, on the picture its own run made', async () => {
    jest.spyOn(aiApi, 'run').mockResolvedValue({
      outputs: [
        { id: 'edited-output', file_id: made.file_id, feedback: null, feedback_text: null },
      ],
    } as never);
    const said = jest.spyOn(aiApi, 'updateOutput').mockResolvedValue({
      id: 'edited-output',
      feedback: 'liked',
      feedback_text: null,
    } as never);
    await open('off', '');
    await settle();
    fireEvent.press(up());
    await settle();
    expect(said).toHaveBeenCalledWith(made.run_id, 'edited-output', {
      feedback: 'liked',
      feedback_text: null,
    });
    expect(up()).toBeSelected();
    said.mockRestore();
  });

  it('stand beside the label, 48 high, and not in More', async () => {
    await look(null);
    expect(within(screen.getByTestId('ws-canvas-line')).getByTestId('ws-thumbs')).toBeTruthy();
    for (const b of [up(), down()]) {
      expect(StyleSheet.flatten(b.props.style as object)).toMatchObject({ width: 48, height: 48 });
      expect(b).not.toBeSelected();
    }
    expect(there('ws-problem')).toBe(false);
  });

  it('up is saved at once and stays marked', async () => {
    await look(null);
    const send = jest.spyOn(aiApi, 'updateOutput').mockResolvedValue(output('liked'));
    fireEvent.press(up());
    await settle();
    expect(send).toHaveBeenCalledWith(run.run_id, picture.output_id, {
      feedback: 'liked',
      feedback_text: null,
    });
    expect(screen.getByText('Feedback sent')).toBeTruthy();
    expect(up()).toBeSelected();
    fireEvent.press(up());
    await settle();
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('up that could not be sent says so and is not marked', async () => {
    await look(null);
    jest.spyOn(aiApi, 'updateOutput').mockRejectedValue(new Error('offline'));
    fireEvent.press(up());
    await settle();
    expect(screen.getByText("Couldn't send. Nothing was lost. Try again.")).toBeTruthy();
    expect(up()).not.toBeSelected();
  });

  it('down opens the reasons, with none chosen after a thumbs up', async () => {
    await look('liked');
    expect(up()).toBeSelected();
    fireEvent.press(down());
    await settle();
    expect(screen.getByText('What is wrong?')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Send' })).toBeDisabled();
  });

  it('what was said on an earlier visit is marked again', async () => {
    const read = await look('changed_structure');
    expect(read).toHaveBeenCalledWith(run.run_id);
    expect(down()).toBeSelected();
    expect(up()).not.toBeSelected();
  });

  it('nothing is marked when it cannot be read', async () => {
    await look(new Error('offline'));
    expect(up()).not.toBeSelected();
    expect(down()).not.toBeSelected();
  });
});

describe('a design seen before, while the server is asked (AI-08 walk step 1)', () => {
  const waiting = (review?: 'held') => {
    mockFlags = { ai_workspace: { state: 'on' } };
    mockProject = null;
    const picture = wsConcept(2, true, review ? { review } : {});
    Object.assign(mockWs, {
      status: 'loading',
      cachedAt: null,
      selected: null,
      saved: wsProject({
        title: 'Reading corner',
        runs: [wsRun({ status: 'done', concepts: [picture] })],
      }),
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
  afterEach(() => {
    mockWs.saved = null;
  });

  it('shows its name, picture and strip, with nothing to press and no offline words', () => {
    waiting();
    expect(screen.getByText('Reading corner')).toBeTruthy();
    expect(screen.getByText('Tatva AI image')).toBeTruthy();
    expect(there('ws-concepts')).toBe(true);
    expect(there('ws-more')).toBe(false);
    expect(there('ws-offline')).toBe(false);
    expect(screen.getByTestId('ws-saved-look').props.pointerEvents).toBe('none');
  });

  it('a picture held by the safety check stays off it', () => {
    waiting('held');
    expect(there('ws-saved-look')).toBe(true);
    expect(screen.queryByText('Tatva AI image')).toBeNull();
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
