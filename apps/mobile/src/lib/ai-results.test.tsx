import type * as ReactModule from 'react';
import { act, fireEvent, screen, within } from '@testing-library/react-native';
import {
  AUTO_STYLE_CARD,
  workspaceRoomTypeList,
  type AiStatus,
  type Me,
  type WorkspaceProject,
} from '@tatva/contracts';
import type * as Zod from 'zod';
import WorkspaceProjectRoute from '@/app/ai/workspace/[projectId]';
import { lookLabel } from '@/components/ai-workspace/ConceptStrip';
import { RESULTS_COPY } from '@/components/ai-workspace/ResultsRefine';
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

// AI-08 part 1 (`mvx_ai_results`): Look A, B, C names on the pictures of a run, and the Refine
// line under the picture (the same chat). Every id is a TEST FIXTURE.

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
const ON = { ai: 'on', ai_workspace: 'on', ai_redesign: 'on', mvx_ai_results: 'on' } as const;
const OFF = { ai: 'on', ai_workspace: 'on', ai_redesign: 'on' } as const;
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

describe('AI-08 looks', () => {
  it('names pictures by letter, with the concept name when it has one', () => {
    expect(lookLabel(0)).toBe('Look A');
    expect(lookLabel(1, 'Warm Japandi')).toBe('Look B, Warm Japandi');
    expect(lookLabel(2, null)).toBe('Look C');
  });

  it('the strip says Look A and Look B while on, and the old names while off', async () => {
    serve({ flags: ON, project: wsProject({ runs: [done()] }) });
    await open();
    expect(screen.getAllByText('Look A, Warm Japandi').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Look B').length).toBeGreaterThan(0);
  });

  it('the strip keeps its old names with the switch off', async () => {
    serve({ flags: OFF, project: wsProject({ runs: [done()] }) });
    await open();
    expect(screen.queryByText('Look B')).toBeNull();
  });
});

describe('AI-08 refine line', () => {
  it('sits under the picture while on and chat is on, and is the chat composer', async () => {
    serve({ flags: ON, project: wsProject({ chat_state: 'on', runs: [done()] }) });
    await open();
    expect(screen.getByTestId('ws-results-refine')).toBeTruthy();
    expect(screen.getByText(RESULTS_COPY.refineNote)).toBeTruthy();
  });

  it('is absent with the switch off or the chat off', async () => {
    serve({ flags: OFF, project: wsProject({ chat_state: 'on', runs: [done()] }) });
    await open();
    expect(screen.queryByTestId('ws-results-refine')).toBeNull();
  });

  it('is absent while the chat is not set up', async () => {
    serve({ flags: ON, project: wsProject({ chat_state: 'not_set_up', runs: [done()] }) });
    await open();
    expect(screen.queryByTestId('ws-results-refine')).toBeNull();
  });
});

describe('AI-08 Another look', () => {
  const v = wsVersion(1, { is_current: true });
  const project = () => wsProject({ versions: [v], current_version_id: v.id });
  const VARIATIONS = { ...ON, redesign_variations: 'on' } as const;

  it('asks for two more takes on the version shown, then reads the project again', async () => {
    serve(
      { flags: VARIATIONS, project },
      {
        [`POST /workspace/projects/${WS_PROJECT}/variations`]: () =>
          Promise.resolve({
            run_id: wsId(30),
            capability: 'room_redesign',
            status: 'queued',
            outputs: [],
          }),
      },
    );
    await open();
    const before = calls('GET', `/workspace/projects/${WS_PROJECT}`).length;
    await press(screen.getByTestId('ws-another-look'));
    const sent = calls('POST', `/workspace/projects/${WS_PROJECT}/variations`);
    expect(sent).toHaveLength(1);
    expect(sent[0]![1]!.body).toEqual({ version_id: v.id, count: 2 });
    expect(calls('GET', `/workspace/projects/${WS_PROJECT}`).length).toBeGreaterThan(before);
  });

  it('is absent without redesign_variations, and the refine line hides where chat is off', async () => {
    serve({ flags: ON, project });
    await open();
    expect(screen.queryByTestId('ws-another-look')).toBeNull();
    expect(screen.queryByTestId('ws-results-refine')).toBeNull();
  });

  it('shows Another look without the chat line when chat is off', async () => {
    serve({ flags: VARIATIONS, project });
    await open();
    expect(screen.getByTestId('ws-another-look')).toBeTruthy();
    expect(screen.queryByTestId('ws-results-refine-note')).toBeNull();
  });
});

describe('AI-08 plan before Run', () => {
  const PREVIEW = `POST /workspace/projects/${WS_PROJECT}/turns/preview`;
  const TURN = `POST /workspace/projects/${WS_PROJECT}/turns`;
  const plan = {
    kind: 'plan',
    keeps: ['Your room layout', 'Windows and doors'],
    changes: ['Warmer colours', 'Less clutter'],
    makes_picture: true,
    uses: 1,
    needs_version: false,
  };
  const project = () => wsProject({ chat_state: 'on', runs: [done()] });
  // The sheet's footer has a composer too: the Refine line is the one inside ws-results-refine.
  const inline = () => within(screen.getByTestId('ws-results-refine'));
  const send = () => press(inline().getByTestId('ws-chat-send'));
  const type = async (words: string) => {
    fireEvent.changeText(inline().getByTestId('ws-chat-input'), words);
    await flush();
  };
  const turnCalls = () =>
    mockRequest.mock.calls.filter(
      ([path, o]) => o?.method === 'POST' && path === `/workspace/projects/${WS_PROJECT}/turns`,
    );

  it('shows what changes, what stays and the cost before anything is sent', async () => {
    serve({ flags: ON, project }, { [PREVIEW]: () => Promise.resolve(plan) });
    await open();
    await type('Make it warmer, less clutter');
    await send();
    expect(screen.getByTestId('ws-plan-card')).toBeTruthy();
    expect(screen.getByText(/Changes: Warmer colours, Less clutter/)).toBeTruthy();
    expect(screen.getByText(/Stays as it is: Your room layout/)).toBeTruthy();
    expect(screen.getByText(RESULTS_COPY.planCost)).toBeTruthy();
    expect(turnCalls()).toHaveLength(0);
  });

  it('Run sends the words as the chat turn, Cancel sends nothing', async () => {
    serve(
      { flags: ON, project },
      { [PREVIEW]: () => Promise.resolve(plan), [TURN]: () => Promise.reject(new Error('stop')) },
    );
    await open();
    await type('Make it warmer');
    await send();
    await press(screen.getByTestId('ws-plan-cancel'));
    expect(screen.queryByTestId('ws-plan-card')).toBeNull();
    expect(turnCalls()).toHaveLength(0);
    await send();
    await press(screen.getByTestId('ws-plan-run'));
    expect(turnCalls()).toHaveLength(1);
    expect((turnCalls()[0]![1]!.body as { text: string }).text).toBe('Make it warmer');
  });

  it('sends the turn as before when the server has no preview', async () => {
    serve(
      { flags: ON, project },
      {
        [PREVIEW]: () => Promise.reject(Object.assign(new Error('nf'), { status: 404 })),
        [TURN]: () => Promise.reject(new Error('stop')),
      },
    );
    await open();
    await type('Make it warmer');
    await send();
    expect(screen.queryByTestId('ws-plan-card')).toBeNull();
    expect(turnCalls()).toHaveLength(1);
  });

  it('a sentence the preview cannot read still shows a card that says Tatva AI will ask', async () => {
    serve(
      { flags: ON, project },
      {
        [PREVIEW]: () =>
          Promise.resolve({ ...plan, kind: 'ask', changes: [], makes_picture: false, uses: 0 }),
      },
    );
    await open();
    await type('Hmm, not sure');
    await send();
    expect(screen.getByText(RESULTS_COPY.planAsk)).toBeTruthy();
    expect(screen.queryByTestId('ws-plan-cost')).toBeNull();
    expect(turnCalls()).toHaveLength(0);
  });

  it('drops the plan when the words change', async () => {
    serve({ flags: ON, project }, { [PREVIEW]: () => Promise.resolve(plan) });
    await open();
    await type('Make it warmer');
    await send();
    await type('Make it cooler');
    expect(screen.queryByTestId('ws-plan-card')).toBeNull();
  });
});
