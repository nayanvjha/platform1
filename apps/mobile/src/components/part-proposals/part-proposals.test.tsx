import { act, fireEvent, screen } from '@testing-library/react-native';
import { PartSpecProposal, type PlanDetail, type PlanFurniture, PlanScene } from '@tatva/contracts';
import {
  applyPartCommand,
  applyPlanCommands,
  createBlankPlan,
  partDiff,
  specHash,
} from '@tatva/design';
import type * as ReactModule from 'react';
import { resetFeatures } from '@/lib/features';
import { orderWaiting, type WaitingProposal } from '@/lib/part-proposals';
import { AT, PLAN_ID } from '@/lib/plan-test-fixtures';
import { show } from '@/lib/testing/fixtures';
import { PLAN_EDIT } from '../plan-edit/copy';
import { AskPiece } from './AskPiece';
import { PART_PROPOSAL } from './copy';
import { ContinueStart } from './ContinueStart';
import { PartProposalGate } from './PartProposalGate';
import { ProposalReviewScreen } from './ProposalReviewScreen';
import { WaitingForYou } from './WaitingForYou';

/**
 * AHS-P08.4 (D-AHS-13, C20): Tatva AI part proposals on the phone. The real API client runs; only
 * HTTP is replaced by a `fetch` that answers per method and path and records every request with its
 * headers. Every name and size here is a TEST FIXTURE.
 */

type Reply = { status: number; body?: unknown };
type Route = (body: unknown) => Reply;
const mockRoutes: Record<string, Route> = {};
const mockCalls: {
  method: string;
  path: string;
  body: unknown;
  headers: Record<string, string>;
}[] = [];
jest.mock('@/lib/api', () => {
  global.fetch = ((
    input: string,
    init?: { method?: string; body?: string; headers?: Record<string, string> },
  ) => {
    const url = new URL(input);
    const path = url.pathname.replace('/api/v1', '');
    const method = init?.method ?? 'GET';
    const body: unknown = init?.body ? JSON.parse(init.body) : undefined;
    mockCalls.push({ method, path, body, headers: init?.headers ?? {} });
    const r = mockRoutes[`${method} ${path}`];
    if (!r) return new Promise(() => undefined);
    const out = r(body);
    if (out.status === 0) return Promise.reject(new TypeError('Network request failed'));
    return Promise.resolve(
      new Response(out.status === 204 ? null : JSON.stringify(out.body), {
        status: out.status,
        headers: { 'content-type': 'application/json' },
      }),
    );
  }) as unknown as typeof fetch;
  return jest.requireActual<Record<string, unknown>>('@/lib/api');
});
jest.mock('@/lib/analytics', () => ({ track: jest.fn(), useScreenView: () => undefined }));
const mockPush = jest.fn<void, unknown[]>();
const mockReplace = jest.fn<void, unknown[]>();
jest.mock('expo-router', () => {
  const React = jest.requireActual<typeof ReactModule>('react');
  return {
    router: {
      push: (...a: unknown[]) => {
        mockPush(...a);
      },
      replace: (...a: unknown[]) => {
        mockReplace(...a);
      },
      back: jest.fn(),
      canGoBack: () => true,
    },
    Redirect: () => null,
    useLocalSearchParams: () => ({}),
    useNavigation: () => ({ addListener: () => () => undefined, dispatch: jest.fn() }),
    useFocusEffect: (cb: () => void | (() => void)) => React.useEffect(cb, [cb]),
  };
});
const mockCache = new Map<string, { saved_at: string; value: unknown }>();
jest.mock('@/lib/offline-cache', () => ({
  readLaunch: () => Promise.resolve(null),
  writeLaunch: () => undefined,
  readCache: (
    key: string,
    schema: { safeParse: (v: unknown) => { success: boolean; data?: unknown } },
  ) => {
    const e = mockCache.get(key);
    const parsed = e ? schema.safeParse(e.value) : null;
    return Promise.resolve(parsed?.success ? { value: parsed.data, savedAt: e!.saved_at } : null);
  },
  writeCache: (key: string, value: unknown) =>
    mockCache.set(key, { saved_at: '2026-12-14T09:00:00.000Z', value }),
}));

const ok = (body: unknown) => () => ({ status: 200, body });
const apiError = (status: number, code: string) => () => ({
  status,
  body: { error: { code, message: 'x', details: {}, request_id: 'r' } },
});
const flush = async (n = 30) => {
  await act(async () => {
    for (let i = 0; i < n; i += 1) await new Promise((r) => setTimeout(r, 0));
  });
};
const press = async (el: Parameters<typeof fireEvent.press>[0]) => {
  await act(async () => {
    fireEvent.press(el);
    await Promise.resolve();
  });
  await flush();
};

// ---------------------------------------------------------------------------------------------
// Fixtures: a plan at version 2 with a modelled table, and "make it 1,500 wide" waiting on it.

const STEP1 = {
  overall_width: 1200,
  overall_depth: 600,
  table_height: 450,
  top_thickness: 25,
  leg_section: 50,
  leg_centre_offset: 50,
};
const WIDER = { overall_width: 1500 };
const PID = '00000000-0000-4000-8000-0000000000a1';
const PID2 = '00000000-0000-4000-8000-0000000000a2';

function baseScene(): PlanScene {
  const p = applyPlanCommands(createBlankPlan('Dining flat'), [
    {
      type: 'add_rect_room',
      x_mm: 0,
      y_mm: 0,
      w_mm: 5_000,
      h_mm: 4_000,
      name: 'Dining',
      room_type: 'living',
    },
  ]);
  const table: PlanFurniture = {
    id: 'table_1',
    level_id: p.levels[0]!.id,
    item: { kind: 'generic', ref: 'dining_table', variant_ref: null, label: 'Table' },
    category: 'dining_table',
    x_mm: 2_500,
    y_mm: 2_000,
    rotation_deg: 0,
    size: {
      width_mm: 1_200,
      depth_mm: 600,
      height_mm: 750,
      source: 'generic_standard',
      note: null,
    },
    elevation_mm: 0,
    front_access: 'none',
    floor_layer: false,
    layer_id: null,
    locked: false,
  };
  return applyPartCommand(PlanScene.parse({ ...p, furniture: [table], display_units: 'metric' }), {
    type: 'set_part_spec',
    furniture_id: 'table_1',
    family: 'table',
    params: STEP1,
  });
}
const scene = baseScene();

function detail(role: PlanDetail['my_role'] = 'owner', version = 2): PlanDetail {
  return {
    id: PLAN_ID,
    title: 'Dining flat',
    current_version: version,
    status: 'rule_checked',
    errors: 0,
    warnings: 0,
    updated_at: AT,
    project_id: null,
    scene,
    findings: [],
    ladder: [],
    my_role: role,
  };
}

async function proposalAnswer(id = PID, over: { expires?: Date; base?: number } = {}) {
  const spec = applyPartCommand(scene, {
    type: 'edit_part_params',
    furniture_id: 'table_1',
    params: WIDER,
  }).furniture[0]!.part_spec!;
  const proposal = PartSpecProposal.parse({
    proposal_id: id,
    plan_id: PLAN_ID,
    base_version: over.base ?? 2,
    object_id: 'table_1',
    spec,
    spec_hash: await specHash(spec),
    diff: partDiff(scene.furniture[0]!.part_spec, spec),
    missing: [],
    expires_at: (over.expires ?? new Date(Date.now() + 30 * 60_000)).toISOString(),
  });
  return { kind: 'proposal', proposal, summary: 'Table: wider by 300 mm.' };
}

const flags = (on: Record<string, boolean>) =>
  ok({
    flags: Object.fromEntries(
      Object.entries(on).map(([k, v]) => [k, { state: v ? 'on' : 'off', missing: [] }]),
    ),
  });
const ALL_ON = { part_model: true, part_model_ai: true, phone_plan_edit: true };

function serve(extra: Record<string, Route> = {}, on: Record<string, boolean> = ALL_ON) {
  for (const k of Object.keys(mockRoutes)) delete mockRoutes[k];
  Object.assign(mockRoutes, { 'GET /app/features': flags(on), ...extra });
}

const REVIEW_ROUTES = async (role: PlanDetail['my_role'] = 'owner') => ({
  [`GET /plans/${PLAN_ID}`]: ok(detail(role)),
  [`GET /plans/${PLAN_ID}/parts/proposals/${PID}`]: ok(await proposalAnswer()),
});

async function openReview(
  role: PlanDetail['my_role'] = 'owner',
  extra: Record<string, Route> = {},
) {
  serve({ ...(await REVIEW_ROUTES(role)), ...extra });
  show(
    <PartProposalGate>
      <ProposalReviewScreen planId={PLAN_ID} proposalId={PID} />
    </PartProposalGate>,
  );
  await flush();
}
const writes = () => mockCalls.filter((c) => c.method !== 'GET');

beforeEach(() => {
  mockCalls.length = 0;
  mockPush.mockClear();
  mockReplace.mockClear();
  mockCache.clear();
  resetFeatures();
});
afterEach(() => resetFeatures());

jest.setTimeout(120_000);

describe('the review: pending', () => {
  it('shows the code-computed before and after, the change, what else moves and the checks', async () => {
    await openReview();
    expect(screen.getByTestId('proposal-piece')).toHaveTextContent('Table');
    expect(screen.getByTestId('proposal-summary')).toHaveTextContent('Table: wider by 300 mm.');
    // The sizes and the lines come from the plan's own numbers, never from the model.
    expect(screen.getByTestId('proposal-before-size').props.children).toContain('1200 mm wide');
    expect(screen.getByTestId('proposal-after-size').props.children).toContain('1500 mm wide');
    expect(screen.getByTestId('proposal-line-0').props.children).toMatch(/1,?200 mm to 1,?500 mm/);
    expect(screen.getByText(PART_PROPOSAL.elseNothing)).toBeTruthy();
    expect(screen.getByText(PART_PROPOSAL.checkIncomplete)).toBeTruthy();
    expect(screen.getByText(PART_PROPOSAL.proposedBy)).toBeTruthy();
  });

  it('writes nothing before Accept change, and the button says Accept change', async () => {
    await openReview();
    expect(screen.getByText('Accept change')).toBeTruthy();
    expect(screen.getByText('Reject')).toBeTruthy();
    expect(screen.getByText('Ask for a different change')).toBeTruthy();
    expect(writes()).toEqual([]);
    expect(mockCalls.every((c) => c.method === 'GET')).toBe(true);
  });

  it('never says Approve, Sign off or a bare AI, and uses no em dash', async () => {
    await openReview();
    const text = JSON.stringify(PART_PROPOSAL);
    expect(text).not.toMatch(/approv|sign[ -]?off/i);
    expect(text).not.toMatch(/(?<!Tatva )\bAI\b/);
    expect(text).not.toContain('—');
    expect(JSON.stringify(PLAN_EDIT.demoSwatch)).toMatch(/^"Colour sample\./);
  });
});

describe('the review: accepted', () => {
  it('posts the stored proposal approve once, with the version shown and a per-proposal key', async () => {
    await openReview('owner', {
      [`POST /plans/${PLAN_ID}/parts/proposals/${PID}/approve`]: ok({
        version: 3,
        diff: [],
        validation_record_ids: [],
      }),
    });
    await press(screen.getByTestId('proposal-accept'));
    const posts = writes();
    expect(posts).toHaveLength(1);
    expect(posts[0]).toMatchObject({
      method: 'POST',
      path: `/plans/${PLAN_ID}/parts/proposals/${PID}/approve`,
      body: { base_version: 2 },
    });
    // The server refuses a key that is not a UUID (`UUID_PATTERN`), so the key is the bare id.
    const key = new Headers(posts[0]!.headers).get('idempotency-key');
    expect(key).toBe(PID);
    expect(key).toMatch(/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i);
    // No plan write of the phone's own: the server saved the version.
    expect(mockCalls.some((c) => c.method === 'PUT')).toBe(false);
    expect(screen.getByText(PART_PROPOSAL.accepted(3, 2))).toBeTruthy();
    expect(screen.getByText(PART_PROPOSAL.acceptedNote)).toBeTruthy();
    expect(screen.queryByText(/approv/i)).toBeNull();
  });

  it('a conflict on Accept says so, writes nothing more, and Review again reads it fresh', async () => {
    await openReview('owner', {
      [`POST /plans/${PLAN_ID}/parts/proposals/${PID}/approve`]: apiError(
        409,
        'DESIGN_VERSION_CONFLICT',
      ),
    });
    await press(screen.getByTestId('proposal-accept'));
    expect(screen.getByText(PART_PROPOSAL.errors.conflict)).toBeTruthy();
    // The plan has moved on: the next read shows version 3, so this proposal no longer applies.
    mockRoutes[`GET /plans/${PLAN_ID}`] = ok(detail('owner', 3));
    await press(screen.getByTestId('proposal-review-again'));
    expect(screen.getByText(PART_PROPOSAL.errors.conflict)).toBeTruthy();
    expect(mockCalls.filter((c) => c.method === 'POST')).toHaveLength(1);
  });

  it('an expired answer from the server is the expired words', async () => {
    await openReview('owner', {
      [`POST /plans/${PLAN_ID}/parts/proposals/${PID}/approve`]: apiError(
        409,
        'PART_PROPOSAL_EXPIRED',
      ),
    });
    await press(screen.getByTestId('proposal-accept'));
    expect(screen.getByText(PART_PROPOSAL.errors.expired)).toBeTruthy();
  });

  it('offline on Accept: nothing changed, and Try again brings the buttons back', async () => {
    await openReview('owner', {
      [`POST /plans/${PLAN_ID}/parts/proposals/${PID}/approve`]: () => ({ status: 0 }),
    });
    await press(screen.getByTestId('proposal-accept'));
    expect(screen.getByText(PART_PROPOSAL.errors.offline)).toBeTruthy();
    await press(screen.getByTestId('proposal-retry'));
    expect(screen.getByTestId('proposal-accept')).toBeTruthy();
  });
});

describe('the review: rejected', () => {
  it('posts reject with no reason, shows the plan is unchanged, never an approve', async () => {
    await openReview('owner', {
      [`POST /plans/${PLAN_ID}/parts/proposals/${PID}/reject`]: () => ({ status: 204 }),
    });
    await press(screen.getByTestId('proposal-reject'));
    expect(writes()).toHaveLength(1);
    expect(writes()[0]).toMatchObject({
      path: `/plans/${PLAN_ID}/parts/proposals/${PID}/reject`,
      body: { reason: null },
    });
    expect(screen.getByText(PART_PROPOSAL.rejected)).toBeTruthy();
  });
});

describe('the review: other states', () => {
  it('a viewer reads the change and gets no button', async () => {
    await openReview('viewer');
    expect(screen.getByTestId('proposal-line-0')).toBeTruthy();
    expect(screen.queryByTestId('proposal-accept')).toBeNull();
    expect(screen.queryByTestId('proposal-reject')).toBeNull();
    expect(screen.getByText(PART_PROPOSAL.viewOnly)).toBeTruthy();
  });

  it('a 403 from the server for a role the phone did not know is the failed words, nothing changed', async () => {
    await openReview('owner', {
      [`POST /plans/${PLAN_ID}/parts/proposals/${PID}/approve`]: apiError(403, 'FORBIDDEN'),
    });
    await press(screen.getByTestId('proposal-accept'));
    expect(screen.getByText(PART_PROPOSAL.errors.failed)).toBeTruthy();
  });

  it('with phone plan editing off the change is read but cannot be decided here', async () => {
    serve(await REVIEW_ROUTES(), { part_model: true, part_model_ai: true, phone_plan_edit: false });
    show(
      <PartProposalGate>
        <ProposalReviewScreen planId={PLAN_ID} proposalId={PID} />
      </PartProposalGate>,
    );
    await flush();
    expect(screen.getByTestId('proposal-line-0')).toBeTruthy();
    expect(screen.queryByTestId('proposal-accept')).toBeNull();
    expect(screen.getByText(PART_PROPOSAL.decideOff)).toBeTruthy();
  });

  it('an expired proposal shows the expired words and no buttons', async () => {
    serve({
      [`GET /plans/${PLAN_ID}`]: ok(detail()),
      [`GET /plans/${PLAN_ID}/parts/proposals/${PID}`]: ok(
        await proposalAnswer(PID, { expires: new Date(Date.now() - 60_000) }),
      ),
    });
    show(
      <PartProposalGate>
        <ProposalReviewScreen planId={PLAN_ID} proposalId={PID} />
      </PartProposalGate>,
    );
    await flush();
    expect(screen.getByText(PART_PROPOSAL.errors.expired)).toBeTruthy();
    expect(screen.queryByTestId('proposal-accept')).toBeNull();
  });

  it('a proposal made on an older version is the conflict words', async () => {
    serve({
      [`GET /plans/${PLAN_ID}`]: ok(detail('owner', 5)),
      [`GET /plans/${PLAN_ID}/parts/proposals/${PID}`]: ok(await proposalAnswer()),
    });
    show(
      <PartProposalGate>
        <ProposalReviewScreen planId={PLAN_ID} proposalId={PID} />
      </PartProposalGate>,
    );
    await flush();
    expect(screen.getByText(PART_PROPOSAL.errors.conflict)).toBeTruthy();
    expect(screen.getByTestId('proposal-review-again')).toBeTruthy();
  });

  it('offline on opening says so and offers Try again', async () => {
    serve({
      [`GET /plans/${PLAN_ID}`]: () => ({ status: 0 }),
      [`GET /plans/${PLAN_ID}/parts/proposals/${PID}`]: () => ({ status: 0 }),
    });
    show(
      <PartProposalGate>
        <ProposalReviewScreen planId={PLAN_ID} proposalId={PID} />
      </PartProposalGate>,
    );
    await flush();
    expect(screen.getByText(PART_PROPOSAL.errors.offline)).toBeTruthy();
    expect(screen.getByTestId('proposal-retry')).toBeTruthy();
  });

  it('with the Tatva AI part switch off the route is not available and reads nothing', async () => {
    serve(await REVIEW_ROUTES(), { part_model: true, part_model_ai: false, phone_plan_edit: true });
    show(
      <PartProposalGate>
        <ProposalReviewScreen planId={PLAN_ID} proposalId={PID} />
      </PartProposalGate>,
    );
    await flush();
    expect(screen.queryByTestId('proposal-accept')).toBeNull();
    expect(mockCalls.some((c) => c.path.startsWith('/plans/'))).toBe(false);
  });
});

describe('ask for a different change', () => {
  it('asks about the same piece on the version shown, then reviews the new proposal', async () => {
    const second = await proposalAnswer(PID2);
    await openReview('owner', {
      [`POST /plans/${PLAN_ID}/parts/proposals`]: ok(second),
      [`GET /plans/${PLAN_ID}/parts/proposals/${PID2}`]: ok(second),
    });
    await press(screen.getByTestId('proposal-ask-different'));
    fireEvent.changeText(screen.getByTestId('proposal-ask-field'), 'make it 1500 wide');
    await press(screen.getByTestId('proposal-ask-send'));
    const post = mockCalls.find((c) => c.method === 'POST')!;
    expect(post).toMatchObject({
      path: `/plans/${PLAN_ID}/parts/proposals`,
      body: { base_version: 2, object_id: 'table_1', message: 'make it 1500 wide' },
    });
    expect(Object.keys(post.headers).map((k) => k.toLowerCase())).toContain('idempotency-key');
    expect(mockCalls.some((c) => c.path.endsWith(`/proposals/${PID2}`))).toBe(true);
  });

  it('a question with a number in it is never shown; the fixed question is', async () => {
    await openReview('owner', {
      [`POST /plans/${PLAN_ID}/parts/proposals`]: ok({
        kind: 'question',
        run_id: PID2,
        reason: 'ask_user',
        question: 'Do you mean 1800 mm?',
        rule: null,
      }),
    });
    await press(screen.getByTestId('proposal-ask-different'));
    fireEvent.changeText(screen.getByTestId('proposal-ask-field'), 'bigger');
    await press(screen.getByTestId('proposal-ask-send'));
    expect(screen.queryByText(/1800/)).toBeNull();
    expect(screen.getByText(/needs a little more detail/)).toBeTruthy();
  });
});

describe('Waiting for you', () => {
  const item = (id: string, at: string, plan = PLAN_ID): WaitingProposal => ({
    proposal_id: id,
    object_id: 'table_1',
    base_version: 2,
    summary: `Change ${id.slice(-2)}`,
    created_at: at,
    expires_at: '2026-12-15T09:00:00.000Z',
    plan_id: plan,
    plan_title: 'Dining flat',
  });

  it('orders newest first, then by plan and piece', () => {
    const rows = orderWaiting([
      item(PID, '2026-12-14T08:00:00.000Z'),
      item(PID2, '2026-12-14T09:00:00.000Z'),
    ]);
    expect(rows.map((r) => r.proposal_id)).toEqual([PID2, PID]);
  });

  const serveWaiting = (on: Record<string, boolean> = ALL_ON) =>
    serve(
      {
        'GET /plans': ok({
          items: [
            {
              id: PLAN_ID,
              title: 'Dining flat',
              current_version: 2,
              status: 'rule_checked',
              errors: 0,
              warnings: 0,
              updated_at: AT,
            },
          ],
        }),
        [`GET /plans/${PLAN_ID}/parts/proposals`]: ok({
          items: [
            item(PID, '2026-12-14T08:00:00.000Z'),
            item(PID2, '2026-12-14T09:00:00.000Z'),
          ].map(({ plan_id: _a, plan_title: _b, ...rest }) => rest),
        }),
      },
      on,
    );

  it('lists what waits, first, and a row opens the review', async () => {
    serveWaiting();
    show(<WaitingForYou />);
    await flush();
    expect(screen.getByText(PART_PROPOSAL.waiting)).toBeTruthy();
    const rows = screen.getAllByText(/^Change /);
    expect(rows.map((r) => String(r.props.children))).toEqual(['Change a2', 'Change a1']);
    await press(screen.getByTestId(`waiting-${PID2}`));
    expect(mockPush).toHaveBeenCalledWith(`/ai/proposal/${PLAN_ID}/${PID2}`);
  });

  it('draws nothing and asks nothing while the Tatva AI part switches are off', async () => {
    serveWaiting({ part_model: true, part_model_ai: false });
    show(<WaitingForYou />);
    await flush();
    expect(screen.queryByTestId('waiting-for-you')).toBeNull();
    expect(mockCalls.some((c) => c.path === '/plans')).toBe(false);
  });

  it('draws nothing when nothing waits', async () => {
    serveWaiting();
    mockRoutes[`GET /plans/${PLAN_ID}/parts/proposals`] = ok({ items: [] });
    show(<WaitingForYou />);
    await flush();
    expect(screen.queryByTestId('waiting-for-you')).toBeNull();
  });

  it('offline shows the last list saved on this phone and says so', async () => {
    serveWaiting();
    const first = show(<WaitingForYou />);
    await flush();
    first.unmount();
    mockRoutes['GET /plans'] = () => ({ status: 0 });
    show(<WaitingForYou />);
    await flush();
    expect(screen.getByTestId('waiting-saved')).toHaveTextContent(/Saved on this phone/);
    expect(screen.getAllByText(/^Change /)).toHaveLength(2);
  });
});

describe('Continue and Start on the Tatva AI home (section 15.3)', () => {
  const PICS = {
    items: [
      {
        id: '00000000-0000-4000-8000-0000000000c1',
        title: 'Living room',
        room_type: 'living',
        thumbnail_file_id: null,
        current_version_id: null,
        updated_at: AT,
        last_opened_at: null,
        active_run: true,
      },
    ],
    next: null,
  };
  const serveHome = (over: Record<string, Route> = {}) =>
    serve(
      {
        'GET /plans': ok({
          items: [
            {
              id: PLAN_ID,
              title: 'Dining flat',
              current_version: 14,
              status: 'rule_checked',
              errors: 0,
              warnings: 0,
              updated_at: AT,
            },
          ],
        }),
        [`GET /plans/${PLAN_ID}/pictures`]: ok({
          current_version: 14,
          items: [
            {
              run_id: PID,
              status: 'done',
              created_at: AT,
              file_id: null,
              plan_version: 12,
              camera: null,
              label: 'Tatva AI visual idea',
              render_delivered: null,
              drift: null,
              staleness: 'stale_version',
            },
          ],
        }),
        'GET /workspace/projects': ok(PICS),
        ...over,
      },
      {
        plan_app_viewer: true,
        phone_3d: true,
        ai_workspace: true,
        plan_picture_from_view: true,
      },
    );

  it('shows Continue (plan in 3D with its stale mark, picture runs) and the three Start actions', async () => {
    serveHome();
    show(<ContinueStart />);
    await flush();
    expect(screen.getByText('Plan v14 in 3D')).toBeTruthy();
    expect(screen.getByText('Out of date, from v12')).toBeTruthy();
    expect(screen.getByText('Tatva AI is making pictures now')).toBeTruthy();
    expect(screen.getByText('Redesign a room photo')).toBeTruthy();
    expect(screen.getByText('See my home in 3D')).toBeTruthy();
    expect(screen.getByText('Ask Tatva AI')).toBeTruthy();
    await press(screen.getByTestId('continue-plan'));
    expect(mockPush).toHaveBeenCalledWith(`/plans/${PLAN_ID}`);
    await press(screen.getByTestId('start-ask'));
    expect(mockPush).toHaveBeenCalledWith(`/plans/${PLAN_ID}?ask=1`);
  });

  it('offline keeps the cached plan and says Saved on this phone', async () => {
    serveHome();
    const first = show(<ContinueStart />);
    await flush();
    first.unmount();
    serveHome({
      'GET /plans': () => ({ status: 0 }),
      'GET /workspace/projects': () => ({ status: 0 }),
    });
    show(<ContinueStart />);
    await flush();
    expect(screen.getByText('Plan v14 in 3D')).toBeTruthy();
    expect(screen.getByTestId('continue-saved')).toHaveTextContent(/Saved on this phone/);
  });

  it('draws no plan row while the plan viewer switch is off', async () => {
    serveHome();
    serve({ 'GET /workspace/projects': ok({ items: [], next: null }) }, { plan_app_viewer: false });
    show(<ContinueStart />);
    await flush();
    expect(screen.queryByTestId('continue-plan')).toBeNull();
    expect(mockCalls.some((c) => c.path === '/plans')).toBe(false);
  });
});

describe('ask about a piece from the piece itself', () => {
  const URL_ = `POST /plans/${PLAN_ID}/parts/proposals`;
  const openAsk = async (route?: Route, on = ALL_ON, unsaved = false) => {
    serve(route ? { [URL_]: route } : {}, on);
    show(<AskPiece planId={PLAN_ID} version={2} pieceId="table_1" unsaved={unsaved} />);
    await flush();
  };
  const ask = async (words: string) => {
    await act(async () => {
      fireEvent.changeText(screen.getByTestId('ask-piece-field'), words);
      await Promise.resolve();
    });
    await press(screen.getByTestId('ask-piece-send'));
  };

  it('a proposal opens its own review; nothing is accepted here', async () => {
    const answer = await proposalAnswer();
    await openAsk(ok(answer));
    await ask('make it 1500 mm wide');
    expect(writes().map((c) => c.body)).toEqual([
      { base_version: 2, object_id: 'table_1', message: 'make it 1500 mm wide' },
    ]);
    expect(mockPush).toHaveBeenCalledWith(`/ai/proposal/${PLAN_ID}/${PID}`);
  });

  it('a question is shown, and the answer goes back with the request it answers', async () => {
    await openAsk(
      ok({
        kind: 'question',
        run_id: PID2,
        reason: 'ask_user',
        question: 'Which size should change?',
        rule: null,
      }),
    );
    await ask('make it bigger');
    expect(screen.getByText(PART_PROPOSAL.question)).toBeTruthy();
    await ask('the width');
    expect((writes()[1]!.body as { message: string }).message).toBe('make it bigger. the width');
  });

  it('a refused call says so in words and keeps what was typed', async () => {
    await openAsk(apiError(503, 'AI_DISABLED'));
    await ask('make it wider');
    expect(screen.getByText(PART_PROPOSAL.errors.unavailable)).toBeTruthy();
    expect(screen.getByTestId('ask-piece-field').props.value).toBe('make it wider');
  });

  it('unsaved edits are saved first; switched off draws nothing', async () => {
    await openAsk(undefined, ALL_ON, true);
    expect(screen.getByTestId('ask-piece-save-first')).toBeTruthy();
    expect(screen.queryByTestId('ask-piece-send')).toBeNull();
    screen.unmount();
    resetFeatures();
    await openAsk(undefined, { ...ALL_ON, part_model_ai: false });
    expect(screen.queryByTestId('ask-piece-field')).toBeNull();
  });
});
