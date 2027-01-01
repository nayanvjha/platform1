import type * as ReactModule from 'react';
import { act, fireEvent, screen } from '@testing-library/react-native';
import {
  AUTO_STYLE_CARD,
  SAVE_SHARE_COPY,
  workspaceRoomTypeList,
  type AiStatus,
  type Me,
  type WorkspaceProject,
} from '@tatva/contracts';
import type * as Zod from 'zod';
import WorkspaceProjectRoute from '@/app/ai/workspace/[projectId]';
import { ApiError } from '@/lib/api';
import type * as ApiModule from '@/lib/api';
import { resetFeatures } from '@/lib/features';
import { emitConnection, show } from '@/lib/testing/fixtures';
import {
  WS_PROJECT,
  wsConcept,
  wsId,
  wsProject,
  wsRun,
  wsVersion,
} from '@/lib/testing/workspace-fixtures';

// Route-level wiring of the More row buttons behind their switches (AI-09 Shop the look and AI-12
// Save and share). Every id is a TEST FIXTURE.

type RequestOpts = { method?: string; body?: unknown };
const mockRequest = jest.fn<Promise<unknown>, [string, RequestOpts?]>();
jest.mock('@/lib/api', () => {
  const actual = jest.requireActual<typeof ApiModule>('@/lib/api');
  return {
    ...actual,
    api: { request: (path: string, opts?: RequestOpts) => mockRequest(path, opts) },
  };
});
const mockPush = jest.fn<void, unknown[]>();
const mockReplace = jest.fn<void, unknown[]>();
let mockParams: Record<string, string | undefined> = {};
jest.mock('expo-router', () => ({
  router: {
    push: (...a: unknown[]) => mockPush(...a),
    replace: (...a: unknown[]) => mockReplace(...a),
    back: jest.fn(),
    canGoBack: () => true,
  },
  useLocalSearchParams: () => mockParams,
  useFocusEffect: (cb: () => void) => {
    const React = jest.requireActual<typeof ReactModule>('react');
    React.useEffect(cb, [cb]);
  },
}));
jest.mock('@/lib/session/store', () => ({ sessionStore: { get: () => Promise.resolve('token') } }));
const mockAuth = {
  state: {
    kind: 'signed_in',
    me: { active_role: 'homeowner', status: 'active', suspension: null } as unknown as Me,
  },
  setMe: jest.fn(),
};
jest.mock('@/lib/auth', () => {
  const { z } = jest.requireActual<typeof Zod>('zod');
  return { useAuth: () => mockAuth, NoContent: z.undefined() };
});
const mockCache = new Map<string, unknown>();
jest.mock('@/lib/offline-cache', () => ({
  readLaunch: () => Promise.resolve(null),
  writeLaunch: () => undefined,
  readCache: (key: string) =>
    Promise.resolve(
      mockCache.has(key)
        ? { value: mockCache.get(key), savedAt: '2026-11-23T09:00:00.000Z' }
        : null,
    ),
  writeCache: (key: string, value: unknown) => mockCache.set(key, value),
  dropCache: (key: string) => mockCache.delete(key),
}));
type IntakeOpts = { onProgress: (p: number) => void };
const mockIntake = jest.fn<Promise<unknown>, [unknown, IntakeOpts]>();
const mockSample = jest.fn<Promise<unknown>, unknown[]>();
jest.mock('@/lib/photo-intake', () => ({
  STILL_CHECKING_RETRY_MS: 5000,
  intakeStart: () => ({ kind: 'upload' }),
  intakePhoto: (p: unknown, o: IntakeOpts) => mockIntake(p, o),
  sampleAsPicked: (...a: unknown[]) => mockSample(...a),
}));

type Flags = Record<string, 'on' | 'off' | 'not_set_up'>;
const status = (over: Partial<AiStatus> = {}): AiStatus => ({
  enabled: true,
  paused: false,
  consent: {
    required: false,
    given_at: '2026-11-01T00:00:00.000Z',
    notice_id: wsId(99),
    notice_version: '1',
  },
  active_run_id: null,
  capabilities: {
    room_redesign: { enabled: true, remaining: 5, reset_at: '2026-11-26T00:00:00.000Z' },
  },
  data_processing_regions: [],
  ...over,
});

type Handler = (opts?: RequestOpts) => Promise<unknown>;
function serve(
  {
    flags = {
      ai: 'on',
      ai_workspace: 'on',
      ai_redesign: 'on',
      sharing: 'on',
      design_exports: 'on',
    },
    project = wsProject(),
    ai = status(),
  }: { flags?: Flags; project?: WorkspaceProject | (() => WorkspaceProject); ai?: AiStatus } = {},
  over: Record<string, Handler> = {},
) {
  mockRequest.mockImplementation((path, opts) => {
    const key = `${opts?.method ?? 'GET'} ${path}`;
    const hit = Object.keys(over).find((k) => key === k || key.startsWith(k));
    if (hit) return over[hit]!(opts);
    if (key === 'GET /app/features')
      return Promise.resolve({
        flags: Object.fromEntries(
          Object.entries(flags).map(([k, s]) => [k, { state: s, missing: [] }]),
        ),
      });
    if (key === 'GET /ai/status') return Promise.resolve(ai);
    if (key === 'GET /workspace/styles')
      return Promise.resolve({ items: [], auto: { ...AUTO_STYLE_CARD } });
    if (key === 'GET /workspace/room-types') return Promise.resolve(workspaceRoomTypeList());
    if (key === `GET /workspace/projects/${WS_PROJECT}`)
      return Promise.resolve(typeof project === 'function' ? project() : project);
    if (key === `PATCH /workspace/projects/${WS_PROJECT}`) {
      const body = opts?.body as { settings?: object; title?: string };
      const p = typeof project === 'function' ? project() : project;
      return Promise.resolve({
        ...p,
        ...(body.settings ? { settings: body.settings } : {}),
        ...(body.title ? { title: body.title } : {}),
      });
    }
    return Promise.reject(new Error(`unexpected ${key}`));
  });
}
const flush = async (n = 12) => {
  await act(async () => {
    for (let i = 0; i < n; i += 1) await Promise.resolve();
  });
};
const calls = (method: string, prefix: string) =>
  mockRequest.mock.calls.filter(
    ([path, o]) => (o?.method ?? 'GET') === method && path.startsWith(prefix),
  );
const press = async (el: Parameters<typeof fireEvent.press>[0]) => {
  await act(async () => {
    fireEvent.press(el);
    await Promise.resolve();
  });
  await flush();
};

const done = () =>
  wsRun({
    run_id: wsId(20),
    status: 'done',
    stage: 'done',
    concept: 2,
    of: 2,
    concepts: [wsConcept(1, false, { concept_label: 'Warm Japandi' }), wsConcept(2)],
  });
const OFF = { ai: 'on', ai_workspace: 'on', ai_redesign: 'on' } as const;
const ON = { ...OFF, mvx_ai_save_share: 'on' } as const;
const open = async () => {
  mockParams = { projectId: WS_PROJECT };
  show(<WorkspaceProjectRoute />);
  await flush();
};

beforeEach(() => {
  mockRequest.mockReset();
  mockCache.clear();
  mockParams = {};
  resetFeatures();
  emitConnection(true, true);
});

describe('AI-12 Save and share wiring', () => {
  it('the More row offers Save and share with the switch on, and the sheet opens with the label', async () => {
    serve({ flags: ON, project: wsProject({ runs: [done()] }) });
    await open();
    await press(screen.getByTestId('ws-more'));
    expect(screen.getByTestId('ws-save-share-open')).toBeTruthy();
    await press(screen.getByTestId('ws-save-share-open'));
    expect(screen.getByTestId('ws-saveshare-sheet')).toBeTruthy();
    expect(screen.getByTestId('ws-saveshare-keep')).toBeTruthy();
    expect(screen.getByTestId('ws-saveshare-label')).toBeTruthy();
  });

  it('is absent with the switch off', async () => {
    serve({ flags: OFF, project: wsProject({ runs: [done()] }) });
    await open();
    await press(screen.getByTestId('ws-more'));
    expect(screen.queryByTestId('ws-save-share-open')).toBeNull();
  });
});

describe('INT-03 AC-7: the Tatva AI concept', () => {
  const concept = () => {
    const v = wsVersion(1);
    return wsProject({
      runs: [{ ...done(), concepts: [wsConcept(1, true, { version_id: v.id })] }],
      versions: [v],
    });
  };
  const more = async (flags: Flags) => {
    serve({ flags, project: concept() });
    await open();
    await press(screen.getByTestId('ws-more'));
  };

  it('offers no professionals search with the look switch off', async () => {
    await more(OFF);
    expect(screen.queryByTestId('ws-find-pros')).toBeNull();
  });
  it('nor does Save and share', async () => {
    await more(ON);
    await press(screen.getByTestId('ws-save-share-open'));
    expect(screen.getByTestId('ws-saveshare-sheet')).toBeTruthy();
    expect(screen.queryByTestId('ws-saveshare-ask')).toBeNull();
  });
  it('both are there with it on', async () => {
    await more({ ...OFF, mvx_look_search: 'on' });
    expect(screen.getByTestId('ws-find-pros')).toBeTruthy();
    screen.unmount();
    resetFeatures();
    await more({ ...ON, mvx_look_search: 'on' });
    await press(screen.getByTestId('ws-save-share-open'));
    expect(screen.getByTestId('ws-saveshare-ask')).toBeTruthy();
  });
});

describe('AI-12 FR-10: deleting one picture', () => {
  const v1 = wsVersion(1);
  const concept = () =>
    wsProject({
      runs: [
        {
          ...done(),
          concepts: [wsConcept(1, true, { version_id: v1.id }), wsConcept(2)],
        },
      ],
      versions: [v1],
    });
  const openRemove = async (over: Record<string, Handler>) => {
    serve({ flags: ON, project: concept() }, over);
    await open();
    await press(screen.getByTestId('ws-more'));
    await press(screen.getByTestId('ws-save-share-open'));
    await press(screen.getByTestId('ws-saveshare-remove-button'));
  };

  it('asks first, says what stays, then deletes the version', async () => {
    await openRemove({
      [`DELETE /rooms/versions/${v1.id}`]: () =>
        Promise.resolve({ project_id: WS_PROJECT, current_version_id: null, items: [] }),
    });
    expect(calls('DELETE', '/rooms/versions/')).toHaveLength(0);
    expect(screen.getByText(SAVE_SHARE_COPY.removeBody)).toBeTruthy();
    expect(SAVE_SHARE_COPY.removeBody).toContain(SAVE_SHARE_COPY.copiesStay);
    await press(screen.getByText(SAVE_SHARE_COPY.removeYes));
    expect(calls('DELETE', '/rooms/versions/').map(([p]) => p)).toEqual([
      `/rooms/versions/${v1.id}`,
    ]);
    expect(screen.queryByText(SAVE_SHARE_COPY.removeBody)).toBeNull();
  });

  it('says why an approved picture was not deleted', async () => {
    await openRemove({
      [`DELETE /rooms/versions/${v1.id}`]: () =>
        Promise.reject(new ApiError('INVALID_STATE', 409, 'r', { reason: 'approved' })),
    });
    await press(screen.getByText(SAVE_SHARE_COPY.removeYes));
    expect(screen.getByText(SAVE_SHARE_COPY.removeRefused.approved!)).toBeTruthy();
  });

  it('is not offered for a picture that is not a version yet', async () => {
    serve({ flags: ON, project: wsProject({ runs: [done()] }) });
    await open();
    await press(screen.getByTestId('ws-more'));
    await press(screen.getByTestId('ws-save-share-open'));
    expect(screen.queryByTestId('ws-saveshare-remove')).toBeNull();
  });
});
