import * as Chip from '@/components/projects/ProjectChip';
import type * as ReactModule from 'react';
import { setOfflineStripHeight } from '@/lib/offline-strip';
import { allowanceLine, startedRuns } from '@/components/ai-workspace/workspace-model';
import { act, fireEvent, screen, within } from '@testing-library/react-native';
import {
  AUTO_STYLE_CARD,
  workspaceRoomTypeList,
  type AiStatus,
  type Me,
  type WorkspaceProject,
} from '@tatva/contracts';
import type * as Zod from 'zod';
import DesignerRoute from '@/app/ai/designer';
import type * as ApiModule from '@/lib/api';
import { ApiError, NetworkError } from '@/lib/api';
import { resetFeatures } from '@/lib/features';
import { emitConnection, show } from '@/lib/testing/fixtures';
import { WS_PROJECT, wsId, wsProject, wsReading, wsRun } from '@/lib/testing/workspace-fixtures';
import {
  DESIGNER_COPY,
  DESIGNER_DRAFT_KEY,
  DESIGNER_SENTENCE_MAX,
  briefFromParam,
} from '@/components/ai-workspace/designer-model';

// AI-01: the guided flow rendered end to end from a kept draft, with the API stubbed in the real
// contracts shape (every id is a TEST FIXTURE): Next through job and look to Go, the sentence kept
// across steps, the generate body, and a draft whose design is gone falling back to the photo.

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
  cacheScope: () => 'member-1',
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
    flags = { ai: 'on', ai_workspace: 'on', ai_redesign: 'on', mvx_ai_designer_entry: 'on' },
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
const calls = (method: string, prefix: string) =>
  mockRequest.mock.calls.filter(
    ([p, o]) => (o?.method ?? 'GET') === method && p.startsWith(prefix),
  );
const flush = async (n = 12) => {
  await act(async () => {
    for (let i = 0; i < n; i += 1) await Promise.resolve();
  });
};
const press = async (el: Parameters<typeof fireEvent.press>[0]) => {
  await act(async () => {
    fireEvent.press(el);
    await Promise.resolve();
  });
  await flush();
};

beforeEach(() => {
  mockRequest.mockReset();
  mockReplace.mockReset();
  mockCache.clear();
  mockParams = { resume: '1' };
  resetFeatures();
  emitConnection(true, true);
});

describe('AI-01 DesignerFlow', () => {
  it('resumes at step 2, keeps the sentence across steps, and Go sends the choices', async () => {
    mockCache.set(DESIGNER_DRAFT_KEY, { project_id: WS_PROJECT, step: 'room', job: 'redesign' });
    serve(
      {},
      {
        [`POST /workspace/projects/${WS_PROJECT}/generations`]: () =>
          Promise.resolve(wsRun({ run_id: wsId(21), status: 'queued', stage: 'queued' })),
      },
    );
    show(<DesignerRoute />);
    await flush();
    expect(screen.getByText('Step 2 of 5')).toBeTruthy();
    await press(screen.getByTestId('designer-next'));
    expect(screen.getByText('Step 3 of 5')).toBeTruthy();
    await press(screen.getByText(DESIGNER_COPY.jobs.furnish.name));
    await press(screen.getByTestId('designer-next'));
    expect(screen.getByText('Step 4 of 5')).toBeTruthy();
    act(() => {
      fireEvent.changeText(screen.getByTestId('designer-sentence'), 'warm and calm');
    });
    await press(screen.getByTestId('designer-next'));
    expect(screen.getByText('Step 5 of 5')).toBeTruthy();
    expect(screen.getByText('warm and calm')).toBeTruthy();
    expect(screen.getByText('Furnish an empty room')).toBeTruthy();
    expect(screen.getByText(DESIGNER_COPY.label)).toBeTruthy();
    await press(screen.getByTestId('designer-go'));
    const sent = calls('POST', `/workspace/projects/${WS_PROJECT}/generations`);
    expect(sent).toHaveLength(1);
    const body = sent[0]![1]!.body as { settings: Record<string, unknown>; regenerate: boolean };
    expect(body.regenerate).toBe(false);
    expect(body.settings).toMatchObject({
      prompt: 'warm and calm',
      preservation: 'strict',
      furnishing: 'moderate',
    });
    expect(mockReplace).toHaveBeenCalled();
    expect(mockCache.has(DESIGNER_DRAFT_KEY)).toBe(false);
  });

  it('AI-10: Go shows the first progress line at once, before the server has answered', async () => {
    mockCache.set(DESIGNER_DRAFT_KEY, { project_id: WS_PROJECT, step: 'go', job: 'redesign' });
    let answer: (run: unknown) => void = () => undefined;
    serve(
      {},
      {
        [`POST /workspace/projects/${WS_PROJECT}/generations`]: () =>
          new Promise((resolve) => {
            answer = resolve;
          }),
      },
    );
    show(<DesignerRoute />);
    await flush();
    expect(screen.queryByTestId('designer-progress')).toBeNull();
    await press(screen.getByTestId('designer-go'));
    expect(screen.getByTestId('designer-progress').props.children).toBe('Reading your choices');
    expect(mockReplace).not.toHaveBeenCalled();
    answer(wsRun({ run_id: wsId(22), status: 'queued', stage: 'queued' }));
    await flush();
    expect(mockReplace).toHaveBeenCalled();
    // The page it opens does not greet this run as one the person came back to.
    expect(startedRuns.has(wsId(22))).toBe(true);
  });

  it('resumed at step 4, the sentence typed before the app closed is back in the box', async () => {
    // Found on the RMX3782 (19 Dec): the box read its text once, before the design had loaded.
    mockCache.set(DESIGNER_DRAFT_KEY, { project_id: WS_PROJECT, step: 'look', job: 'redesign' });
    serve({ project: wsProject({ settings: { prompt: 'warm and calm' } }) });
    show(<DesignerRoute />);
    await flush();
    expect(screen.getByText('Step 4 of 5')).toBeTruthy();
    expect(screen.getByTestId('designer-sentence').props.value).toBe('warm and calm');
    expect(screen.getByText('13 of 200')).toBeTruthy();
  });

  it("AI-07 FR-3: the moodboard's furniture goes into the sentence, and the box shows it", async () => {
    mockCache.set(DESIGNER_DRAFT_KEY, { project_id: WS_PROJECT, step: 'look', job: 'redesign' });
    const from = {
      id: wsId(80),
      file_id: wsId(83),
      role: 'style',
      status: 'pending',
      analysis: null,
      created_at: '2026-12-20T10:00:00.000Z',
      source: { kind: 'moodboard_item', id: wsId(84), document_id: wsId(70) },
    } as WorkspaceProject['references'][number];
    serve(
      {
        flags: {
          ai: 'on',
          ai_workspace: 'on',
          ai_redesign: 'on',
          mvx_ai_designer_entry: 'on',
          mvx_ai_references: 'on',
          mvx_moodboard_products: 'on',
        },
        project: wsProject({
          settings: { prompt: 'Calm' },
          references_state: 'on',
          references: [from],
        }),
      },
      {
        [`GET /canvas/documents/${wsId(70)}/products`]: () =>
          Promise.resolve({ items: [{ name: 'TEST Cane sofa', status: 'active' }] }),
      },
    );
    show(<DesignerRoute />);
    await flush();
    expect(screen.getByTestId('designer-sentence').props.value).toBe('Calm');
    await press(screen.getByTestId('look-pieces-use'));
    expect(screen.getByTestId('designer-sentence').props.value).toBe('Calm. With TEST Cane sofa');
  });

  // AC-5: a kill keeps only what reached the phone (the step and job) and the server (the choices).
  it.each([
    [1, 2, 'redesign', ''],
    [2, 3, 'furnish', ''],
    [3, 4, 'furnish', 'warm and calm'],
    [4, 5, 'redesign', 'cane and light wood'],
    [5, 5, 'furnish', 'a quiet reading corner'],
  ] as const)(
    'AC-5 trial %i: closed at step %i, the draft comes back',
    async (_n, stopAt, job, words) => {
      let server = wsProject();
      serve(
        { project: () => server },
        {
          [`PATCH /workspace/projects/${WS_PROJECT}`]: (opts) => {
            const body = opts!.body as { settings?: WorkspaceProject['settings'] };
            server = { ...server, ...(body.settings ? { settings: body.settings } : {}) };
            return Promise.resolve(server);
          },
        },
      );
      // Longer than the save delay, so the choices have left the phone.
      const saved = () => act(() => new Promise<void>((r) => setTimeout(r, 900)));
      mockCache.set(DESIGNER_DRAFT_KEY, { project_id: WS_PROJECT, step: 'room', job: 'redesign' });
      const first = show(<DesignerRoute />);
      await flush();
      if (stopAt >= 3) await press(screen.getByTestId('designer-next'));
      if (stopAt >= 3) await press(screen.getByText(DESIGNER_COPY.jobs[job].name));
      if (stopAt >= 4) await press(screen.getByTestId('designer-next'));
      if (words) {
        act(() => {
          fireEvent.changeText(screen.getByTestId('designer-sentence'), words);
        });
      }
      if (stopAt >= 5) await press(screen.getByTestId('designer-next'));
      await saved();
      first.unmount();
      show(<DesignerRoute />);
      await flush();
      expect(screen.getByText(`Step ${stopAt} of 5`)).toBeTruthy();
      if (stopAt === 4) expect(screen.getByTestId('designer-sentence').props.value).toBe(words);
      if (stopAt === 5) expect(screen.getByText(words)).toBeTruthy();
      // The job chosen is still the one kept (step 3 reads it from the phone's draft).
      if (stopAt >= 3)
        expect(mockCache.get(DESIGNER_DRAFT_KEY)).toMatchObject({ job, project_id: WS_PROJECT });
    },
    15_000,
  );

  it('on the professional side it says whose tool this is, before a photo can be chosen', async () => {
    serve({ flags: { ai: 'on', ai_workspace: 'on', mvx_ai_designer_entry: 'on' } });
    const me = mockAuth.state.me;
    mockAuth.state.me = { ...me, active_role: 'professional' } as unknown as Me;
    try {
      show(<DesignerRoute />);
      await flush();
      expect(screen.getByTestId('ws-homeowner-only')).toBeTruthy();
      expect(screen.queryByRole('button', { name: 'Upload room photo' })).toBeNull();
    } finally {
      mockAuth.state.me = me;
    }
  });

  it('leaves room for the offline strip, so it covers neither the steps nor the title', async () => {
    serve({ flags: { ai: 'on', ai_workspace: 'on', mvx_ai_designer_entry: 'on' } });
    show(<DesignerRoute />);
    await flush();
    expect(screen.queryByTestId('offline-strip-room')).toBeNull();
    act(() => setOfflineStripHeight(36));
    expect(screen.getByTestId('offline-strip-room')).toHaveStyle({ height: 36 });
    act(() => setOfflineStripHeight(0));
  });

  it('a two-step job says 2 designs once, never 1 design above it', () => {
    const line = allowanceLine(
      { remaining: 18, limit: 20, next_free_at: null },
      DESIGNER_COPY.twoStepCost,
    );
    expect(line).toBe('This uses 2 designs, 1 for each step. 18 of 20 designs left.');
  });

  // AI-04 AC-7: the cost of a two-step job is on the screen before Go, every time.
  it.each([
    [1, 'renovate'],
    [2, 'renew'],
    [3, 'renovate'],
    [4, 'renew'],
    [5, 'renovate'],
  ] as const)('AI-04 AC-7 trial %i: %s says it uses 2 designs before Go', async (_n, job) => {
    serve({
      flags: {
        ai: 'on',
        ai_workspace: 'on',
        ai_redesign: 'on',
        mvx_ai_designer_entry: 'on',
        mvx_ai_modes: 'on',
        ahs_photo_tools: 'on',
      },
    });
    mockCache.set(DESIGNER_DRAFT_KEY, { project_id: WS_PROJECT, step: 'room', job: 'redesign' });
    show(<DesignerRoute />);
    await flush();
    await press(screen.getByTestId('designer-next'));
    await press(screen.getByText(DESIGNER_COPY.moreWays));
    await press(screen.getByText(DESIGNER_COPY.jobs[job].name));
    await press(screen.getByTestId('designer-next'));
    await press(screen.getByTestId('designer-next'));
    expect(screen.getByText('Step 5 of 5')).toBeTruthy();
    expect(screen.getByTestId('designer-two-steps')).toHaveTextContent(/This uses 2 designs/);
    expect(screen.getByTestId('designer-go')).toBeTruthy();
    expect(calls('POST', `/workspace/projects/${WS_PROJECT}/generations`)).toHaveLength(0);
  });

  it('the last step says how many pictures the run it starts will make', async () => {
    mockCache.set(DESIGNER_DRAFT_KEY, { project_id: WS_PROJECT, step: 'go', job: 'redesign' });
    serve({
      flags: {
        ai: 'on',
        ai_workspace: 'on',
        ai_redesign: 'on',
        redesign_variations: 'on',
        mvx_ai_designer_entry: 'on',
        mvx_ai_modes: 'on',
      },
    });
    show(<DesignerRoute />);
    await flush();
    // The design allows up to 4, and nobody chose a number, so the run makes 3.
    expect(screen.getByText('This makes 3 pictures.')).toBeTruthy();
    await press(screen.getByTestId('designer-go'));
    const [sent] = calls('POST', `/workspace/projects/${WS_PROJECT}/generations`);
    expect((sent![1] as { body: { concepts: number } }).body.concepts).toBe(3);
  });

  it('a kept draft whose design is gone drops the draft and starts from the photo', async () => {
    mockCache.set(DESIGNER_DRAFT_KEY, { project_id: WS_PROJECT, step: 'look', job: 'redesign' });
    serve(
      {},
      {
        [`GET /workspace/projects/${WS_PROJECT}`]: () =>
          Promise.reject(new ApiError('NOT_FOUND', 404, 'r')),
      },
    );
    show(<DesignerRoute />);
    await flush();
    expect(screen.getByText('Step 1 of 5')).toBeTruthy();
    expect(mockCache.has(DESIGNER_DRAFT_KEY)).toBe(false);
  });
});

// AI-04 FR-1: the reading's answer is the starting job; the question still asks and "No" holds.
describe('AI-04 an empty room starts on Furnish', () => {
  const flags: Flags = {
    ai: 'on',
    ai_workspace: 'on',
    ai_redesign: 'on',
    mvx_ai_designer_entry: 'on',
    mvx_ai_modes: 'on',
    ahs_photo_tools: 'on',
  };
  const empty = () =>
    wsProject({ reading: wsReading({ room_state_suggestion: 'finished_empty' }) });
  const start = async (project: WorkspaceProject) => {
    mockCache.set(DESIGNER_DRAFT_KEY, { project_id: WS_PROJECT, step: 'room', job: 'redesign' });
    serve(
      { flags, project },
      {
        [`POST /workspace/projects/${WS_PROJECT}/generations`]: () =>
          Promise.resolve(wsRun({ run_id: wsId(21), status: 'queued', stage: 'queued' })),
      },
    );
    show(<DesignerRoute />);
    await flush();
    await press(screen.getByTestId('designer-next'));
  };
  const chosen = (job: 'furnish' | 'redesign') =>
    screen.getByTestId(`designer-job-${job}`).props.accessibilityState as { checked: boolean };
  const sentJob = async () => {
    await press(screen.getByTestId('designer-go'));
    const body = calls('POST', `/workspace/projects/${WS_PROJECT}/generations`)[0]![1]!.body as {
      settings: { job?: string };
    };
    return body.settings.job;
  };

  it('is already chosen, is still asked about, and Skip sends what was shown', async () => {
    await start(empty());
    expect(chosen('furnish').checked).toBe(true);
    expect(screen.getByTestId('designer-empty-question')).toBeTruthy();
    await press(screen.getByTestId('designer-skip'));
    await press(screen.getByTestId('designer-next'));
    expect(screen.getByText(DESIGNER_COPY.jobs.furnish.name)).toBeTruthy();
    expect(await sentJob()).toBe('furnish');
  });

  it('"No" is kept to the end', async () => {
    await start(empty());
    await press(screen.getByTestId('designer-empty-no'));
    expect(chosen('redesign').checked).toBe(true);
    await press(screen.getByTestId('designer-next'));
    await press(screen.getByTestId('designer-next'));
    expect(await sentJob()).toBe('redesign');
  });

  it('a furnished room, or a room not read yet, starts on Redesign', async () => {
    await start(wsProject({ reading: wsReading({ room_state_suggestion: 'furnished' }) }));
    expect(chosen('redesign').checked).toBe(true);
  });
});

// AI-03 FR-3, FR-5 to FR-7: what the preset filled is on the Look step, changeable, and said on Go.
describe('AI-03 colour mood, budget feel and Vastu in the guided flow', () => {
  const flags: Flags = {
    ai: 'on',
    ai_workspace: 'on',
    ai_redesign: 'on',
    mvx_ai_designer_entry: 'on',
    mvx_ai_looks: 'on',
    mvx_ai_surfaces: 'on',
  };
  const OPTIONS = `/workspace/projects/${WS_PROJECT}/room-options`;
  const open = async (saved: string | null) => {
    let options: object = { budget_band: saved, wall_facing: null, vastu: null };
    mockCache.set(DESIGNER_DRAFT_KEY, { project_id: WS_PROJECT, step: 'room', job: 'redesign' });
    serve(
      { flags },
      {
        'GET /workspace/presets': () =>
          Promise.resolve({
            presets: [],
            tested_styles: [],
            tested_at: null,
            never_generated: ['people', 'pets'],
          }),
        [`GET ${OPTIONS}`]: () => Promise.resolve(options),
        [`PATCH ${OPTIONS}`]: (o) => {
          options = { ...options, ...(o?.body as object) };
          return Promise.resolve(options);
        },
        [`POST /workspace/projects/${WS_PROJECT}/generations`]: () =>
          Promise.resolve(wsRun({ run_id: wsId(21), status: 'queued', stage: 'queued' })),
      },
    );
    show(<DesignerRoute />);
    await flush();
  };
  const bands = () => calls('PATCH', OPTIONS).map(([, o]) => o!.body);
  const toLook = async () => {
    await press(screen.getByTestId('designer-next'));
    await press(screen.getByTestId('designer-next'));
  };

  it('the room fills the budget feel, the rows change it, and Go says and sends it', async () => {
    await open(null);
    await press(screen.getByRole('radio', { name: 'Living room' }));
    expect(bands()).toEqual([{ budget_band: 'mid' }]);
    await toLook();
    expect(screen.getByLabelText('Colour mood: Warm neutrals. Change')).toBeTruthy();
    expect(screen.getByLabelText('Vastu guidance: On. Change')).toBeTruthy();
    // One place for the colour mood: the surfaces section leaves its palette row out.
    await press(screen.getByTestId('designer-surfaces-toggle'));
    expect(screen.queryByTestId('designer-palette')).toBeNull();
    await press(screen.getByLabelText('Budget feel: Mid. Change'));
    expect(screen.queryByText(/₹|\bRs\b|rupee|lakh/i)).toBeNull();
    await press(screen.getByRole('radio', { name: 'Premium' }));
    await press(screen.getByTestId('designer-option-done'));
    await press(screen.getByTestId('designer-next'));
    for (const line of [
      'Colour mood: Warm neutrals',
      'Furnishing: Moderate',
      'Budget feel: Premium',
      'Vastu guidance: On',
    ])
      expect(screen.getByLabelText(line)).toBeTruthy();
    await press(screen.getByTestId('designer-go'));
    expect(
      calls('POST', `/workspace/projects/${WS_PROJECT}/generations`)[0]![1]!.body,
    ).toMatchObject({ budget_band: 'premium' });
  });

  it('a feel the person chose stays; one the room before filled follows the new room', async () => {
    await open('premium');
    await press(screen.getByRole('radio', { name: 'Living room' }));
    expect(bands()).toEqual([]);
    screen.unmount();
    mockRequest.mockClear();
    await open(null);
    await press(screen.getByRole('radio', { name: 'Living room' }));
    await press(screen.getByRole('radio', { name: 'Balcony' }));
    expect(bands()).toEqual([{ budget_band: 'mid' }, { budget_band: 'simple' }]);
  });

  it('with the looks off nothing is read, shown or sent', async () => {
    mockCache.set(DESIGNER_DRAFT_KEY, { project_id: WS_PROJECT, step: 'look', job: 'redesign' });
    serve({});
    show(<DesignerRoute />);
    await flush();
    expect(screen.queryByTestId('designer-look-options')).toBeNull();
    expect(calls('GET', OPTIONS)).toHaveLength(0);
  });
});

// QA-02 AC-8 (OX-7): with the network failing, every read and send of the guided flow says so and can
// be asked again where it failed; pressed once the network is back, the flow goes on.
describe('AI-01 DesignerFlow, fault test', () => {
  const flags: Flags = {
    ai: 'on',
    ai_workspace: 'on',
    ai_redesign: 'on',
    mvx_ai_designer_entry: 'on',
    mvx_ai_allowance: 'on',
  };
  /** A handler that fails like a lost connection until `net.up` is true. */
  const net = { up: false };
  const down = (answer: () => unknown) => () =>
    net.up ? Promise.resolve(answer()) : Promise.reject(new NetworkError('r', false));
  beforeEach(() => {
    net.up = false;
  });
  const retryIn = (testID: string) =>
    within(screen.getByTestId(testID)).getByText(DESIGNER_COPY.tryAgain);

  it('the design does not load: Try again opens it, and the photo is not asked for again', async () => {
    mockCache.set(DESIGNER_DRAFT_KEY, { project_id: WS_PROJECT, step: 'room', job: 'redesign' });
    serve({ flags }, { [`GET /workspace/projects/${WS_PROJECT}`]: down(() => wsProject()) });
    show(<DesignerRoute />);
    await flush();
    const retry = retryIn('designer-load-failed');
    expect(screen.getByText(DESIGNER_COPY.newPhoto)).toBeTruthy();
    net.up = true;
    await press(retry);
    expect(screen.queryByTestId('designer-load-failed')).toBeNull();
    expect(screen.getByText('Step 2 of 5')).toBeTruthy();
  });

  it('the styles do not load: the look step says so and reads them again', async () => {
    mockCache.set(DESIGNER_DRAFT_KEY, { project_id: WS_PROJECT, step: 'look', job: 'redesign' });
    serve(
      { flags },
      { 'GET /workspace/styles': down(() => ({ items: [], auto: { ...AUTO_STYLE_CARD } })) },
    );
    show(<DesignerRoute />);
    await flush();
    const before = calls('GET', '/workspace/styles').length;
    net.up = true;
    await press(screen.getByTestId('ws-style-retry'));
    expect(calls('GET', '/workspace/styles').length).toBe(before + 1);
    expect(screen.queryByTestId('ws-style-retry')).toBeNull();
  });

  it('the count of designs left does not load: said beside Go, and read again', async () => {
    mockCache.set(DESIGNER_DRAFT_KEY, { project_id: WS_PROJECT, step: 'go', job: 'redesign' });
    serve({ flags }, { 'GET /ai/allowance': down(() => ({ capabilities: [] })) });
    show(<DesignerRoute />);
    await flush();
    const before = calls('GET', '/ai/allowance').length;
    net.up = true;
    await press(retryIn('designer-allowance-failed'));
    expect(calls('GET', '/ai/allowance').length).toBe(before + 1);
    expect(screen.queryByTestId('designer-allowance-failed')).toBeNull();
  });

  it('the design does not start: said, Go stays, and the same press is never charged twice', async () => {
    mockCache.set(DESIGNER_DRAFT_KEY, { project_id: WS_PROJECT, step: 'go', job: 'redesign' });
    const path = `POST /workspace/projects/${WS_PROJECT}/generations`;
    serve({ flags }, { [path]: down(() => wsRun()) });
    show(<DesignerRoute />);
    await flush();
    await press(screen.getByTestId('designer-go'));
    expect(screen.getByTestId('designer-problem')).toBeTruthy();
    net.up = true;
    await press(screen.getByTestId('designer-go'));
    const sent = calls('POST', `/workspace/projects/${WS_PROJECT}/generations`);
    expect(sent).toHaveLength(2);
    const key = (o: unknown) => (o as { idempotencyKey?: string }).idempotencyKey;
    expect(key(sent[1]![1])).toBe(key(sent[0]![1]));
    expect(key(sent[0]![1])).toBeTruthy();
  });

  it('a choice is not saved: said, and Try again sends the same choice', async () => {
    jest.useFakeTimers();
    try {
      mockCache.set(DESIGNER_DRAFT_KEY, { project_id: WS_PROJECT, step: 'look', job: 'redesign' });
      serve({ flags }, { [`PATCH /workspace/projects/${WS_PROJECT}`]: down(() => wsProject()) });
      show(<DesignerRoute />);
      await flush();
      await act(async () => {
        fireEvent.changeText(screen.getByLabelText(DESIGNER_COPY.sentenceLabel), 'warm and calm');
        await jest.advanceTimersByTimeAsync(1500);
      });
      await flush();
      const retry = retryIn('designer-save-failed');
      const first = calls('PATCH', '/workspace/projects/')[0]![1]?.body;
      net.up = true;
      await press(retry);
      await act(async () => {
        await jest.advanceTimersByTimeAsync(1500);
      });
      await flush();
      expect(calls('PATCH', '/workspace/projects/').at(-1)![1]?.body).toEqual(first);
      expect(screen.queryByTestId('designer-save-failed')).toBeNull();
    } finally {
      jest.useRealTimers();
    }
  });

  it('the idea does not load: said on the photo step and read again; one that is gone is left out', async () => {
    const id = wsId(77);
    mockParams = { idea: id };
    let gone = false;
    serve(
      { flags },
      {
        [`GET /ideas/${id}`]: () =>
          Promise.reject(gone ? new ApiError('NOT_FOUND', 404, 'r') : new NetworkError('r', false)),
      },
    );
    show(<DesignerRoute />);
    await flush();
    gone = true;
    await press(retryIn('designer-idea-failed'));
    expect(calls('GET', `/ideas/${id}`)).toHaveLength(2);
    expect(screen.queryByTestId('designer-idea-failed')).toBeNull();
  });
});

// UX-04 FR-4: the Home "Describe the room you want" sentence arrives as `?brief=`.
describe('AI-01 DesignerFlow with ?brief= (UX-04)', () => {
  const toLook = async () => {
    await press(screen.getByTestId('designer-next'));
    await press(screen.getByTestId('designer-next'));
    expect(screen.getByText('Step 4 of 5')).toBeTruthy();
  };

  it('fills the step 4 sentence and runs nothing before Go', async () => {
    mockParams = { resume: '1', brief: '  a calm reading corner\nby the window ' };
    mockCache.set(DESIGNER_DRAFT_KEY, { project_id: WS_PROJECT, step: 'room', job: 'redesign' });
    serve(
      {},
      {
        [`POST /workspace/projects/${WS_PROJECT}/generations`]: () =>
          Promise.resolve(wsRun({ run_id: wsId(22), status: 'queued', stage: 'queued' })),
      },
    );
    show(<DesignerRoute />);
    await flush();
    await toLook();
    expect(screen.getByTestId('designer-sentence').props.value).toBe(
      'a calm reading corner by the window',
    );
    expect(calls('POST', `/workspace/projects/${WS_PROJECT}/generations`)).toHaveLength(0);
    await press(screen.getByTestId('designer-next'));
    await press(screen.getByTestId('designer-go'));
    const sent = calls('POST', `/workspace/projects/${WS_PROJECT}/generations`);
    expect(sent).toHaveLength(1);
    const body = sent[0]![1]!.body as { settings: Record<string, unknown> };
    expect(body.settings.prompt).toBe('a calm reading corner by the window');
  });

  it('never replaces a sentence the person already wrote', async () => {
    mockParams = { resume: '1', brief: 'something else' };
    mockCache.set(DESIGNER_DRAFT_KEY, { project_id: WS_PROJECT, step: 'room', job: 'redesign' });
    serve({ project: wsProject({ settings: { prompt: 'my own words' } }) });
    show(<DesignerRoute />);
    await flush();
    await toLook();
    expect(screen.getByTestId('designer-sentence').props.value).toBe('my own words');
  });

  it('resumed at step 4 it leaves the sentence alone, so nothing unseen is sent', async () => {
    mockParams = { resume: '1', brief: 'something new' };
    mockCache.set(DESIGNER_DRAFT_KEY, { project_id: WS_PROJECT, step: 'look', job: 'redesign' });
    serve();
    show(<DesignerRoute />);
    await flush();
    expect(screen.getByText('Step 4 of 5')).toBeTruthy();
    expect(screen.getByTestId('designer-sentence').props.value).toBe('');
    await press(screen.getByTestId('designer-next'));
    expect(screen.getByText('Step 5 of 5')).toBeTruthy();
    expect(screen.queryByText('something new')).toBeNull();
  });

  it('cleans the parameter and cuts it to the step limit', () => {
    expect(briefFromParam(undefined)).toBeNull();
    expect(briefFromParam('   ')).toBeNull();
    expect(briefFromParam(['first', 'second'])).toBe('first');
    expect(briefFromParam('a\tb\u0000c')).toBe('a b c');
    expect(briefFromParam('x'.repeat(DESIGNER_SENTENCE_MAX + 50))).toHaveLength(
      DESIGNER_SENTENCE_MAX,
    );
  });
});

/** The tree as drawn. React's generated field ids differ between two renders, so they are levelled. */
const tree = () => JSON.stringify(screen.toJSON()).replace(/_r_[0-9a-z]+_/g, '_id_');

describe('INT-01 AC-4 and AC-7: the project chip on the Tatva AI start', () => {
  const HOME = '11111111-1111-4111-8111-111111111111';
  const flags: Flags = {
    ai: 'on',
    ai_workspace: 'on',
    ai_redesign: 'on',
    mvx_ai_designer_entry: 'on',
    studio_workspace_v2: 'on',
    mvx_project_context: 'on',
  };
  const context = {
    context_version: 1,
    project: { id: HOME, name: 'My home', kind: 'project' },
    place: { city: 'Indore' },
  };
  const start = async (state: 'on' | 'off') => {
    mockParams = { home_project: HOME };
    serve(
      { flags: { ...flags, mvx_project_context: state } },
      { [`GET /home-projects/${HOME}/context`]: () => Promise.resolve(context) },
    );
    show(<DesignerRoute />);
    await flush();
  };

  it('names the project the new design is filed under', async () => {
    await start('on');
    expect(screen.getByText('My home, Indore')).toBeTruthy();
  });

  it('with the switch off the screen is as it was without the chip, and nothing is read', async () => {
    await start('off');
    expect(calls('GET', `/home-projects/${HOME}`)).toHaveLength(0);
    const off = tree();
    screen.unmount();
    const without = jest.spyOn(Chip, 'ProjectChip').mockImplementation(() => null);
    resetFeatures();
    await start('off');
    expect(tree()).toBe(off);
    without.mockRestore();
  });
});
