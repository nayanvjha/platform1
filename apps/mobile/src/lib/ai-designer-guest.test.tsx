import type * as ReactModule from 'react';
import { act, fireEvent, screen } from '@testing-library/react-native';
import { AUTO_STYLE_CARD, workspaceRoomTypeList, type AiStatus, type Me } from '@tatva/contracts';
import type * as Zod from 'zod';
import DesignerRoute from '@/app/ai/designer';
import AssistantRoute from '@/app/design/[id]/assistant';
import { DESIGNER_COPY } from '@/components/ai-workspace/designer-model';
import { dropGuestDesign } from '@/components/ai-workspace/DesignerGuest';
import type * as ApiModule from '@/lib/api';
import { NetworkError } from '@/lib/api';
import { resetFeatures } from '@/lib/features';
import { signInFlow } from '@/lib/sign-in-flow';
import { emitConnection, show } from '@/lib/testing/fixtures';
import { WS_PROJECT, wsId, wsProject, wsRun } from '@/lib/testing/workspace-fixtures';

// AI-01: signed out, a sample room and every step (FR-7); after sign-in the choices are offered,
// never started; an idea's start (FR-1); the photo's size rule (FR-4); one run per press (R1).

type RequestOpts = { method?: string; body?: unknown; idempotencyKey?: string };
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
  Redirect: ({ href }: { href: string }) => {
    mockReplace(href);
    return null;
  },
  useLocalSearchParams: () => mockParams,
  useFocusEffect: (cb: () => void) => {
    const React = jest.requireActual<typeof ReactModule>('react');
    React.useEffect(cb, [cb]);
  },
}));
jest.mock('@/lib/session/store', () => ({ sessionStore: { get: () => Promise.resolve('token') } }));
let mockState: unknown = { kind: 'signed_out' };
const signedIn = {
  kind: 'signed_in',
  me: { active_role: 'homeowner', status: 'active', suspension: null } as unknown as Me,
};
jest.mock('@/lib/auth', () => {
  const { z } = jest.requireActual<typeof Zod>('zod');
  return { useAuth: () => ({ state: mockState, setMe: jest.fn() }), NoContent: z.undefined() };
});
jest.mock('@/lib/offline-cache', () => ({
  readLaunch: () => Promise.resolve(null),
  writeLaunch: () => undefined,
  readCache: () => Promise.resolve(null),
  writeCache: () => undefined,
  dropCache: () => undefined,
}));
const mockIntake = jest.fn<Promise<unknown>, [unknown, { maxEdge?: number }]>();
jest.mock('@/lib/photo-intake', () => ({
  STILL_CHECKING_RETRY_MS: 5000,
  intakeStart: () => ({ kind: 'upload' }),
  intakePhoto: (p: unknown, o: { maxEdge?: number }) => mockIntake(p, o),
  sampleAsPicked: () => Promise.resolve({ uri: 'file://sample.jpg', width: 1200, height: 900 }),
}));
let mockPicked: unknown = null;
jest.mock('@/lib/room-photo', () => ({ pickRoomPhoto: () => Promise.resolve(mockPicked) }));
jest.mock('@/components/design/assistant/AssistantScreen', () => ({ AssistantScreen: () => null }));

const STYLE = {
  id: wsId(70),
  slug: 'japandi',
  display_name: 'Japandi',
  summary: 'TEST FIXTURE',
  swatch: ['#F9F6EE', '#1E1D1A', '#7D5D2E'],
  swatch_label: 'Ivory, ink, bronze',
  materials: ['light-oak', 'cane'],
  best_room_types: ['living'],
};
const IDEA = {
  id: wsId(80),
  project_title: 'Calm flat',
  professional: { display_name: 'TEST FIXTURE Maker', slug: 'test-maker' },
  styles: [{ slug: 'japandi', name: 'Japandi' }],
  room_type: 'living',
};
const status: AiStatus = {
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
};
let runs: (() => Promise<unknown>)[] = [];
function serve(project = wsProject(), extra: string[] = []) {
  let options: object = { budget_band: null, wall_facing: null, vastu: null };
  let settings: object = project.settings;
  mockRequest.mockImplementation((path, opts) => {
    const key = `${opts?.method ?? 'GET'} ${path}`;
    if (key === 'GET /app/features')
      return Promise.resolve({
        flags: Object.fromEntries(
          ['ai', 'ai_workspace', 'ai_redesign', 'mvx_ai_designer_entry', ...extra].map((k) => [
            k,
            { state: 'on', missing: [] },
          ]),
        ),
      });
    if (key === 'GET /ai/status') return Promise.resolve(status);
    if (key === 'GET /workspace/styles')
      return Promise.resolve({ items: [STYLE], auto: { ...AUTO_STYLE_CARD } });
    if (key === 'GET /workspace/room-types') return Promise.resolve(workspaceRoomTypeList());
    if (key === `GET /ideas/${IDEA.id}`) return Promise.resolve(IDEA);
    if (path === `/workspace/projects/${WS_PROJECT}/room-options`) {
      options = { ...options, ...(opts?.body as object | undefined) };
      return Promise.resolve(options);
    }
    if (key === 'POST /workspace/projects') return Promise.resolve(project);
    if (key === `PATCH /workspace/projects/${WS_PROJECT}`)
      settings = (opts!.body as { settings: object }).settings;
    if (path === `/workspace/projects/${WS_PROJECT}`)
      return Promise.resolve({ ...project, settings });
    if (path.endsWith('/generations')) return runs.shift()!();
    return Promise.reject(new Error(`unexpected ${key}`));
  });
}
const calls = (method: string, path: string) =>
  mockRequest.mock.calls.filter(([p, o]) => (o?.method ?? 'GET') === method && p === path);
const writes = () => mockRequest.mock.calls.filter(([, o]) => (o?.method ?? 'GET') !== 'GET');
const flush = () =>
  act(async () => {
    for (let i = 0; i < 20; i += 1) await Promise.resolve();
  });
const press = async (id: string) => {
  act(() => {
    fireEvent.press(screen.getByTestId(id));
  });
  await flush();
};
const open = async () => {
  show(<DesignerRoute />);
  await flush();
};
const SAMPLE = 'ws-sample-bedroom-panelled-headboard.jpg';

beforeEach(() => {
  mockRequest.mockReset();
  mockPush.mockReset();
  mockReplace.mockReset();
  mockIntake.mockReset();
  mockIntake.mockResolvedValue({
    kind: 'checked',
    fileId: wsId(50),
    room: { setId: wsId(51), lowResolution: false },
    result: 'good',
  });
  mockState = { kind: 'signed_out' };
  mockParams = {};
  mockPicked = null;
  runs = [];
  dropGuestDesign();
  signInFlow.reset();
  resetFeatures();
  emitConnection(true, true);
});

describe('AI-01 signed out (FR-7)', () => {
  it('goes through every step with a sample room and sends nothing; making it asks for sign-in', async () => {
    serve();
    await open();
    expect(screen.getByText(DESIGNER_COPY.guestPhoto)).toBeTruthy();
    await press(SAMPLE);
    expect(screen.getByText('Step 2 of 5')).toBeTruthy();
    await press('designer-next');
    await press('designer-next');
    act(() => {
      fireEvent.changeText(screen.getByTestId('designer-sentence'), 'warm and calm');
    });
    await press('designer-next');
    expect(screen.getByText('Step 5 of 5')).toBeTruthy();
    expect(screen.getByText('warm and calm')).toBeTruthy();
    expect(screen.getByText(DESIGNER_COPY.label)).toBeTruthy();
    await press('designer-guest-go');
    expect(mockPush).toHaveBeenCalledWith('/sign-in');
    expect(signInFlow.takeReturn()).toBe('/ai/designer');
    expect(writes()).toHaveLength(0);
    expect(mockIntake).not.toHaveBeenCalled();
  });

  it('after sign-in the choices are offered and start only on a press, then open at step 5', async () => {
    serve();
    await open();
    await press(SAMPLE);
    for (let i = 0; i < 3; i += 1) await press('designer-next');
    await press('designer-guest-go');
    screen.unmount();
    mockState = signedIn;
    await open();
    expect(screen.getByTestId('designer-guest-kept')).toBeTruthy();
    expect(mockIntake).not.toHaveBeenCalled();
    await press('designer-guest-use');
    await flush();
    expect(calls('POST', '/workspace/projects')[0]![1]!.body).toEqual({
      source_photo_set_id: wsId(51),
      source: { kind: 'sample', id: 'bedroom-panelled-headboard' },
    });
    expect(screen.getByText('Step 5 of 5')).toBeTruthy();
    expect(screen.getByTestId('designer-go')).toBeTruthy();
    expect(mockRequest.mock.calls.some(([p]) => p.endsWith('/generations'))).toBe(false);
  });
});

describe('AI-03 signed out', () => {
  it('the budget feel is kept through sign-in and saved with the design', async () => {
    serve(undefined, ['mvx_ai_looks']);
    await open();
    await press(SAMPLE);
    await press('designer-next');
    await press('designer-next');
    // The bedroom's preset filled it; the direction waits until there is a design.
    await press('designer-option-vastu');
    expect(screen.getByTestId('designer-vastu-note')).toBeTruthy();
    expect(screen.queryByTestId('ws-vastu-facing')).toBeNull();
    await press('designer-option-done');
    await press('designer-option-budget');
    act(() => {
      fireEvent.press(screen.getByRole('radio', { name: 'Premium' }));
    });
    await press('designer-option-done');
    await press('designer-next');
    expect(screen.getByLabelText('Budget feel: Premium')).toBeTruthy();
    await press('designer-guest-go');
    expect(writes()).toHaveLength(0);
    screen.unmount();
    mockState = signedIn;
    await open();
    await press('designer-guest-use');
    await flush();
    expect(
      calls('PATCH', `/workspace/projects/${WS_PROJECT}/room-options`).map(([, o]) => o!.body),
    ).toEqual([{ budget_band: 'premium' }]);
  });
});

describe('AI-01 signed in', () => {
  beforeEach(() => {
    mockState = signedIn;
  });

  it('refuses a photo under 512 px on its short side before anything is sent, and resizes to 1,536', async () => {
    serve();
    await open();
    mockPicked = { uri: 'file://small.jpg', width: 1400, height: 480 };
    await press('ws-upload');
    expect(screen.getByText(DESIGNER_COPY.tooSmall)).toBeTruthy();
    expect(mockIntake).not.toHaveBeenCalled();
    mockPicked = { uri: 'file://room.jpg', width: 4000, height: 3000 };
    await press('ws-upload');
    expect(mockIntake.mock.calls[0]![1]).toMatchObject({ maxEdge: 1536, aimBytes: 200_000 });
  });

  it('starts from an idea: names it, says the picture is not sent, and picks its look', async () => {
    mockParams = { idea: IDEA.id };
    serve();
    await open();
    expect(screen.getByTestId('designer-idea')).toBeTruthy();
    mockPicked = { uri: 'file://room.jpg', width: 4000, height: 3000 };
    await press('ws-upload');
    expect(calls('POST', '/workspace/projects')[0]![1]!.body).toEqual({
      source_photo_set_id: wsId(51),
      source: { kind: 'idea', id: IDEA.id },
    });
    for (let i = 0; i < 3; i += 1) await press('designer-next');
    expect(screen.getByText('Japandi')).toBeTruthy();
  });

  it('a double tap is one run, and a retry after a lost answer is the same press', async () => {
    serve();
    await open();
    mockPicked = { uri: 'file://room.jpg', width: 4000, height: 3000 };
    await press('ws-upload');
    for (let i = 0; i < 3; i += 1) await press('designer-next');
    runs = [
      () => Promise.reject(new NetworkError('r1', true, false)),
      () => Promise.resolve(wsRun({ run_id: wsId(21), status: 'queued', stage: 'queued' })),
    ];
    const go = screen.getByTestId('designer-go');
    act(() => {
      fireEvent.press(go);
      fireEvent.press(go);
    });
    await flush();
    const path = `/workspace/projects/${WS_PROJECT}/generations`;
    expect(calls('POST', path)).toHaveLength(1);
    await press('designer-go');
    const keys = calls('POST', path).map(([, o]) => o!.idempotencyKey);
    expect(keys).toHaveLength(2);
    expect(keys[0]).toBeTruthy();
    expect(keys[1]).toBe(keys[0]);
  });
});

describe('AI-01 the assistant link (FR-6)', () => {
  it('without a real design it opens the guided flow; with one the assistant stays', async () => {
    serve();
    mockParams = { id: 'new' };
    show(<AssistantRoute />);
    await flush();
    expect(mockReplace).toHaveBeenCalledWith('/ai/designer');
    screen.unmount();
    mockReplace.mockClear();
    mockParams = { id: wsId(1) };
    show(<AssistantRoute />);
    await flush();
    expect(mockReplace).not.toHaveBeenCalled();
  });
});
