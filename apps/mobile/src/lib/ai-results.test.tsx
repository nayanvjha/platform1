import { StyleSheet, type StyleProp, type ViewStyle } from 'react-native';
import type * as ReactModule from 'react';
import { act, fireEvent, screen, within } from '@testing-library/react-native';
import {
  AUTO_STYLE_CARD,
  workspaceRoomTypeList,
  type AiStatus,
  type Me,
  type WorkspaceProject,
  type WorkspaceTurn,
} from '@tatva/contracts';
import type * as Zod from 'zod';
import WorkspaceProjectRoute from '@/app/ai/workspace/[projectId]';
import { lookLabel } from '@/components/ai-workspace/ConceptStrip';
import type * as ApiModule from '@/lib/api';
import { NetworkError } from '@/lib/api';
import { resetFeatures } from '@/lib/features';
import { emitConnection, show } from '@/lib/testing/fixtures';
import {
  WS_PROJECT,
  wsConcept,
  wsId,
  wsProject,
  wsRun,
  wsTurn,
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
/** The sheet rests closed and keeps its contents from a screen reader: open it, as a person would. */
const openSettings = async () => {
  const handle = screen.queryByTestId('ws-sheet-handle');
  if (handle) await press(handle);
};
const open = async () => {
  mockParams = { projectId: WS_PROJECT };
  show(<WorkspaceProjectRoute />);
  await flush();
  await openSettings();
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
    expect(screen.getByRole('button', { name: /^Look A, Warm Japandi/ })).toBeTruthy();
    expect(screen.getAllByText('Look A').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Warm Japandi').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Look B').length).toBeGreaterThan(0);
  });

  it('a second run (Another look) carries on the letters: no second Look A', async () => {
    const second = wsRun({
      run_id: wsId(21),
      status: 'done',
      stage: 'done',
      concept: 2,
      of: 2,
      created_at: '2026-11-25T10:00:00.000Z',
      concepts: [wsConcept(3), wsConcept(4)],
    });
    serve({ flags: ON, project: wsProject({ runs: [second, done()] }) });
    await open();
    for (const name of ['Look A', 'Look B', 'Look C', 'Look D'])
      expect(screen.getAllByText(name)).toHaveLength(1);
  });

  it('the strip keeps its old names with the switch off', async () => {
    serve({ flags: OFF, project: wsProject({ runs: [done()] }) });
    await open();
    expect(screen.queryByText('Look B')).toBeNull();
  });
});

describe('AI-08 one chat box on the result screen (was: the refine line)', () => {
  // Founder walk, 20 Dec 2026: a second box under the picture looked like the sheet's but sent by
  // another path. Now the sheet's composer is the only one; Refine in the action row opens it.
  it('has exactly one chat box while on and chat is on, and no second box under the picture', async () => {
    serve({ flags: ON, project: wsProject({ chat_state: 'on', runs: [done()] }) });
    await open();
    expect(screen.getAllByTestId('ws-chat-input')).toHaveLength(1);
    expect(screen.queryByTestId('ws-results-refine-note')).toBeNull();
  });

  it('has one chat box with the switch off too', async () => {
    serve({ flags: OFF, project: wsProject({ chat_state: 'on', runs: [done()] }) });
    await open();
    expect(screen.getAllByTestId('ws-chat-input')).toHaveLength(1);
    expect(screen.queryByTestId('ws-results-refine')).toBeNull();
  });

  it('has no Another look row while the chat is not set up and variations are off', async () => {
    serve({ flags: ON, project: wsProject({ chat_state: 'not_set_up', runs: [done()] }) });
    await open();
    expect(screen.queryByTestId('ws-results-refine')).toBeNull();
  });
});

describe('AI-08 Another look', () => {
  const v = wsVersion(1, { is_current: true });
  const project = () => wsProject({ versions: [v], current_version_id: v.id });
  const VARIATIONS = { ...ON, redesign_variations: 'on' } as const;
  const LOOK = {
    [`POST /workspace/projects/${WS_PROJECT}/variations`]: () =>
      Promise.resolve({
        run_id: wsId(30),
        capability: 'room_redesign',
        status: 'queued',
        outputs: [],
      }),
  };

  it('asks first with the designs left, then asks for two more takes and reads the project again', async () => {
    serve({ flags: VARIATIONS, project }, LOOK);
    await open();
    const before = calls('GET', `/workspace/projects/${WS_PROJECT}`).length;
    await press(screen.getByTestId('ws-another-look'));
    // Nothing is spent on the first tap: the confirm shows what it uses.
    expect(calls('POST', `/workspace/projects/${WS_PROJECT}/variations`)).toHaveLength(0);
    expect(screen.getByTestId('ws-another-look-cost')).toHaveTextContent(
      'This uses 1 design. 5 left.',
    );
    await press(screen.getByTestId('ws-another-look-make'));
    const sent = calls('POST', `/workspace/projects/${WS_PROJECT}/variations`);
    expect(sent).toHaveLength(1);
    expect(sent[0]![1]!.body).toEqual({ version_id: v.id, count: 2 });
    expect(calls('GET', `/workspace/projects/${WS_PROJECT}`).length).toBeGreaterThan(before);
  });

  it('Not now spends nothing; a double tap on Make another look is one run', async () => {
    let answer: (x: unknown) => void = () => undefined;
    serve(
      { flags: VARIATIONS, project },
      {
        [`POST /workspace/projects/${WS_PROJECT}/variations`]: () =>
          new Promise((r) => {
            answer = r;
          }),
      },
    );
    await open();
    await press(screen.getByTestId('ws-another-look'));
    await press(screen.getByTestId('ws-another-look-cancel'));
    expect(calls('POST', `/workspace/projects/${WS_PROJECT}/variations`)).toHaveLength(0);
    await press(screen.getByTestId('ws-another-look'));
    const make = screen.getByTestId('ws-another-look-make');
    await act(async () => {
      fireEvent.press(make);
      fireEvent.press(make);
      await Promise.resolve();
    });
    await flush();
    expect(calls('POST', `/workspace/projects/${WS_PROJECT}/variations`)).toHaveLength(1);
    answer({ run_id: wsId(30), capability: 'room_redesign', status: 'queued', outputs: [] });
    await flush();
  });

  it('a retry after a lost answer is the same request, so it is never counted twice', async () => {
    let n = 0;
    serve(
      { flags: VARIATIONS, project },
      {
        [`POST /workspace/projects/${WS_PROJECT}/variations`]: () => {
          n += 1;
          return n === 1
            ? Promise.reject(new NetworkError('r1', true, false))
            : Promise.resolve({
                run_id: wsId(30),
                capability: 'room_redesign',
                status: 'queued',
                outputs: [],
              });
        },
      },
    );
    await open();
    for (let i = 0; i < 3; i += 1) {
      await press(screen.getByTestId('ws-another-look'));
      await press(screen.getByTestId('ws-another-look-make'));
      await flush();
    }
    const keys = calls('POST', `/workspace/projects/${WS_PROJECT}/variations`).map(
      (c) => (c[1] as { idempotencyKey?: string }).idempotencyKey,
    );
    expect(keys).toHaveLength(3);
    expect(keys[0]).toBeTruthy();
    expect(keys[1]).toBe(keys[0]);
    // The next press is a new pair of looks, asked for and paid for on its own.
    expect(keys[2]).not.toBe(keys[1]);
  });

  it('the designs left are read again once a run changes (no stuck "20 of 20")', async () => {
    let runs: ReturnType<typeof wsRun>[] = [];
    let left = 20;
    const allowance = () =>
      Promise.resolve({
        capabilities: [
          {
            capability: 'room_redesign',
            limit: 20,
            used: 20 - left,
            remaining: left,
            warn_at: 2,
            period_days: 30,
            next_free_at: '2026-12-31T00:00:00.000Z',
          },
        ],
        paused: false,
        first_free_available: false,
      });
    serve(
      {
        flags: { ...VARIATIONS, mvx_ai_allowance: 'on' },
        project: () => wsProject({ versions: [v], current_version_id: v.id, runs }),
      },
      {
        'GET /ai/allowance': allowance,
        [`POST /workspace/projects/${WS_PROJECT}/variations`]: () => {
          runs = [wsRun({ run_id: wsId(30), status: 'running', stage: 'generating' })];
          left = 19;
          return Promise.resolve({
            run_id: wsId(30),
            capability: 'room_redesign',
            status: 'queued',
            outputs: [],
          });
        },
      },
    );
    await open();
    await press(screen.getByTestId('ws-another-look'));
    expect(screen.getByTestId('ws-another-look-cost')).toHaveTextContent(
      'This uses 1 design. 20 of 20 designs left.',
    );
    const reads = calls('GET', '/ai/allowance').length;
    await press(screen.getByTestId('ws-another-look-make'));
    await flush();
    // The run started (the project read shows it), so the allowance is read again.
    expect(calls('GET', '/ai/allowance').length).toBeGreaterThan(reads);
  });

  it('says so when the run fails with the picture still chosen (fault 25)', async () => {
    let runs: ReturnType<typeof wsRun>[] = [];
    serve(
      {
        flags: VARIATIONS,
        project: () => wsProject({ versions: [v], current_version_id: v.id, runs }),
      },
      {
        [`POST /workspace/projects/${WS_PROJECT}/variations`]: () => {
          runs = [
            wsRun({
              run_id: wsId(30),
              status: 'failed',
              stage: 'failed',
              error_code: 'NO_ADAPTER',
            }),
          ];
          return Promise.resolve({
            run_id: wsId(30),
            capability: 'room_redesign',
            status: 'queued',
            outputs: [],
          });
        },
      },
    );
    await open();
    expect(screen.queryByTestId('ws-another-look-failed')).toBeNull();
    await press(screen.getByTestId('ws-another-look'));
    await press(screen.getByTestId('ws-another-look-make'));
    await flush();
    expect(screen.getByTestId('ws-another-look-failed')).toHaveTextContent(/\S/);
    // It can be asked for again.
    expect(screen.getByTestId('ws-another-look')).toBeTruthy();
  });

  it('is absent without redesign_variations', async () => {
    serve({ flags: ON, project });
    await open();
    expect(screen.queryByTestId('ws-another-look')).toBeNull();
    expect(screen.queryByTestId('ws-results-refine')).toBeNull();
  });

  it('shows Another look without any second chat box when chat is off', async () => {
    serve({ flags: VARIATIONS, project });
    await open();
    expect(screen.getByTestId('ws-another-look')).toBeTruthy();
    expect(
      within(screen.getByTestId('ws-results-refine')).queryByTestId('ws-chat-input'),
    ).toBeNull();
  });
});

describe('AI-08 proposal before spend (was: plan before Run)', () => {
  const TURN_PATH = `/workspace/projects/${WS_PROJECT}/turns`;
  const TURN = `POST ${TURN_PATH}`;
  /** The messages only: `calls` matches the start of a path, the confirm paths included. */
  const sentTurns = () => calls('POST', TURN_PATH).filter(([path]) => path === TURN_PATH);
  const CONFIRM_PATH = `/workspace/projects/${WS_PROJECT}/turns/${wsId(302)}/confirm`;
  const CANCEL_PATH = `/workspace/projects/${WS_PROJECT}/turns/${wsId(302)}/cancel`;
  const CONFIRM = `POST ${CONFIRM_PATH}`;
  const CANCEL = `POST ${CANCEL_PATH}`;
  const memberTurn = wsTurn(1, { role: 'member', text: 'Make it warmer, less clutter' });
  const proposal = wsTurn(2, {
    text: 'Here is what Tatva AI plans. Nothing is made and no design is used until you press Make it.',
    intent: { kind: 'generate', direction: 'warmer, less clutter' },
    planned_changes: ['Warmer colours', 'Less clutter'],
    keep: ['Your room layout'],
    action: { kind: 'none' },
    status: 'planned',
  });
  const queued: WorkspaceTurn = {
    ...proposal,
    status: 'queued',
    action: { kind: 'generation', run_id: wsId(40) },
  };
  // The server keeps the turns: a project read after a send or a press returns them.
  let turns: WorkspaceTurn[] = [];
  beforeEach(() => {
    turns = [];
  });
  const project = () => wsProject({ chat_state: 'on', runs: [done()], turns });
  const answer = (assistant: WorkspaceTurn) => {
    turns = [memberTurn, assistant];
    return { member_turn: memberTurn, assistant_turn: assistant };
  };
  const decided = (assistant: WorkspaceTurn) => {
    turns = [memberTurn, assistant];
    return { assistant_turn: assistant };
  };
  const type = async (words: string) => {
    fireEvent.changeText(screen.getByTestId('ws-chat-input'), words);
    await flush();
  };
  const turnCalls = () =>
    mockRequest.mock.calls.filter(
      ([path, o]) => o?.method === 'POST' && path === `/workspace/projects/${WS_PROJECT}/turns`,
    );

  it('every message asks the server to hold any spend; the reply is a card with what changes, what stays and the cost', async () => {
    serve({ flags: ON, project }, { [TURN]: () => Promise.resolve(answer(proposal)) });
    await open();
    await type('Make it warmer, less clutter');
    await press(screen.getByTestId('ws-chat-send'));
    expect(turnCalls()).toHaveLength(1);
    expect(turnCalls()[0]![1]!.body).toMatchObject({
      text: 'Make it warmer, less clutter',
      hold_spend: true,
    });
    expect(screen.getByTestId('ws-chat-proposal')).toBeTruthy();
    expect(screen.getByText('Warmer colours')).toBeTruthy();
    expect(screen.getByText('Your room layout')).toBeTruthy();
    expect(screen.getByTestId('ws-chat-proposal-cost')).toHaveTextContent(
      'This uses 1 design. 5 left.',
    );
    // Nothing was confirmed: no paid step was asked for.
    expect(calls('POST', CONFIRM_PATH)).toHaveLength(0);
    // Blueprint 09: Make it is the only filled button; Send steps back to an outlined one.
    const sendStyle = StyleSheet.flatten<ViewStyle>(
      screen.getByTestId('ws-chat-send').props.style as StyleProp<ViewStyle>,
    );
    expect(sendStyle.borderWidth ?? 0).toBeGreaterThan(0);
  });

  it('Make it confirms once, even on a double tap; Not now confirms nothing', async () => {
    let release: (x: unknown) => void = () => undefined;
    serve(
      { flags: ON, project },
      {
        // The longer paths first: the stub matches on a prefix.
        [CONFIRM]: () =>
          new Promise((r) => {
            release = r;
          }),
        [TURN]: () => Promise.resolve(answer(proposal)),
      },
    );
    await open();
    await type('Make it warmer');
    await press(screen.getByTestId('ws-chat-send'));
    const make = screen.getByTestId('ws-chat-make-it');
    await act(async () => {
      fireEvent.press(make);
      fireEvent.press(make);
      await Promise.resolve();
    });
    await flush();
    expect(calls('POST', CONFIRM_PATH)).toHaveLength(1);
    const body = calls('POST', CONFIRM_PATH)[0]![1]!.body as { nonce: string };
    expect(body.nonce.length).toBeGreaterThanOrEqual(16);
    release(decided(queued));
    await flush();
    expect(screen.queryByTestId('ws-chat-make-it')).toBeNull();
  });

  it('Make it that did not get through is sent again as itself, never twice', async () => {
    let lost = true;
    serve(
      { flags: ON, project },
      {
        [CONFIRM]: () => {
          if (!lost) return Promise.resolve(decided(queued));
          lost = false;
          return Promise.reject(new Error('offline'));
        },
        [TURN]: () => Promise.resolve(answer(proposal)),
      },
    );
    await open();
    await type('Make it warmer');
    await press(screen.getByTestId('ws-chat-send'));
    await press(screen.getByTestId('ws-chat-make-it'));
    expect(screen.getByTestId('ws-chat-send-failed')).toHaveTextContent(
      /Your answer did not get through\./,
    );
    await press(screen.getByTestId('ws-chat-retry'));
    const sent = calls('POST', CONFIRM_PATH).map((c) => (c[1]!.body as { nonce: string }).nonce);
    expect(sent).toHaveLength(2);
    expect(sent[1]).toBe(sent[0]);
    expect(sentTurns()).toHaveLength(1);
    expect(screen.queryByTestId('ws-chat-send-failed')).toBeNull();
  });

  it('a change that failed after Make it is told on the page, with the conversation folded', async () => {
    const failed = {
      ...proposal,
      status: 'failed',
      action: { kind: 'none', failure_code: 'CHECK_FAILED', use_returned: true },
    };
    serve(
      { flags: ON, project },
      {
        [CONFIRM]: () => Promise.resolve(decided(failed as typeof proposal)),
        [TURN]: () => Promise.resolve(answer(proposal)),
      },
    );
    await open();
    await type('Make it warmer');
    await press(screen.getByTestId('ws-chat-send'));
    expect(screen.queryByTestId('ws-make-failed')).toBeNull();
    await press(screen.getByTestId('ws-chat-make-it'));
    expect(screen.getByTestId('ws-make-failed')).toHaveTextContent(
      /We could not make that change\. Your design is unchanged\./,
    );
    // One failure, one message: the run's own panel does not say it a second time.
    expect(screen.queryByTestId('ws-failure')).toBeNull();
    await press(screen.getByTestId('ws-make-failed-again'));
    expect(sentTurns()).toHaveLength(2);
    expect(screen.queryByTestId('ws-make-failed')).toBeNull();
  });

  it('Not now declines it and spends nothing', async () => {
    serve(
      { flags: ON, project },
      {
        [CANCEL]: () =>
          Promise.resolve(
            decided({
              ...proposal,
              status: 'blocked',
              action: { kind: 'none', failure_code: 'not_now' },
            }),
          ),
        [TURN]: () => Promise.resolve(answer(proposal)),
      },
    );
    await open();
    await type('Make it warmer');
    await press(screen.getByTestId('ws-chat-send'));
    await press(screen.getByTestId('ws-chat-not-now'));
    expect(calls('POST', CANCEL_PATH)).toHaveLength(1);
    expect(calls('POST', CONFIRM_PATH)).toHaveLength(0);
    expect(screen.getByTestId('ws-chat-proposal-ended')).toHaveTextContent(
      'Not made. Nothing was used up.',
    );
  });

  it('while a picture is being made, Make it waits (no confirm is sent); Not now still works', async () => {
    turns = [memberTurn, proposal];
    serve({
      flags: ON,
      project: () =>
        wsProject({
          chat_state: 'on',
          runs: [done(), wsRun({ run_id: wsId(31), status: 'running', stage: 'generating' })],
          turns,
        }),
    });
    await open();
    expect(screen.getByTestId('ws-chat-proposal-wait')).toBeTruthy();
    await press(screen.getByTestId('ws-chat-make-it'));
    expect(calls('POST', CONFIRM_PATH)).toHaveLength(0);
    expect(screen.getByTestId('ws-chat-not-now')).toBeEnabled();
  });

  it('a question gets its answer with no card and no confirm step', async () => {
    serve(
      { flags: ON, project },
      {
        [TURN]: () =>
          Promise.resolve(
            answer(
              wsTurn(2, {
                text: 'Here is what this design is based on.',
                intent: { kind: 'explain', topic: 'design' },
                action: { kind: 'none' },
              }),
            ),
          ),
      },
    );
    await open();
    await type('Why this floor?');
    await press(screen.getByTestId('ws-chat-send'));
    expect(screen.getByText('Here is what this design is based on.')).toBeTruthy();
    expect(screen.queryByTestId('ws-chat-proposal')).toBeNull();
    expect(screen.queryByTestId('ws-chat-make-it')).toBeNull();
  });
});
