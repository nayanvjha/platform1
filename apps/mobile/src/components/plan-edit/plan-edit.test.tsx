import { act, fireEvent, screen } from '@testing-library/react-native';
import { SavePlan, type PlanDetail, type PlanLockList, type PlanScene } from '@tatva/contracts';
import {
  analysePlan,
  applyPlanCommand,
  applyPlanCommands,
  createBlankPlan,
  lockFromRef,
  roomSides,
  setRoomFinishCommands,
  type PlanCommand,
} from '@tatva/design';
import type * as ReactModule from 'react';
import { Linking } from 'react-native';
import { State } from 'react-native-gesture-handler';
import { fireGestureHandler, getByGestureTestId } from 'react-native-gesture-handler/jest-utils';
import { PlanEstimate } from '@/components/plans/PlanEstimate';
import { defaultStep } from '@/lib/plan-edit';
import { AT, homeDetail, homePlan, PLAN_ID } from '@/lib/plan-test-fixtures';
import { planUnits } from '@/lib/plan-view-model';
import { show } from '@/lib/testing/fixtures';
import { DrawingsScreen } from './DrawingsScreen';
import { PlanEditScreen } from './PlanEditScreen';

/**
 * Design parity P4.1 (066 to 068): plan editing, drawing issues and the estimate views on the
 * phone. The real API client runs (`@/lib/api` is the actual module); only HTTP is replaced, by a
 * `fetch` that answers per method and path and records every request. Every name is a TEST
 * FIXTURE.
 */

type Reply = { status: number; body?: unknown };
type Route = (body: unknown) => Reply;
const mockRoutes: Record<string, Route> = {};
const mockCalls: { method: string; path: string; body: unknown }[] = [];
jest.mock('@/lib/api', () => {
  global.fetch = ((input: string, init?: { method?: string; body?: string }) => {
    const path = new URL(input).pathname.replace('/api/v1', '');
    const method = init?.method ?? 'GET';
    const body: unknown = init?.body ? JSON.parse(init.body) : undefined;
    mockCalls.push({ method, path, body });
    const r = mockRoutes[`${method} ${path}`];
    if (!r) return new Promise(() => undefined);
    const out = r(body);
    return Promise.resolve(
      new Response(JSON.stringify(out.body), {
        status: out.status,
        headers: { 'content-type': 'application/json' },
      }),
    );
  }) as unknown as typeof fetch;
  return jest.requireActual<Record<string, unknown>>('@/lib/api');
});
jest.mock('@/lib/analytics', () => ({ track: jest.fn(), useScreenView: () => undefined }));
const mockBack = jest.fn<void, []>();
jest.mock('expo-router', () => {
  const React = jest.requireActual<typeof ReactModule>('react');
  return {
    router: {
      push: jest.fn(),
      replace: jest.fn(),
      back: () => {
        mockBack();
      },
    },
    Redirect: () => null,
    useLocalSearchParams: () => ({}),
    useNavigation: () => ({ addListener: () => () => undefined, dispatch: jest.fn() }),
    useFocusEffect: (cb: () => void | (() => void)) => React.useEffect(cb, [cb]),
  };
});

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
};

const scene = homePlan('user');
const level = scene.levels[0]!.id;
const roomId = (p: PlanScene, name: string) => p.rooms.find((r) => r.name === name)!.id;
const LIVING = roomId(scene, 'Living room');
/** The editor's first step in the fixture's units (feet and inches: 6 inches, 152 mm). */
const STEP = defaultStep(planUnits(scene));
const KITCHEN = roomId(scene, 'Kitchen');
/** A plan with one free-standing room, which `move_room` can move (in the tiled home every move
 * would bend a shared wall, and the engine refuses it). */
const solo = applyPlanCommands(createBlankPlan('Studio'), [
  {
    type: 'add_rect_room',
    x_mm: 0,
    y_mm: 0,
    w_mm: 4_000,
    h_mm: 3_000,
    name: 'Studio',
    room_type: 'bedroom',
    source: 'user',
  },
]);
const SOLO = solo.rooms[0]!.id;

function serve({
  detail = homeDetail(scene),
  locks = [],
  extra = {},
}: {
  detail?: PlanDetail;
  locks?: PlanLockList['items'];
  extra?: Record<string, Route>;
} = {}) {
  for (const k of Object.keys(mockRoutes)) delete mockRoutes[k];
  Object.assign(mockRoutes, {
    [`GET /plans/${PLAN_ID}`]: ok(detail),
    [`GET /plans/${PLAN_ID}/locks`]: ok({ items: locks }),
    [`GET /catalogue/finishes`]: ok({ data: [] }),
    ...extra,
  });
}

/** Opens the editor and gives the plan a size, as the phone's layout pass does. */
async function openEditor() {
  show(<PlanEditScreen id={PLAN_ID} />);
  await flush();
  await act(async () => {
    fireEvent(screen.getByTestId('plan-2d'), 'layout', {
      nativeEvent: { layout: { width: 360, height: 360, x: 0, y: 0 } },
    });
    await Promise.resolve();
  });
}
const saved = (): SavePlan => {
  const put = mockCalls.filter((c) => c.method === 'PUT' && c.path === `/plans/${PLAN_ID}`);
  expect(put).toHaveLength(1);
  return SavePlan.parse(put[0]!.body);
};
const nextDetail = (p: PlanScene): PlanDetail => ({
  ...homeDetail(p),
  current_version: homeDetail(scene).current_version + 1,
});

describe('066: edit the plan on the phone', () => {
  jest.setTimeout(240_000);
  beforeEach(() => {
    mockCalls.length = 0;
    mockBack.mockReset();
  });

  it('select first, then handles; a step button and Save send the web command once', async () => {
    serve({
      extra: {
        [`PUT /plans/${PLAN_ID}`]: (b) => ok(nextDetail((b as SavePlan).scene as PlanScene))(),
      },
    });
    await openEditor();
    expect(screen.getByTestId('plan-edit-none')).toBeTruthy();
    expect(screen.queryByTestId('plan-handle-room')).toBeNull();
    await press(screen.getByTestId(`plan-room-${LIVING}`));
    expect(screen.getByTestId('plan-handle-room')).toBeTruthy();
    // Every edit stays on the phone until Save: no write yet.
    const side = roomSides(analysePlan(scene, level), LIVING)[0]!;
    await press(screen.getByTestId(`plan-edit-grow-${side.index}`));
    expect(mockCalls.some((c) => c.method !== 'GET')).toBe(false);
    expect(screen.getByTestId('plan-edit-unsaved').props.children).toBe('1 change not saved yet');
    await press(screen.getByTestId('plan-edit-save'));
    await flush();
    const body = saved();
    expect(body.base_version).toBe(homeDetail(scene).current_version);
    expect(body.kind).toBe('save');
    const web: PlanCommand = {
      type: 'move_room_edge',
      id: LIVING,
      wall_id: side.wall_id,
      delta_mm: STEP,
    };
    expect(body.scene).toEqual(applyPlanCommand(scene, web));
    expect(screen.getByText(`Saved as version ${body.base_version + 1}.`)).toBeTruthy();
  });

  /** A plan's millimetres per screen point at the test's 360 pt width. */
  const fixtureMmPerPt = (p: PlanScene = scene) => {
    const an = analysePlan(p, p.levels[0]!.id);
    const xs = [...an.walls.values()].flatMap((g) => [g.a.x, g.b.x]);
    const ys = [...an.walls.values()].flatMap((g) => [g.a.y, g.b.y]);
    const w = Math.max(...xs) - Math.min(...xs) + 1_200;
    const h = Math.max(...ys) - Math.min(...ys) + 1_200;
    const height = Math.min((360 * h) / w, 360 * 1.4);
    return Math.max(w / 360, h / height);
  };
  const dragHandle = async (id: string, x: number, y: number) => {
    await act(async () => {
      fireGestureHandler(getByGestureTestId(id), [
        { state: State.BEGAN, translationX: 0, translationY: 0 },
        { state: State.ACTIVE, translationX: x / 2, translationY: y / 2 },
        { state: State.ACTIVE, translationX: x, translationY: y },
        { state: State.END, translationX: x, translationY: y },
      ]);
      await Promise.resolve();
    });
  };

  it('a drag on a side handle sends the same `move_room_edge` the web stretch would', async () => {
    serve({
      extra: {
        [`PUT /plans/${PLAN_ID}`]: (b) => ok(nextDetail((b as SavePlan).scene as PlanScene))(),
      },
    });
    await openEditor();
    await press(screen.getByTestId(`plan-room-${LIVING}`));
    const side = roomSides(analysePlan(scene, level), LIVING)[0]!;
    // Drag outwards along the side's normal by about two steps on screen.
    const pts = (2 * STEP) / fixtureMmPerPt();
    await dragHandle(`plan-handle-side-${side.index}`, side.normal.x * pts, side.normal.y * pts);
    expect(screen.getByTestId('plan-edit-unsaved')).toBeTruthy();
    await press(screen.getByTestId('plan-edit-save'));
    await flush();
    const web: PlanCommand = {
      type: 'move_room_edge',
      id: LIVING,
      wall_id: side.wall_id,
      delta_mm: 2 * STEP,
    };
    expect(saved().scene).toEqual(applyPlanCommand(scene, web));
  });

  it('a drag on the move handle sends the web `move_room` (a free-standing room)', async () => {
    serve({
      detail: homeDetail(solo),
      extra: {
        [`PUT /plans/${PLAN_ID}`]: (b) => ok(nextDetail((b as SavePlan).scene as PlanScene))(),
      },
    });
    await openEditor();
    await press(screen.getByTestId(`plan-room-${SOLO}`));
    const pts = (2 * STEP) / fixtureMmPerPt(solo);
    await dragHandle('plan-handle-room', pts, 0);
    expect(screen.getByTestId('plan-edit-unsaved')).toBeTruthy();
    await press(screen.getByTestId('plan-edit-save'));
    await flush();
    const web: PlanCommand = { type: 'move_room', id: SOLO, dx_mm: 2 * STEP, dy_mm: 0 };
    expect(saved().scene).toEqual(applyPlanCommand(solo, web));
  });

  it('the Right step button sends the same `move_room` as the drag', async () => {
    serve({
      detail: homeDetail(solo),
      extra: {
        [`PUT /plans/${PLAN_ID}`]: (b) => ok(nextDetail((b as SavePlan).scene as PlanScene))(),
      },
    });
    await openEditor();
    await press(screen.getByTestId(`plan-room-${SOLO}`));
    await press(screen.getByTestId('plan-edit-nudge-right'));
    await press(screen.getByTestId('plan-edit-nudge-down'));
    await press(screen.getByTestId('plan-edit-save'));
    await flush();
    expect(saved().scene).toEqual(
      applyPlanCommands(solo, [
        { type: 'move_room', id: SOLO, dx_mm: STEP, dy_mm: 0 },
        { type: 'move_room', id: SOLO, dx_mm: 0, dy_mm: STEP },
      ]),
    );
  });

  it('a move the engine refuses is said in its own words, and nothing changes', async () => {
    serve();
    await openEditor();
    await press(screen.getByTestId(`plan-room-${KITCHEN}`));
    await press(screen.getByTestId('plan-edit-nudge-right'));
    expect(
      screen.getByText(
        'That move would bend a straight wall. Drag along the shared walls, or use Stretch a side.',
      ),
    ).toBeTruthy();
    expect(screen.queryByTestId('plan-edit-unsaved')).toBeNull();
  });

  it('"Select this wall" on a side row selects that wall (a 44 pt way in)', async () => {
    serve();
    await openEditor();
    await press(screen.getByTestId(`plan-room-${LIVING}`));
    const side = roomSides(analysePlan(scene, level), LIVING)[0]!;
    await press(screen.getByTestId(`plan-edit-select-wall-${side.index}`));
    expect(screen.getByTestId('plan-edit-wall')).toBeTruthy();
    expect(screen.getByTestId('plan-handle-wall')).toBeTruthy();
  });

  it('a failed locks read shows a retry, never handles on a kept room', async () => {
    serve({ extra: { [`GET /plans/${PLAN_ID}/locks`]: apiError(500, 'INTERNAL') } });
    show(<PlanEditScreen id={PLAN_ID} />);
    await flush();
    expect(screen.queryByTestId('plan-2d')).toBeNull();
    expect(screen.getByText('The plan could not be opened. Try again.')).toBeTruthy();
  });

  it('a short drag that rounds to no step changes nothing', async () => {
    serve();
    await openEditor();
    await press(screen.getByTestId(`plan-room-${LIVING}`));
    await dragHandle('plan-handle-room', 0.5, 0.5);
    expect(screen.queryByTestId('plan-edit-unsaved')).toBeNull();
  });

  it('a locked walls layer: a selected room and wall show no handles and no step buttons', async () => {
    const locked = applyPlanCommand(scene, { type: 'set_layer', layer: 'walls', locked: true });
    serve({ detail: homeDetail(locked) });
    await openEditor();
    await press(screen.getByTestId(`plan-room-${LIVING}`));
    expect(screen.queryByTestId('plan-handle-room')).toBeNull();
    expect(screen.queryByTestId(/plan-handle-side/)).toBeNull();
    expect(screen.getByTestId('plan-edit-room-locked')).toBeTruthy();
    expect(screen.queryByTestId('plan-edit-nudge-up')).toBeNull();
    const wall = locked.walls[0]!;
    await press(screen.getByTestId(`plan-wall-${wall.id}`));
    expect(screen.queryByTestId('plan-handle-wall')).toBeNull();
    expect(screen.getByTestId('plan-edit-wall-locked')).toBeTruthy();
  });

  it('a kept room lock: that room shows no handles; its finishes can still change', async () => {
    const r = lockFromRef(scene, { id: KITCHEN }, null, { id: 'lock-1', created_at: AT });
    if (!r.ok) throw new Error('fixture lock');
    serve({ locks: [{ lock: r.lock, added_by: 'You', can_remove: true, added_at: AT }] });
    await openEditor();
    await press(screen.getByTestId(`plan-room-${KITCHEN}`));
    expect(screen.queryByTestId('plan-handle-room')).toBeNull();
    expect(screen.getByTestId('plan-edit-room-locked')).toBeTruthy();
    expect(screen.getByTestId('plan-edit-finishes')).toBeTruthy();
    // Another room is not kept, so it has its handles.
    await press(screen.getByTestId(`plan-room-${LIVING}`));
    expect(screen.getByTestId('plan-handle-room')).toBeTruthy();
  });

  it('a selected wall moves square to itself by the step (web `move_wall`)', async () => {
    serve({
      extra: {
        [`PUT /plans/${PLAN_ID}`]: (b) => ok(nextDetail((b as SavePlan).scene as PlanScene))(),
      },
    });
    await openEditor();
    const an = analysePlan(scene, level);
    const interior = [...an.walls.values()].find((g) => g.wall.kind !== 'exterior')!;
    await press(screen.getByTestId(`plan-wall-${interior.wall.id}`));
    expect(screen.getByTestId('plan-handle-wall')).toBeTruthy();
    await press(screen.getByTestId('plan-edit-wall-out'));
    const n = { x: -interior.dir.y, y: interior.dir.x };
    const web: PlanCommand = {
      type: 'move_wall',
      id: interior.wall.id,
      dx_mm: Math.round(n.x * STEP),
      dy_mm: Math.round(n.y * STEP),
    };
    await press(screen.getByTestId('plan-edit-save'));
    await flush();
    expect(saved().scene).toEqual(applyPlanCommand(scene, web));
  });

  it('066 finishes: "Apply to this room" is the web `update_room` finishes command', async () => {
    serve({
      extra: {
        [`PUT /plans/${PLAN_ID}`]: (b) => ok(nextDetail((b as SavePlan).scene as PlanScene))(),
      },
    });
    await openEditor();
    await press(screen.getByTestId(`plan-room-${LIVING}`));
    await press(screen.getByTestId('plan-edit-finishes'));
    await flush();
    expect(mockCalls.some((c) => c.method === 'GET' && c.path === '/catalogue/finishes')).toBe(
      true,
    );
    expect(screen.getByTestId('finishes-sheet')).toBeTruthy();
    await press(screen.getByTestId('finish-kota-stone'));
    await press(screen.getByTestId('finish-apply-room'));
    await press(screen.getByTestId('plan-edit-save'));
    await flush();
    expect(saved().scene).toEqual(
      applyPlanCommands(scene, setRoomFinishCommands(LIVING, 'floor', 'kota-stone')),
    );
  });

  it('undo takes the change back before anything is saved', async () => {
    serve();
    await openEditor();
    await press(screen.getByTestId(`plan-room-${LIVING}`));
    await press(screen.getByTestId('plan-edit-grow-all'));
    expect(screen.getByTestId('plan-edit-unsaved')).toBeTruthy();
    await press(screen.getByTestId('plan-edit-undo'));
    expect(screen.queryByTestId('plan-edit-unsaved')).toBeNull();
    expect(mockCalls.some((c) => c.method !== 'GET')).toBe(false);
  });

  it('a version conflict says the changes were not saved and opens the newest version', async () => {
    serve({ extra: { [`PUT /plans/${PLAN_ID}`]: apiError(409, 'DESIGN_VERSION_CONFLICT') } });
    await openEditor();
    await press(screen.getByTestId(`plan-room-${LIVING}`));
    await press(screen.getByTestId('plan-edit-grow-all'));
    const reads = mockCalls.filter((c) => c.path === `/plans/${PLAN_ID}`).length;
    await press(screen.getByTestId('plan-edit-save'));
    await flush();
    expect(screen.getByText(/Someone saved this plan while you were editing/)).toBeTruthy();
    expect(mockCalls.filter((c) => c.path === `/plans/${PLAN_ID}`).length).toBeGreaterThan(reads);
  });

  it('a viewer sees the plan with no handles and no Save', async () => {
    serve({ detail: { ...homeDetail(scene), my_role: 'viewer' } });
    await openEditor();
    expect(
      screen.getByText(
        'You can view this plan but not edit it. Ask the owner to make you an editor.',
      ),
    ).toBeTruthy();
    await press(screen.getByTestId(`plan-room-${LIVING}`));
    expect(screen.queryByTestId('plan-handle-room')).toBeNull();
    expect(screen.queryByTestId('plan-edit-save')).toBeNull();
  });
});

const ISSUE_A = '00000000-0000-4000-8000-00000000a001';
const ISSUE_B = '00000000-0000-4000-8000-00000000a002';
const issue = (id: string, revision: string, version: number, over: object = {}) => ({
  id,
  plan_id: PLAN_ID,
  version,
  revision,
  purpose: 'client_approval',
  note: null,
  paper: 'A3',
  lint_summary: { errors: 0, warnings: 1 },
  status_at_issue: 'rule_checked',
  issued_by: 'You',
  render_status: 'ready',
  approval: 'none',
  superseded_by: null,
  created_at: AT,
  ...over,
});

describe('067: drawing issues', () => {
  jest.setTimeout(240_000);
  beforeEach(() => {
    mockCalls.length = 0;
  });

  it('lists the issues from GET /plans/:id/issues, says out of date, and opens the file', async () => {
    const current = homeDetail(scene).current_version;
    const a = issue(ISSUE_A, 'A', 1, {
      superseded_by: 'B',
      purpose: 'information',
      created_at: '2026-11-10T08:00:00.000Z',
    });
    const b = issue(ISSUE_B, 'B', Math.max(1, current - 1));
    serve({
      detail: { ...homeDetail(scene), current_version: Math.max(2, current) },
      extra: {
        [`GET /plans/${PLAN_ID}/issues`]: ok({ items: [a, b] }),
        [`GET /plans/${PLAN_ID}/issues/${ISSUE_B}`]: ok({
          ...b,
          files: [{ role: 'issued', url: 'https://files.test/b.pdf', page_count: 6 }],
        }),
      },
    });
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
    show(<DrawingsScreen planId={PLAN_ID} />);
    await flush();
    expect(screen.getByTestId('drawings-out-of-date')).toBeTruthy();
    expect(screen.getByText('Revision A')).toBeTruthy();
    expect(screen.getByText('Superseded by B')).toBeTruthy();
    expect(screen.getAllByText('Awaiting approval').length).toBeGreaterThan(0);
    await press(screen.getByTestId('drawing-open-issued'));
    expect(open).toHaveBeenCalledWith('https://files.test/b.pdf');
    open.mockRestore();
  });

  it('no issues yet says how to make one', async () => {
    serve({ extra: { [`GET /plans/${PLAN_ID}/issues`]: ok({ items: [] }) } });
    show(<DrawingsScreen planId={PLAN_ID} />);
    await flush();
    expect(screen.getByTestId('drawings-empty')).toBeTruthy();
    expect(screen.queryByTestId('drawings-out-of-date')).toBeNull();
  });
});

describe('068: the estimate by room and by material', () => {
  jest.setTimeout(240_000);

  it('room chips pick a room and show its quantities with where they came from', async () => {
    show(<PlanEstimate plan={scene} rates={{ state: 'off' }} />);
    await flush(5);
    await press(screen.getByRole('tab', { name: 'By room' }));
    expect(screen.getByTestId('estimate-by-room')).toBeTruthy();
    await press(screen.getByTestId(`estimate-room-${KITCHEN}`));
    expect(screen.getAllByText('Source: Plan').length).toBeGreaterThan(0);
    await press(screen.getByRole('tab', { name: 'By material' }));
    expect(screen.getByTestId('estimate-by-material')).toBeTruthy();
    // No rupee figure appears in these views.
    expect(screen.queryByText(/₹|Rs\b/)).toBeNull();
  });
});
