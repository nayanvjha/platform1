import { act, fireEvent, screen, within } from '@testing-library/react-native';
import {
  HomeProjectDetail,
  SavePlan,
  type DrawingIssue,
  type PlanDetail,
  type PlanLockList,
  type PlanScene,
} from '@tatva/contracts';
import {
  analysePlan,
  applyPlanCommand,
  applyPlanCommands,
  carryPartSpecs,
  createBlankPlan,
  gridPlan,
  lockFromRef,
  normalisePlanProvenance,
  orbitProject,
  PLAN_ORBIT_DEFAULT,
  planOrbitFaces,
  planOrbitFit,
  planOrbitModel,
  outerExtentsOf,
  roomSides,
  setRoomFinishCommands,
  wallLengths,
  type PlanCommand,
} from '@tatva/design';
import type * as ReactModule from 'react';
import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { Keyboard, Linking, StyleSheet } from 'react-native';
import { Path, Polygon, Text as SvgText } from 'react-native-svg';
import { State } from 'react-native-gesture-handler';
import { fireGestureHandler, getByGestureTestId } from 'react-native-gesture-handler/jest-utils';
import { PlanEstimate } from '@/components/plans/PlanEstimate';
import { PLAN_APP } from '@/components/plans/copy';
import { PlanIso } from '@/components/plans/PlanIso';
import type { DeviceProfile } from '@/lib/plan-3d-tier';
import { SCREEN_HOME, viewToScreen } from '@/lib/plan-orbit';
import { resetFeatures } from '@/lib/features';
import { issuesDrawing } from '@/lib/plan-drawings';
import { replaceCommands, replaceFit, replaceOptions } from '@/lib/plan-furniture';
import { defaultStep, offsetRoomCommand } from '@/lib/plan-edit';
import { AT, homeDetail, homePlan, PLAN_ID } from '@/lib/plan-test-fixtures';
import { planUnits, roomRows } from '@/lib/plan-view-model';
import { show } from '@/lib/testing/fixtures';
import { PLAN_EDIT, PLAN_SCALE } from './copy';
import { DRAWING_POLL_MS, DrawingsScreen } from './DrawingsScreen';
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
/** Every requested URL with its query (P2.13 checks the catalogue query). */
const mockUrls: string[] = [];
jest.mock('@/lib/api', () => {
  global.fetch = ((input: string, init?: { method?: string; body?: string }) => {
    mockUrls.push(input);
    const path = new URL(input).pathname.replace('/api/v1', '');
    const method = init?.method ?? 'GET';
    const body: unknown = init?.body ? JSON.parse(init.body) : undefined;
    mockCalls.push({ method, path, body });
    const r = mockRoutes[`${method} ${path}`];
    if (!r) return new Promise(() => undefined);
    const out = r(body);
    if (out.status === 0) return Promise.reject(new TypeError('Network request failed'));
    return Promise.resolve(
      new Response(JSON.stringify(out.body), {
        status: out.status,
        headers: { 'content-type': 'application/json' },
      }),
    );
  }) as unknown as typeof fetch;
  return jest.requireActual<Record<string, unknown>>('@/lib/api');
});
jest.mock('@/lib/share', () => ({
  publicUrl: (p: string) => `https://tatva.test${p}`,
  shareLink: jest.fn(() => Promise.resolve(true)),
}));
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

describe('064: the lines around the plan editor', () => {
  jest.setTimeout(240_000);
  const projectId = homeDetail(scene).project_id!;
  const person = (over: object) => ({
    role: 'viewer',
    status: 'active',
    first_name: 'Dev',
    phone_last4: null,
    is_me: false,
    plans: [],
    ...over,
  });
  const inProject = (people: object[]) => ({
    [`GET /home-projects/${projectId}`]: ok(
      HomeProjectDetail.parse({
        id: projectId,
        name: 'Rao residence',
        archived: false,
        plan_count: 1,
        updated_at: AT,
        cover: null,
        brief: null,
        requirements: null,
        design: null,
        plans: [],
      }),
    ),
    [`GET /home-projects/${projectId}/people`]: ok({ project_id: projectId, people }),
  });
  beforeEach(() => {
    mockCalls.length = 0;
    jest.mocked(router.push).mockClear();
  });

  it('says what is chosen, its size, and whether it is saved, above the buttons', async () => {
    serve();
    await openEditor();
    const line = () => within(screen.getByTestId('plan-edit-status'));
    expect(line().getByText(PLAN_EDIT.pickHint)).toBeTruthy();
    expect(line().getByTestId('plan-edit-saved').props.children).toMatch(/^Saved /);
    await press(screen.getByTestId(`plan-edit-pick-${LIVING}`));
    const size = () =>
      roomRows(scene, planUnits(scene))
        .find((r) => r.id === LIVING)!
        .size!.replace(' x ', ' by ');
    expect(line().getByText(PLAN_EDIT.roomSelected('Living room'))).toBeTruthy();
    expect(line().getByText(size())).toBeTruthy();
    // Both may shrink, or the row does not wrap at large text and the name is squeezed to a sliver.
    for (const part of [PLAN_EDIT.roomSelected('Living room'), size()])
      expect(StyleSheet.flatten(line().getByText(part).props.style as never)).toMatchObject({
        flexShrink: 1,
      });
    const side = roomSides(analysePlan(scene, level), LIVING)[0]!;
    await press(screen.getByTestId(`plan-edit-grow-${side.index}`));
    expect(line().getByTestId('plan-edit-unsaved')).toBeTruthy();
    expect(line().queryByTestId('plan-edit-saved')).toBeNull();
    expect(line().queryByText(size())).toBeNull();
    // With the line it undoes, not on a row of its own below.
    expect(line().getByTestId('plan-edit-discard')).toBeTruthy();
  });

  it('names the project and who can change it, never somebody who has not joined', async () => {
    serve({
      extra: inProject([
        person({ role: 'owner', status: 'owner', first_name: 'Ananya', is_me: true }),
        person({ role: 'editor', first_name: 'Meera' }),
        person({}),
        person({ role: 'editor', status: 'invited', first_name: 'Kabir' }),
      ]),
    });
    await openEditor();
    const strip = within(screen.getByTestId('plan-edit-project'));
    expect(strip.getByText('Rao residence')).toBeTruthy();
    expect(strip.getByText('Owner Ananya, Editor Meera')).toBeTruthy();
  });

  it('a project this person cannot open leaves the editor as it was', async () => {
    serve({ extra: { [`GET /home-projects/${projectId}`]: apiError(404, 'NOT_FOUND') } });
    await openEditor();
    expect(screen.queryByTestId('plan-edit-project')).toBeNull();
    expect(screen.getByTestId('plan-edit-save')).toBeTruthy();
  });

  it('Share opens the link sheet and says it leaves unsaved changes out; the bell opens notices', async () => {
    serve({ extra: { [`GET /plans/${PLAN_ID}/shares`]: ok({ links: [] }) } });
    await openEditor();
    await press(screen.getByRole('button', { name: PLAN_EDIT.share }));
    expect(screen.getByTestId('rooms-share-sheet')).toBeTruthy();
    expect(screen.queryByText(PLAN_EDIT.shareUnsaved)).toBeNull();
    await press(screen.getByTestId(`plan-edit-pick-${LIVING}`));
    const side = roomSides(analysePlan(scene, level), LIVING)[0]!;
    await press(screen.getByTestId(`plan-edit-grow-${side.index}`));
    expect(screen.getByText(PLAN_EDIT.shareUnsaved)).toBeTruthy();
    await press(screen.getByRole('button', { name: /^Notifications/ }));
    expect(router.push).toHaveBeenCalledWith('/notifications');
  });

  it('only the owner can share the plan', async () => {
    serve({ detail: { ...homeDetail(scene), my_role: 'editor' } });
    await openEditor();
    expect(screen.queryByRole('button', { name: PLAN_EDIT.share })).toBeNull();
  });
});

describe('066: edit the plan on the phone', () => {
  jest.setTimeout(240_000);
  beforeEach(() => {
    mockCalls.length = 0;
    mockBack.mockReset();
  });

  it('064: the name of the chosen room is never under its drag handles', async () => {
    serve();
    await openEditor();
    const name = () =>
      screen
        .UNSAFE_getAllByType(SvgText)
        .map((t) => t.props as { x: number; y: number; fontSize: number; children: string })
        .find((t) => t.children.startsWith('Living'));
    expect(name()).toBeDefined();
    // Small on screen the handles leave no floor: the card below names the room.
    await press(screen.getByTestId(`plan-edit-pick-${LIVING}`));
    expect(screen.getByTestId('plan-handle-room')).toBeTruthy();
    expect(name()).toBeUndefined();
    expect(screen.getByTestId('plan-edit-chosen')).toBeTruthy();
    // Larger, the name has room beside them: the word and the middle handle do not meet.
    fireEvent(screen.getByTestId('plan-2d'), 'layout', {
      nativeEvent: { layout: { width: 900, height: 900, x: 0, y: 0 } },
    });
    const room = analysePlan(scene, level).rooms.find((r) => r.room.id === LIVING)!.polygon!;
    const mid = (vs: number[]) => (Math.min(...vs) + Math.max(...vs)) / 2;
    const word = name()!;
    // The type is 13 points on screen, which gives the plan's size of a 44 point handle.
    const half = (22 / 13) * word.fontSize;
    const beside = Math.abs(word.x - mid(room.map((p) => p.x)));
    const above = Math.abs(word.y - mid(room.map((p) => p.y)));
    const wide = (word.children.length * word.fontSize * 0.45) / 2;
    expect(beside > half + wide || above > half).toBe(true);
  });

  it('062, 064: an outside size moves along its line, out from under a drag handle', async () => {
    serve({ detail: homeDetail(solo) });
    await openEditor();
    const an = analysePlan(solo, solo.levels[0]!.id);
    const room = an.rooms[0]!.room.id;
    const outer = outerExtentsOf(an, solo)!;
    const middle = { x: (outer.minX + outer.maxX) / 2, y: (outer.minY + outer.maxY) / 2 };
    const figures = () => {
      const all = screen
        .UNSAFE_getAllByType(SvgText)
        .map((t) => t.props as { x: number; y: number; fontSize: number; children: string });
      return {
        width: all.find((t) => t.y < outer.minY)!,
        depth: all.find((t) => t.x < outer.minX)!,
      };
    };
    expect([figures().width.x, figures().depth.y]).toEqual([middle.x, middle.y]);
    // The only room reaches every outside wall, so its handles sit in the middle of both lines.
    await press(screen.getByTestId(`plan-edit-pick-${room}`));
    for (const s of roomSides(an, room)) screen.getByTestId(`plan-handle-side-${s.index}`);
    const { width, depth } = figures();
    const clear = (t: typeof width) =>
      (22 / 13) * t.fontSize + (t.children.length * t.fontSize * 0.42) / 2;
    expect(Math.abs(width.x - middle.x)).toBeGreaterThanOrEqual(clear(width));
    expect(Math.abs(depth.y - middle.y)).toBeGreaterThanOrEqual(clear(depth));
  });

  it('064: a room chosen by name is the same choice as a tap on the plan, with its size', async () => {
    serve();
    await openEditor();
    await press(screen.getByTestId(`plan-edit-pick-${LIVING}`));
    expect(screen.getByTestId('plan-handle-room')).toBeTruthy();
    expect(screen.getByTestId(`plan-edit-pick-${LIVING}`).props.accessibilityState).toMatchObject({
      checked: true,
    });
    const size = roomRows(scene, planUnits(scene)).find((r) => r.id === LIVING)!.size!;
    const said = screen.getByTestId('plan-edit-chosen').props.accessibilityLabel as string;
    expect(said).toBe(`${PLAN_EDIT.roomSelected('Living room')}, ${size.replace(' x ', ' by ')}`);
    // The card follows the plan: a side moved out makes the room bigger at once.
    const side = roomSides(analysePlan(scene, level), LIVING)[0]!;
    await press(screen.getByTestId(`plan-edit-grow-${side.index}`));
    expect(screen.getByTestId('plan-edit-chosen').props.accessibilityLabel).not.toBe(said);
  });

  it('064: a size the screen marks "est." is said to be an estimate', async () => {
    const guessed: PlanScene = {
      ...scene,
      walls: scene.walls.map((w) => ({ ...w, length: { ...w.length, source: 'ai_estimate' } })),
    };
    serve({ detail: homeDetail(guessed) });
    await openEditor();
    await press(screen.getByTestId(`plan-edit-pick-${LIVING}`));
    const card = screen.getByTestId('plan-edit-chosen');
    expect(within(card).getByText(/est\.$/)).toBeTruthy();
    expect(card.props.accessibilityLabel).toMatch(/, this size is an estimate$/);
    // The line above the buttons says the same size, so it says the same about it.
    expect(within(screen.getByTestId('plan-edit-status')).getByText(/est\.$/)).toBeTruthy();
    // After a side is moved by hand the two still agree.
    const side = roomSides(analysePlan(guessed, level), LIVING)[0]!;
    await press(screen.getByTestId(`plan-edit-grow-${side.index}`));
    expect(screen.getByTestId('plan-edit-unsaved')).toBeTruthy();
    const marked = (id: string) => within(screen.getByTestId(id)).queryByText(/est\.$/) !== null;
    expect(marked('plan-edit-status')).toBe(marked('plan-edit-chosen'));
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

  it('009: opened from a room, that room is picked; one no longer on the plan picks nothing', async () => {
    serve();
    const { unmount } = show(<PlanEditScreen id={PLAN_ID} room={LIVING} />);
    await flush();
    expect(screen.getByTestId('plan-edit-room')).toBeTruthy();
    unmount();
    show(<PlanEditScreen id={PLAN_ID} room="gone" />);
    await flush();
    expect(screen.getByTestId('plan-2d')).toBeTruthy();
    expect(screen.queryByTestId('plan-edit-room')).toBeNull();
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

  /** Server-side state for a conflict: the first Save finds a newer version, later ones may pass. */
  function serveConflict({
    newer,
    newerLocks = [],
    answers,
  }: {
    newer: PlanScene;
    newerLocks?: PlanLockList['items'];
    /** What each Save gets, in order; after the list the Save succeeds. */
    answers: ('conflict' | 'no-answer' | 'ok')[];
  }) {
    let detail = homeDetail(scene);
    let locks: PlanLockList['items'] = [];
    let n = 0;
    let newest: PlanDetail = { ...homeDetail(newer), current_version: 4 };
    serve({
      extra: {
        [`GET /plans/${PLAN_ID}`]: () => ({ status: 200, body: detail }),
        [`GET /plans/${PLAN_ID}/locks`]: () => ({ status: 200, body: { items: locks } }),
        [`PUT /plans/${PLAN_ID}`]: (b) => {
          const a = answers[n] ?? 'ok';
          n += 1;
          if (a === 'no-answer') return { status: 0 };
          if (a === 'conflict') {
            detail = newest;
            locks = newerLocks;
            return apiError(409, 'DESIGN_VERSION_CONFLICT')();
          }
          return ok({
            ...nextDetail((b as SavePlan).scene as PlanScene),
            current_version: detail.current_version + 1,
          })();
        },
      },
    });
    return {
      /** What the server stores for a scene sent on `was` (its own exported steps). */
      store: (sent: PlanScene, was: PlanScene, version: number): PlanScene =>
        normalisePlanProvenance(
          { ...carryPartSpecs(was, sent), reviews: was.reviews },
          version,
          new Set(),
        ),
      setNewest: (d: PlanDetail) => {
        newest = d;
      },
    };
  }
  const puts = () => mockCalls.filter((c) => c.method === 'PUT' && c.path === `/plans/${PLAN_ID}`);

  it('a conflict redoes the changes on the newest version and never saves by itself', async () => {
    const newer = applyPlanCommands(scene, setRoomFinishCommands(KITCHEN, 'floor', 'kota-stone'));
    serveConflict({ newer, answers: ['conflict', 'ok'] });
    await openEditor();
    await press(screen.getByTestId(`plan-room-${LIVING}`));
    // Two changes, one taken back before Save: only the one left is redone.
    await press(screen.getByTestId('plan-edit-grow-all'));
    await press(screen.getByTestId('plan-edit-grow-all'));
    await press(screen.getByTestId('plan-edit-undo'));
    expect(screen.getByTestId('plan-edit-unsaved').props.children).toBe('1 change not saved yet');
    await press(screen.getByTestId('plan-edit-save'));
    await flush();
    expect(puts()).toHaveLength(1);
    expect(screen.getByText(new RegExp(PLAN_EDIT.conflictReplayed))).toBeTruthy();
    expect(screen.queryByTestId('plan-edit-refused')).toBeNull();
    expect(screen.getByTestId('plan-edit-unsaved').props.children).toBe('1 change not saved yet');
    expect(screen.getByText(PLAN_EDIT.planLine('Our home', 4))).toBeTruthy();
    // No automatic save: still one PUT. The person saves again, on the newest version.
    expect(puts()).toHaveLength(1);
    await press(screen.getByTestId('plan-edit-save'));
    await flush();
    expect(puts()).toHaveLength(2);
    const second = SavePlan.parse(puts()[1]!.body);
    expect(second.base_version).toBe(4);
    expect(second.scene).toEqual(applyPlanCommands(newer, [offsetRoomCommand(LIVING, STEP)]));
    expect(screen.getByText('Saved as version 5.')).toBeTruthy();
  });

  it('a conflict lists the change the newest version no longer allows', async () => {
    const kept = lockFromRef(scene, { id: LIVING }, null, { id: 'lock-2', created_at: AT });
    if (!kept.ok) throw new Error('fixture lock');
    serveConflict({
      newer: scene,
      newerLocks: [{ lock: kept.lock, added_by: 'Someone', can_remove: true, added_at: AT }],
      answers: ['conflict'],
    });
    await openEditor();
    await press(screen.getByTestId(`plan-room-${LIVING}`));
    await press(screen.getByTestId('plan-edit-grow-all'));
    await press(screen.getByTestId('plan-edit-save'));
    await flush();
    expect(puts()).toHaveLength(1);
    expect(screen.getByText(new RegExp(PLAN_EDIT.conflictNothingKept))).toBeTruthy();
    const refused = screen.getAllByTestId('plan-edit-refused');
    expect(refused).toHaveLength(1);
    expect(refused[0]!.props.children).toMatch(/^Change Living room\. /);
    expect(screen.queryByTestId('plan-edit-unsaved')).toBeNull();
  });

  it('a Save with no answer, then 409 on the same content: Saved as v4 (it went through)', async () => {
    const mine = applyPlanCommands(scene, [offsetRoomCommand(LIVING, STEP)]);
    const server = serveConflict({ newer: scene, answers: ['no-answer', 'conflict'] });
    await openEditor();
    await press(screen.getByTestId(`plan-room-${LIVING}`));
    await press(screen.getByTestId('plan-edit-grow-all'));
    await press(screen.getByTestId('plan-edit-save'));
    await flush();
    // Offline words, and the edits are still here, not lost.
    expect(screen.getByText(PLAN_EDIT.offline, { exact: false })).toBeTruthy();
    expect(screen.getByTestId('plan-edit-unsaved')).toBeTruthy();
    // The first request did reach the server: the newest version is what the server made of it.
    server.setNewest({ ...homeDetail(server.store(mine, scene, 4)), current_version: 4 });
    // 409 on the retry, because the plan is already at the version the first Save made.
    await press(screen.getByTestId('plan-edit-save'));
    await flush();
    expect(puts()).toHaveLength(2);
    expect(screen.getByText(PLAN_EDIT.savedAs(4))).toBeTruthy();
    expect(screen.queryByTestId('plan-edit-unsaved')).toBeNull();
    expect(screen.queryByText(new RegExp(PLAN_EDIT.conflictReplayed))).toBeNull();
  });

  it('a Save with no answer, then 409 on different content: redone, with a check-first warning', async () => {
    const newer = applyPlanCommands(scene, setRoomFinishCommands(KITCHEN, 'floor', 'kota-stone'));
    serveConflict({ newer, answers: ['no-answer', 'conflict'] });
    await openEditor();
    await press(screen.getByTestId(`plan-room-${LIVING}`));
    await press(screen.getByTestId('plan-edit-grow-all'));
    await press(screen.getByTestId('plan-edit-save'));
    await flush();
    await press(screen.getByTestId('plan-edit-save'));
    await flush();
    expect(screen.queryByText(PLAN_EDIT.savedAs(4))).toBeNull();
    expect(screen.getByText(new RegExp(PLAN_EDIT.maybeSaved))).toBeTruthy();
    expect(screen.getByTestId('plan-edit-unsaved')).toBeTruthy();
    expect(puts()).toHaveLength(2);
  });

  it('a 409 on the first try with content equal to the newest is redone, never called Saved', async () => {
    // Nothing proves a lost answer here, so a same-content version is treated as someone else's.
    const mine = applyPlanCommands(scene, [offsetRoomCommand(LIVING, STEP)]);
    serveConflict({ newer: mine, answers: ['conflict'] });
    await openEditor();
    await press(screen.getByTestId(`plan-room-${LIVING}`));
    await press(screen.getByTestId('plan-edit-grow-all'));
    await press(screen.getByTestId('plan-edit-save'));
    await flush();
    expect(screen.queryByText(PLAN_EDIT.savedAs(4))).toBeNull();
    expect(screen.getByText(new RegExp(PLAN_EDIT.conflictReplayed))).toBeTruthy();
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

describe('065 3D: orbit, zoom and edit in 3D on the phone (P4.2)', () => {
  jest.setTimeout(240_000);
  beforeEach(() => {
    mockCalls.length = 0;
  });

  /** Lays out the 3D view at the test's 360 pt width. */
  const layout3d = async () => {
    await act(async () => {
      fireEvent(screen.getByTestId('plan-iso'), 'layout', {
        nativeEvent: { layout: { width: 360, height: 360, x: 0, y: 0 } },
      });
      await Promise.resolve();
    });
  };
  const open3d = async () => {
    await openEditor();
    await press(screen.getByTestId('plan-edit-view-3d'));
    await layout3d();
  };
  /** The screen point over a room's floor at the opening view (the engine's own projection). */
  const floorPoint = (p: PlanScene, id: string) => {
    const lv = p.levels[0]!.id;
    const model = planOrbitModel(p, lv);
    const poly = analysePlan(p, lv).rooms.find((r) => r.room.id === id)!.polygon!;
    const c = {
      x: poly.reduce((a, q) => a + q.x, 0) / poly.length,
      y: poly.reduce((a, q) => a + q.y, 0) / poly.length,
    };
    const fit = planOrbitFit(model);
    const height = Math.min((360 * fit.h) / fit.w, 360 * 1.2);
    return viewToScreen(
      { fit, width: 360, height },
      SCREEN_HOME,
      orbitProject(model, PLAN_ORBIT_DEFAULT, c),
    );
  };
  const tapAt = async (pt: { x: number; y: number }) => {
    await act(async () => {
      fireGestureHandler(getByGestureTestId('plan-3d-tap'), [
        { state: State.BEGAN, x: pt.x, y: pt.y },
        { state: State.ACTIVE, x: pt.x, y: pt.y },
        { state: State.END, x: pt.x, y: pt.y },
      ]);
      await Promise.resolve();
    });
  };
  const drag = async (id: string, x: number, y: number, extra: object = {}) => {
    await act(async () => {
      fireGestureHandler(getByGestureTestId(id), [
        { state: State.BEGAN, translationX: 0, translationY: 0, ...extra },
        { state: State.ACTIVE, translationX: x / 2, translationY: y / 2, ...extra },
        { state: State.ACTIVE, translationX: x, translationY: y, ...extra },
        { state: State.END, translationX: x, translationY: y, ...extra },
      ]);
      await Promise.resolve();
    });
  };
  const viewValue = () =>
    (screen.getByTestId('plan-iso').props as { accessibilityValue: { text: string } })
      .accessibilityValue.text;

  it('a tap on a floor in 3D selects it; Grow and Save send the same command as the 2D edit', async () => {
    serve({
      extra: {
        [`PUT /plans/${PLAN_ID}`]: (b) => ok(nextDetail((b as SavePlan).scene as PlanScene))(),
      },
    });
    await open3d();
    expect(screen.queryByTestId('plan-2d')).toBeNull();
    expect(screen.getByTestId('plan-edit-none')).toBeTruthy();
    await tapAt(floorPoint(scene, LIVING));
    expect(screen.getByTestId('plan-edit-room')).toBeTruthy();
    expect(screen.getByTestId('plan-edit-chosen').props.accessibilityLabel).toContain(
      PLAN_EDIT.roomSelected('Living room'),
    );
    const side = roomSides(analysePlan(scene, level), LIVING)[0]!;
    await press(screen.getByTestId(`plan-edit-grow-${side.index}`));
    await press(screen.getByTestId('plan-edit-save'));
    await flush();
    const body = saved();
    // The very command the 2D test sends for the same edit (one shared pipeline, one Save).
    const web: PlanCommand = {
      type: 'move_room_edge',
      id: LIVING,
      wall_id: side.wall_id,
      delta_mm: STEP,
    };
    expect(body.base_version).toBe(homeDetail(scene).current_version);
    expect(body.scene).toEqual(applyPlanCommand(scene, web));
  });

  it('drag turns and tilts, a pinch zooms, two fingers move, Reset view goes back', async () => {
    serve();
    await open3d();
    expect(viewValue()).toBe('Turned 45 degrees, tilted 35 degrees, zoom 1.0');
    const floor = () =>
      (
        screen
          .UNSAFE_queryAllByType(Polygon)
          .find((n) => n.props.testID === `plan-3d-floor-${LIVING}`)!.props as { points: string }
      ).points;
    const before = floor();
    await drag('plan-3d-orbit', -100, 20);
    expect(viewValue()).toBe('Turned 85 degrees, tilted 41 degrees, zoom 1.0');
    expect(floor()).not.toBe(before);
    await act(async () => {
      fireGestureHandler(getByGestureTestId('plan-3d-pinch'), [
        { state: State.BEGAN, scale: 1 },
        { state: State.ACTIVE, scale: 1.5 },
        { state: State.ACTIVE, scale: 2 },
        { state: State.END, scale: 2 },
      ]);
      await Promise.resolve();
    });
    expect(viewValue()).toBe('Turned 85 degrees, tilted 41 degrees, zoom 2.0');
    const stage = () =>
      (screen.getByTestId('plan-3d-stage').props as { style: { transform: object[] } }).style
        .transform;
    await drag('plan-3d-move', 30, -20);
    expect(stage()).toEqual([{ translateX: 30 }, { translateY: -20 }, { scale: 2 }]);
    // A move to the edge at zoom 2, then a pinch back to zoom 1, keeps the view on the frame.
    await drag('plan-3d-move', 5_000, 0);
    expect(stage()[0]).toEqual({ translateX: 360 });
    await act(async () => {
      fireGestureHandler(getByGestureTestId('plan-3d-pinch'), [
        { state: State.BEGAN, scale: 1 },
        { state: State.ACTIVE, scale: 0.75 },
        { state: State.ACTIVE, scale: 0.5 },
        { state: State.END, scale: 0.5 },
      ]);
      await Promise.resolve();
    });
    expect(stage()[0]).toEqual({ translateX: 180 });
    expect(stage()[2]).toEqual({ scale: 1 });
    await press(screen.getByTestId('plan-3d-turn-left'));
    expect(viewValue()).toMatch(/^Turned 175 degrees/);
    await press(screen.getByTestId('plan-3d-reset'));
    expect(viewValue()).toBe('Turned 45 degrees, tilted 35 degrees, zoom 1.0');
    expect(floor()).toBe(before);
    expect(stage()).toEqual([{ translateX: 0 }, { translateY: 0 }, { scale: 1 }]);
    // Nothing is written by looking around.
    expect(mockCalls.some((c) => c.method !== 'GET')).toBe(false);
  });

  it('back to 2D keeps the selected room and the unsaved change', async () => {
    serve();
    await open3d();
    await tapAt(floorPoint(scene, LIVING));
    const side = roomSides(analysePlan(scene, level), LIVING)[0]!;
    await press(screen.getByTestId(`plan-edit-grow-${side.index}`));
    expect(screen.getByTestId('plan-edit-unsaved').props.children).toBe('1 change not saved yet');
    await press(screen.getByTestId('plan-edit-view-2d'));
    await act(async () => {
      fireEvent(screen.getByTestId('plan-2d'), 'layout', {
        nativeEvent: { layout: { width: 360, height: 360, x: 0, y: 0 } },
      });
      await Promise.resolve();
    });
    expect(screen.queryByTestId('plan-iso')).toBeNull();
    expect(screen.getByTestId('plan-handle-room')).toBeTruthy();
    expect(screen.getByTestId('plan-edit-unsaved').props.children).toBe('1 change not saved yet');
  });

  it('a kept room selected in 3D offers no step buttons', async () => {
    const r = lockFromRef(scene, { id: KITCHEN }, null, { id: 'lock-1', created_at: AT });
    if (!r.ok) throw new Error('fixture lock');
    serve({ locks: [{ lock: r.lock, added_by: 'You', can_remove: true, added_at: AT }] });
    await open3d();
    await tapAt(floorPoint(scene, KITCHEN));
    expect(screen.getByTestId('plan-edit-room-locked')).toBeTruthy();
    expect(screen.queryByTestId('plan-edit-nudge-up')).toBeNull();
  });

  const lowEnd: DeviceProfile = { os: 'android', totalMemory: 2 * 1024 ** 3, yearClass: null };
  const recent: DeviceProfile = { os: 'ios', totalMemory: 6 * 1024 ** 3, yearClass: 2023 };
  /** Faces on screen: the polygons of the 3D view. */
  const facesDrawn = () => screen.UNSAFE_queryAllByType(Polygon).length;

  it('a low-end phone opens the simpler view (fewer faces, outlines); a person can switch', async () => {
    show(<PlanIso plan={scene} levelId={level} profile={recent} />);
    await layout3d();
    expect(screen.queryByTestId('plan-3d-simpler-on')).toBeNull();
    const fullCount = facesDrawn();
    screen.unmount();
    show(<PlanIso plan={scene} levelId={level} profile={lowEnd} />);
    await layout3d();
    expect(screen.getByTestId('plan-3d-simpler-on')).toBeTruthy();
    // The fixture has windows and doors, so the simpler view (solid walls only) draws fewer faces.
    expect(facesDrawn()).toBeLessThan(fullCount);
    // Every wall face is still there, drawn together as line drawings and not as a shape each.
    const walls = planOrbitFaces(
      planOrbitModel(scene, level, { reduced: true }),
      PLAN_ORBIT_DEFAULT,
    ).filter((f) => !f.floor).length;
    // Icons are paths too: only the drawing's own are counted.
    const drawings = screen
      .UNSAFE_queryAllByType(Path)
      .map((n) => n.props as { d: string; testID?: string })
      .filter((x) => x.testID === 'plan-3d-outlines')
      .map((x) => x.d);
    expect(drawings.join('').split('M').length - 1).toBe(walls);
    expect(drawings.length).toBeLessThan(walls / 4);
    await press(screen.getByTestId('plan-3d-detail'));
    expect(screen.queryByTestId('plan-3d-simpler-on')).toBeNull();
  });

  it('a plan over the face cap says so instead of drawing (DS-041, unchanged)', () => {
    // The DS-041 large fixture: 400 walls, over the cap in full detail.
    const many = gridPlan(400);
    show(<PlanIso plan={many} levelId={many.levels[0]!.id} profile={recent} />);
    expect(screen.getByText(PLAN_APP.tooLarge)).toBeTruthy();
    expect(screen.queryByTestId('plan-iso')).toBeNull();
  });

  it('slow frames during a drag switch a phone that looked fine to the simpler view', async () => {
    show(<PlanIso plan={scene} levelId={level} profile={recent} />);
    await layout3d();
    let t = 1_000;
    const now = jest.spyOn(Date, 'now').mockImplementation(() => (t += 90));
    try {
      await act(async () => {
        const events: object[] = [{ state: State.BEGAN, translationX: 0, translationY: 0 }];
        for (let i = 1; i <= 16; i += 1)
          events.push({ state: State.ACTIVE, translationX: i * 5, translationY: 0 });
        events.push({ state: State.END, translationX: 80, translationY: 0 });
        fireGestureHandler(getByGestureTestId('plan-3d-orbit'), events);
        await Promise.resolve();
      });
    } finally {
      now.mockRestore();
    }
    expect(screen.getByTestId('plan-3d-simpler-on')).toBeTruthy();
  });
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

  it('a ready revision whose file is gone says so', async () => {
    const only = issue(ISSUE_A, 'A', homeDetail(scene).current_version, { files: [] });
    serve({
      extra: {
        [`GET /plans/${PLAN_ID}/issues`]: ok({ items: [only] }),
        [`GET /plans/${PLAN_ID}/issues/${ISSUE_A}`]: ok(only),
      },
    });
    show(<DrawingsScreen planId={PLAN_ID} />);
    await flush();
    expect(screen.getByTestId('drawing-file-gone')).toBeTruthy();
    expect(screen.queryByTestId('drawing-open-issued')).toBeNull();
  });

  it('no issues yet says how to make one', async () => {
    serve({ extra: { [`GET /plans/${PLAN_ID}/issues`]: ok({ items: [] }) } });
    show(<DrawingsScreen planId={PLAN_ID} />);
    await flush();
    expect(screen.getByTestId('drawings-empty')).toBeTruthy();
    expect(screen.queryByTestId('drawings-out-of-date')).toBeNull();
  });
});

describe('067: issuing drawings from the phone (P2.13)', () => {
  jest.setTimeout(240_000);
  beforeEach(() => {
    mockCalls.length = 0;
  });

  it('the owner issues a set: one POST /plans/:id/issues with the web schedules', async () => {
    const current = homeDetail(scene).current_version;
    const made = issue(ISSUE_B, 'B', current, { render_status: 'queued', paper: 'A4' });
    let listed: unknown[] = [issue(ISSUE_A, 'A', current)];
    serve({
      extra: {
        [`GET /plans/${PLAN_ID}/issues`]: () => ({ status: 200, body: { items: listed } }),
        [`GET /plans/${PLAN_ID}/issues/${ISSUE_A}`]: ok(issue(ISSUE_A, 'A', current)),
        [`GET /plans/${PLAN_ID}/issues/${ISSUE_B}`]: ok(made),
        [`POST /plans/${PLAN_ID}/issues`]: () => {
          listed = [...listed, made];
          return { status: 201, body: made };
        },
      },
    });
    show(<DrawingsScreen planId={PLAN_ID} />);
    await flush();
    await press(screen.getByTestId('drawings-issue'));
    expect(screen.getByTestId('issue-sheet')).toBeTruthy();
    expect(mockCalls.some((c) => c.method === 'POST')).toBe(false);
    await press(screen.getByRole('radio', { name: 'A4' }));
    fireEvent.changeText(screen.getByTestId('issue-note'), '  For the site meeting ');
    const timers = jest.spyOn(global, 'setTimeout');
    await press(screen.getByTestId('issue-send'));
    await flush();
    const posts = mockCalls.filter((c) => c.method === 'POST');
    expect(posts).toEqual([
      {
        method: 'POST',
        path: `/plans/${PLAN_ID}/issues`,
        body: {
          purpose: 'client_approval',
          paper: 'A4',
          schedules: { doors: true, windows: true, furniture: true, materials: true },
          note: 'For the site meeting',
        },
      },
    ]);
    expect(screen.queryByTestId('issue-sheet')).toBeNull();
    expect(screen.getByTestId('drawings-notice')).toHaveTextContent(PLAN_EDIT.issuedLine('B'));
    expect(screen.getByText('Revision B')).toBeTruthy();
    expect(screen.getByTestId('drawing-not-ready')).toBeTruthy();
    // Drawn: the line above the list says so too, not only the details.
    listed = [issue(ISSUE_A, 'A', current), { ...made, render_status: 'ready' }];
    const again = timers.mock.calls.filter(([, ms]) => ms === DRAWING_POLL_MS).at(-1)![0];
    timers.mockRestore();
    act(() => again());
    await flush();
    expect(screen.getByTestId('drawings-notice')).toHaveTextContent(PLAN_EDIT.issuedReady('B'));
  });

  it('"For construction" before a professional review is refused in words', async () => {
    serve({
      extra: {
        [`GET /plans/${PLAN_ID}/issues`]: ok({ items: [] }),
        [`POST /plans/${PLAN_ID}/issues`]: apiError(422, 'ISSUE_PURPOSE_NOT_ALLOWED'),
      },
    });
    show(<DrawingsScreen planId={PLAN_ID} />);
    await flush();
    expect(screen.getByTestId('drawings-empty')).toHaveTextContent(PLAN_EDIT.noIssuesOwner);
    await press(screen.getByTestId('drawings-issue'));
    await press(screen.getByRole('radio', { name: 'For construction' }));
    await press(screen.getByTestId('issue-send'));
    await flush();
    expect(mockCalls.find((c) => c.method === 'POST')?.body).toMatchObject({
      purpose: 'construction',
      paper: 'A3',
    });
    expect(screen.getByText(PLAN_EDIT.issueConstruction)).toBeTruthy();
    expect(screen.getByTestId('issue-sheet')).toBeTruthy();
  });

  it('an editor sees the issues but no issue action (the server requires the owner)', async () => {
    serve({
      detail: { ...homeDetail(scene), my_role: 'editor' },
      extra: { [`GET /plans/${PLAN_ID}/issues`]: ok({ items: [] }) },
    });
    show(<DrawingsScreen planId={PLAN_ID} />);
    await flush();
    expect(screen.queryByTestId('drawings-issue')).toBeNull();
    expect(screen.getByTestId('drawings-empty')).toHaveTextContent(PLAN_EDIT.noIssues);
  });

  it('the owner draws a failed issue again with POST .../retry', async () => {
    const current = homeDetail(scene).current_version;
    const failed = issue(ISSUE_A, 'A', current, { render_status: 'failed' });
    let listed: unknown[] = [failed];
    serve({
      extra: {
        [`GET /plans/${PLAN_ID}/issues`]: () => ({ status: 200, body: { items: listed } }),
        [`GET /plans/${PLAN_ID}/issues/${ISSUE_A}`]: ok(failed),
        [`POST /plans/${PLAN_ID}/issues/${ISSUE_A}/retry`]: () => {
          listed = [{ ...failed, render_status: 'queued' }];
          return { status: 200, body: listed[0] };
        },
      },
    });
    show(<DrawingsScreen planId={PLAN_ID} />);
    await flush();
    await press(screen.getByTestId('drawing-retry'));
    await flush();
    expect(mockCalls.filter((c) => c.method === 'POST').map((c) => c.path)).toEqual([
      `/plans/${PLAN_ID}/issues/${ISSUE_A}/retry`,
    ]);
    expect(screen.queryByTestId('drawing-retry')).toBeNull();
    expect(screen.getByTestId('drawing-not-ready')).toHaveTextContent(
      new RegExp(`^${PLAN_EDIT.render.queued}\\.`),
    );
  });

  it('issuesDrawing is true only while an issue is queued or being prepared', () => {
    const c = homeDetail(scene).current_version;
    expect(issuesDrawing([issue(ISSUE_A, 'A', c) as DrawingIssue])).toBe(false);
    expect(
      issuesDrawing([issue(ISSUE_A, 'A', c, { render_status: 'preparing' }) as DrawingIssue]),
    ).toBe(true);
    expect(
      issuesDrawing([issue(ISSUE_A, 'A', c, { render_status: 'failed' }) as DrawingIssue]),
    ).toBe(false);
  });
});

describe('068: the estimate by room and by material', () => {
  jest.setTimeout(240_000);

  it('room chips pick a room and show its quantities with where they came from', async () => {
    show(<PlanEstimate version={3} plan={scene} rates={{ state: 'off' }} />);
    await flush(5);
    await press(screen.getByRole('tab', { name: 'By room' }));
    expect(screen.getByTestId('estimate-by-room')).toBeTruthy();
    await press(screen.getByTestId(`estimate-room-${KITCHEN}`));
    expect(screen.getAllByText('Source: Plan version 3').length).toBeGreaterThan(0);
    await press(screen.getByRole('tab', { name: 'By material' }));
    expect(screen.getByTestId('estimate-by-material')).toBeTruthy();
    // No rupee figure appears in these views.
    expect(screen.queryByText(/₹|Rs\b/)).toBeNull();
  });
});

describe('066 Replace: furniture on the phone (P2.13, behind plan_app_furniture)', () => {
  jest.setTimeout(240_000);
  const withSofa = applyPlanCommands(scene, [
    { type: 'add_furniture', key: 'sofa_3seat', room_id: LIVING },
  ]);
  const SOFA = withSofa.furniture[0]!.id;
  const VARIANT = '00000000-0000-4000-8000-0000000000b1';
  const PRODUCT = '00000000-0000-4000-8000-0000000000c1';
  const product = {
    id: PRODUCT,
    maker: 'Test Maker',
    maker_slug: 'test-maker',
    name: 'Compact sofa',
    slug: 'compact-sofa',
    category: 'sofa',
    styles: [],
    demo: false,
    variants: [
      {
        id: VARIANT,
        code: 'CS-2',
        label: 'Two seat',
        width_mm: 1_500,
        depth_mm: 850,
        height_mm: 800,
        front_access: 'seat',
        size_provenance: 'manufacturer_confirmed',
        legacy_library_id: null,
        finishes: [],
      },
    ],
  };
  const flags = (on: Record<string, boolean>) =>
    ok({
      flags: Object.fromEntries(
        Object.entries(on).map(([k, v]) => [k, { state: v ? 'on' : 'off', missing: [] }]),
      ),
    });
  beforeEach(() => {
    mockCalls.length = 0;
    mockUrls.length = 0;
    resetFeatures();
  });
  afterEach(() => resetFeatures());

  it('the engine replace: remove then add with the same id, near the old piece', () => {
    const f = withSofa.furniture[0]!;
    const opts = replaceOptions(f, []);
    expect(opts.every((o) => o.kind === 'generic' && o.item.category === 'sofa')).toBe(true);
    expect(opts.some((o) => o.key === 'generic:sofa_3seat')).toBe(false);
    expect(replaceOptions(f, [], 'two').map((o) => o.key)).toEqual(['generic:sofa_2seat']);
    const two = opts.find((o) => o.key === 'generic:sofa_2seat')!;
    const at = replaceFit(withSofa, f, LIVING, two);
    if (!at.ok) throw new Error(at.message);
    const cmds = replaceCommands(f, LIVING, two, at);
    expect(cmds.map((c) => c.type)).toEqual(['remove_furniture', 'add_furniture']);
    const next = applyPlanCommands(withSofa, cmds);
    expect(next.furniture).toHaveLength(1);
    expect(next.furniture[0]).toMatchObject({
      id: SOFA,
      item: { kind: 'generic', ref: 'sofa_2seat' },
    });
  });

  it('switch off: no furniture drawn or listed (P4.1 unchanged)', async () => {
    serve({
      detail: homeDetail(withSofa),
      extra: { [`GET /app/features`]: flags({ plan_app_furniture: false }) },
    });
    await openEditor();
    expect(screen.queryByTestId(`plan-piece-${SOFA}`)).toBeNull();
    await press(screen.getByTestId(`plan-room-${LIVING}`));
    expect(screen.queryByTestId('plan-edit-furniture')).toBeNull();
  });

  it('replace a sofa with a verified product: one undo step, saved with the one PUT', async () => {
    serve({
      detail: homeDetail(withSofa),
      extra: {
        [`GET /app/features`]: flags({ plan_app_furniture: true, catalogue: true }),
        [`GET /catalogue/products`]: ok({ data: [product], page: 1, total: 1 }),
        [`PUT /plans/${PLAN_ID}`]: (b) => ok(nextDetail((b as SavePlan).scene as PlanScene))(),
      },
    });
    await openEditor();
    await flush();
    await press(screen.getByTestId(`plan-piece-${SOFA}`));
    expect(screen.getByTestId(`plan-edit-piece-${SOFA}`)).toBeTruthy();
    await press(screen.getByTestId(`plan-edit-replace-${SOFA}`));
    await flush();
    expect(
      mockUrls.some((u) => u.includes('/catalogue/products?category=sofa&verified=true')),
    ).toBe(true);
    expect(screen.getByTestId('replace-sheet')).toBeTruthy();
    await press(screen.getByTestId(`replace-option-catalogue:${VARIANT}`));
    await press(screen.getByTestId('replace-check'));
    expect(screen.getByTestId('replace-fit')).toHaveTextContent(PLAN_EDIT.fitsLine('Living room'));
    await press(screen.getByTestId('replace-apply'));
    expect(screen.queryByTestId('replace-sheet')).toBeNull();
    await press(screen.getByTestId('plan-edit-save'));
    await flush();
    const after = saved().scene as PlanScene;
    expect(after.furniture).toHaveLength(1);
    expect(after.furniture[0]).toMatchObject({
      id: SOFA,
      item: { kind: 'catalogue', ref: PRODUCT, variant_ref: VARIANT },
    });
  });

  it('a locked piece offers no Replace', async () => {
    const locked = applyPlanCommands(withSofa, [
      { type: 'set_furniture_lock', id: SOFA, locked: true },
    ]);
    serve({
      detail: homeDetail(locked),
      extra: { [`GET /app/features`]: flags({ plan_app_furniture: true }) },
    });
    await openEditor();
    await flush();
    await press(screen.getByTestId(`plan-room-${LIVING}`));
    expect(screen.getByTestId(`plan-edit-piece-${SOFA}`)).toBeTruthy();
    expect(screen.queryByTestId(`plan-edit-replace-${SOFA}`)).toBeNull();
    expect(screen.getByText(PLAN_EDIT.pieceLocked)).toBeTruthy();
  });
});

describe('AHS-P08.3: the piece sheet (select, nudge, turn, size, duplicate, delete)', () => {
  jest.setTimeout(240_000);
  const withSofa = applyPlanCommands(scene, [
    { type: 'add_furniture', key: 'sofa_3seat', room_id: LIVING },
  ]);
  const SOFA = withSofa.furniture[0]!.id;
  const flags = (on: Record<string, boolean>) =>
    ok({
      flags: Object.fromEntries(
        Object.entries(on).map(([k, v]) => [k, { state: v ? 'on' : 'off', missing: [] }]),
      ),
    });
  const open = async (p: PlanScene = withSofa) => {
    serve({
      detail: homeDetail(p),
      extra: {
        [`GET /app/features`]: flags({ plan_app_furniture: true }),
        [`PUT /plans/${PLAN_ID}`]: (b) => ok(nextDetail((b as SavePlan).scene as PlanScene))(),
      },
    });
    await openEditor();
    await flush();
    await press(screen.getByTestId(`plan-piece-${SOFA}`));
  };
  /** Type, then submit in a later step: the field reads its text on the render after typing. */
  const typeSize = async (el: Parameters<typeof fireEvent.press>[0], text: string) => {
    await act(async () => {
      fireEvent.changeText(el, text);
      await Promise.resolve();
    });
    await act(async () => {
      fireEvent(el, 'submitEditing');
      await Promise.resolve();
    });
  };
  const saveNow = async () => {
    await press(screen.getByTestId('plan-edit-save'));
    await flush();
    return saved().scene as PlanScene;
  };
  beforeEach(() => {
    mockCalls.length = 0;
    mockUrls.length = 0;
    resetFeatures();
    jest.mocked(Haptics.notificationAsync).mockClear();
  });
  afterEach(() => resetFeatures());

  it('a tap selects the piece: name, size and the actions, nothing sent', async () => {
    await open();
    expect(screen.getByTestId('piece-sheet-name')).toHaveTextContent(
      withSofa.furniture[0]!.item.label,
    );
    expect(screen.getByTestId('piece-sheet-size')).toBeTruthy();
    expect(screen.getByTestId('piece-nudge-up')).toBeTruthy();
    expect(screen.getByTestId('piece-turn')).toBeTruthy();
    expect(screen.getByTestId('piece-lock')).toBeTruthy();
    // A chosen piece has the plan to itself: no room handle sits on top of it.
    expect(screen.queryByTestId('plan-handle-room')).toBeNull();
    // Nothing sends the person to a laptop or a web address.
    expect(screen.queryByText(/laptop|https?:/)).toBeNull();
    expect(mockCalls.some((c) => c.method !== 'GET')).toBe(false);
  });

  it('the room list is the way in without the drawing', async () => {
    serve({
      detail: homeDetail(withSofa),
      extra: { [`GET /app/features`]: flags({ plan_app_furniture: true }) },
    });
    await openEditor();
    await flush();
    await press(screen.getByTestId(`plan-room-${LIVING}`));
    await press(screen.getByTestId(`plan-edit-piece-edit-${SOFA}`));
    expect(screen.getByTestId('piece-sheet')).toBeTruthy();
  });

  /** The first arrow the engine accepts for the sofa (it stands against a wall). */
  const freeArrow = () => {
    const f = withSofa.furniture[0]!;
    const arrows = [
      ['right', 50, 0],
      ['left', -50, 0],
      ['down', 0, 50],
      ['up', 0, -50],
    ] as const;
    for (const [dir, dx, dy] of arrows) {
      try {
        const next = applyPlanCommands(withSofa, [
          { type: 'move_furniture', id: f.id, by: { dx_mm: dx, dy_mm: dy } },
        ]);
        if (
          next !== withSofa &&
          next.furniture[0]!.x_mm + next.furniture[0]!.y_mm !== f.x_mm + f.y_mm
        )
          return { dir, dx, dy };
      } catch {
        // refused: try the next arrow
      }
    }
    throw new Error('no free arrow in the fixture');
  };

  it('an arrow moves the piece 50 mm: one move_furniture step, saved with the one PUT', async () => {
    await open();
    const { dir, dx, dy } = freeArrow();
    await press(screen.getByTestId(`piece-nudge-${dir}`));
    expect(mockCalls.some((c) => c.method !== 'GET')).toBe(false);
    expect(screen.getByTestId('plan-edit-unsaved').props.children).toBe('1 change not saved yet');
    const after = await saveNow();
    expect(after).toEqual(
      applyPlanCommands(withSofa, [
        { type: 'move_furniture', id: SOFA, by: { dx_mm: dx, dy_mm: dy } },
      ]),
    );
    expect(saved().base_version).toBe(homeDetail(withSofa).current_version);
  });

  it('Turn 90 is the next quarter turn', async () => {
    await open();
    await press(screen.getByTestId('piece-turn'));
    const after = await saveNow();
    expect(after).toEqual(
      applyPlanCommands(withSofa, [
        {
          type: 'rotate_furniture',
          id: SOFA,
          rotation_deg: ((withSofa.furniture[0]!.rotation_deg + 90) % 360) as 0 | 90 | 180 | 270,
        },
      ]),
    );
  });

  it('Size: typed width and depth are one resize; a number out of range shows the range', async () => {
    await open();
    const w = screen.getByTestId('piece-size-width');
    await typeSize(w, '50');
    expect(screen.getByText(/Enter a size from/)).toBeTruthy();
    expect(screen.queryByTestId('plan-edit-unsaved')).toBeNull();
    await typeSize(w, '1500');
    const after = await saveNow();
    expect(after).toEqual(
      applyPlanCommands(withSofa, [
        {
          type: 'resize_furniture',
          id: SOFA,
          width_mm: 1500,
          depth_mm: withSofa.furniture[0]!.size.depth_mm,
        },
      ]),
    );
  });

  it('a catalogue size reads "Catalogue size" with no field', async () => {
    const listed: PlanScene = {
      ...withSofa,
      furniture: withSofa.furniture.map((f) => ({
        ...f,
        size: { ...f.size, source: 'catalogue_listed' as const },
      })),
    };
    await open(listed);
    expect(screen.getByTestId('piece-size-fixed')).toHaveTextContent(
      new RegExp(PLAN_EDIT.catalogueSize),
    );
    expect(screen.queryByTestId('piece-size-width')).toBeNull();
  });

  it("Replace is on the piece's own card and opens the sheet", async () => {
    await open();
    await press(screen.getByTestId('piece-replace'));
    expect(
      screen.getByText(PLAN_EDIT.replaceTitle(withSofa.furniture[0]!.item.label)),
    ).toBeTruthy();
  });

  it('Duplicate adds a copy with a new id; Delete removes the piece and closes the sheet', async () => {
    await open();
    await press(screen.getByTestId('piece-duplicate'));
    expect(screen.getByText(PLAN_EDIT.duplicated(withSofa.furniture[0]!.item.label))).toBeTruthy();
    await press(screen.getByTestId('piece-delete'));
    expect(screen.queryByTestId('piece-sheet')).toBeNull();
    const after = await saveNow();
    // One copy added, the original removed: one piece left, with a new id.
    expect(after.furniture).toHaveLength(1);
    expect(after.furniture[0]!.id).not.toBe(SOFA);
    expect(after.furniture[0]!.item.ref).toBe(withSofa.furniture[0]!.item.ref);
  });

  it('Delete is one undo step', async () => {
    await open();
    await press(screen.getByTestId('piece-delete'));
    await press(screen.getByTestId('plan-edit-undo'));
    expect(screen.queryByTestId('plan-edit-unsaved')).toBeNull();
  });

  it('a locked piece says Locked and shows only Unlock, which brings the actions back', async () => {
    const locked = applyPlanCommands(withSofa, [
      { type: 'set_furniture_lock', id: SOFA, locked: true },
    ]);
    await open(locked);
    expect(screen.getByTestId('piece-sheet-locked')).toHaveTextContent(
      new RegExp(`^${PLAN_EDIT.lockedBadge}\\. `),
    );
    expect(screen.queryByTestId('piece-nudge-up')).toBeNull();
    expect(screen.queryByTestId('piece-turn')).toBeNull();
    expect(screen.queryByTestId('piece-delete')).toBeNull();
    await press(screen.getByTestId('piece-lock'));
    expect(screen.queryByTestId('piece-sheet-locked')).toBeNull();
    expect(screen.getByTestId('piece-turn')).toBeTruthy();
    expect((await saveNow()).furniture[0]!.locked).toBe(false);
  });

  it('Lock is one saved step', async () => {
    await open();
    await press(screen.getByTestId('piece-lock'));
    expect(screen.getByTestId('piece-sheet-locked')).toBeTruthy();
    expect((await saveNow()).furniture[0]!.locked).toBe(true);
  });

  it('a refused edit says why in words and buzzes once; the words come first', async () => {
    await open();
    const w = screen.getByTestId('piece-size-width');
    const d = screen.getByTestId('piece-size-depth');
    // The biggest size the range allows does not fit this room: the engine's own refusal.
    await typeSize(w, '6000');
    await typeSize(d, '6000');
    expect(Haptics.notificationAsync).toHaveBeenCalledWith('warning');
    expect(screen.queryByTestId('plan-edit-unsaved')).toBeNull();
  });
});

describe('furnish a room and add a piece on the phone', () => {
  jest.setTimeout(240_000);
  const BED = roomId(scene, 'Bedroom 1');
  const openRoom = async (canFurnish = true) => {
    serve({
      extra: {
        [`GET /app/features`]: ok({
          flags: { plan_app_furniture: { state: canFurnish ? 'on' : 'off', missing: [] } },
        }),
        [`PUT /plans/${PLAN_ID}`]: (b) => ok(nextDetail((b as SavePlan).scene as PlanScene))(),
      },
    });
    await openEditor();
    await flush();
    await press(screen.getByTestId(`plan-room-${BED}`));
  };
  beforeEach(() => {
    mockCalls.length = 0;
    mockUrls.length = 0;
    resetFeatures();
  });
  afterEach(() => resetFeatures());

  it('Furnish this room adds the set in one undo step, says what it added, and Save keeps it', async () => {
    await openRoom();
    await press(screen.getByTestId('plan-edit-furnish'));
    expect(screen.getByText(/^Added .*bed.* Save to keep it\.$/i)).toBeTruthy();
    expect(mockCalls.some((c) => c.method !== 'GET')).toBe(false);
    await press(screen.getByTestId('plan-edit-undo'));
    expect(screen.queryByTestId('plan-edit-unsaved')).toBeNull();
    await press(screen.getByTestId('plan-edit-redo'));
    await press(screen.getByTestId('plan-edit-save'));
    await flush();
    const after = saved().scene as PlanScene;
    expect(after.furniture.length).toBeGreaterThan(1);
  });

  it('Add a piece: search, one tap, and the new piece is chosen', async () => {
    await openRoom();
    await press(screen.getByTestId('plan-edit-add-piece'));
    await act(async () => {
      fireEvent.changeText(screen.getByLabelText(PLAN_EDIT.searchLibrary), 'study');
      await Promise.resolve();
    });
    expect(screen.queryByTestId('add-piece-bed_king')).toBeNull();
    await press(screen.getByTestId('add-piece-study_table'));
    expect(screen.getByTestId('piece-sheet-name')).toHaveTextContent('Study table');
    await press(screen.getByTestId('plan-edit-save'));
    await flush();
    expect((saved().scene as PlanScene).furniture.map((f) => f.item.ref)).toEqual(['study_table']);
  });

  it('offers neither while furniture on the phone is off', async () => {
    await openRoom(false);
    expect(screen.queryByTestId('plan-edit-furnish')).toBeNull();
    expect(screen.queryByTestId('plan-edit-add-piece')).toBeNull();
  });
});

/**
 * PS-02 (FR-1, FR-3, FR-5): a plan traced over a picture never scaled. `mvx_plan_scale_gate` on:
 * no size anywhere, "Not scaled yet" and the scale set from one measured wall. Off: as before.
 */
describe('PS-02: the scale of a traced plan', () => {
  jest.setTimeout(240_000);
  const PICTURE = {
    file_name: 'plan.png',
    width_px: 1_000,
    height_px: 800,
    mm_per_px: 10,
    calibrated: false,
    opacity: 0.5,
  };
  const corners = [
    { x: 0, y: 0 },
    { x: 4_000, y: 0 },
    { x: 4_000, y: 3_000 },
    { x: 0, y: 3_000 },
  ];
  const traced = applyPlanCommands(createBlankPlan('Traced'), [
    { type: 'set_underlay', underlay: PICTURE },
    ...corners.map((a, i): PlanCommand => ({
      type: 'add_wall',
      a,
      b: corners[(i + 1) % 4]!,
      source: 'ai_estimate',
    })),
  ]);
  const TOP = traced.walls[0]!.id;
  const gate = (state: 'on' | 'off') =>
    ok({ flags: { mvx_plan_scale_gate: { state, missing: [] } } });
  const open = async (state: 'on' | 'off', plan = traced) => {
    resetFeatures();
    serve({
      detail: homeDetail(plan),
      extra: {
        [`GET /app/features`]: gate(state),
        [`PUT /plans/${PLAN_ID}`]: (b) => ok(nextDetail((b as SavePlan).scene as PlanScene))(),
      },
    });
    await openEditor();
    await flush();
  };
  beforeEach(() => {
    mockCalls.length = 0;
  });
  afterEach(() => resetFeatures());

  it('switch off: no scale panel, sizes as before', async () => {
    await open('off');
    expect(screen.queryByTestId('plan-scale')).toBeNull();
    await press(screen.getByTestId(`plan-wall-${TOP}`));
    expect(
      within(screen.getByTestId('plan-edit-status')).queryByText(PLAN_APP.notScaled),
    ).toBeNull();
  });

  it('puts the bottom buttons away while a length is typed, so they never cover it', async () => {
    const heard: Record<string, (() => void)[]> = {};
    const add = jest.spyOn(Keyboard, 'addListener').mockImplementation((name, fn) => {
      (heard[name] ??= []).push(fn as () => void);
      return { remove: () => undefined } as ReturnType<typeof Keyboard.addListener>;
    });
    await open('on');
    expect(screen.getByTestId('plan-edit-save')).toBeTruthy();
    act(() => heard.keyboardDidShow?.forEach((fn) => fn()));
    expect(screen.queryByTestId('plan-edit-save')).toBeNull();
    act(() => heard.keyboardDidHide?.forEach((fn) => fn()));
    expect(screen.getByTestId('plan-edit-save')).toBeTruthy();
    add.mockRestore();
  });

  it('picks a wall, says what was picked and typed, sets the scale, undoes and saves', async () => {
    await open('on');
    expect(screen.getByLabelText(PLAN_SCALE.a11yNotSet)).toBeTruthy();
    await press(screen.getByTestId('plan-scale-open'));
    expect(screen.getByText(PLAN_SCALE.pickWall)).toBeTruthy();
    await press(screen.getByTestId(`plan-wall-${TOP}`));
    expect(screen.getByText(PLAN_SCALE.picked('400'))).toBeTruthy();
    await press(screen.getByTestId('plan-scale-unit-mm'));

    // Each refusal in words, and nothing changes.
    await press(screen.getByTestId('plan-scale-set'));
    expect(screen.getByText(PLAN_SCALE.typeLength)).toBeTruthy();
    const field = screen.getByTestId('plan-scale-length');
    await act(async () => {
      fireEvent.changeText(field, '50');
      await Promise.resolve();
    });
    await press(screen.getByTestId('plan-scale-set'));
    expect(screen.getByText(PLAN_SCALE.outOfRange)).toBeTruthy();
    expect(screen.getByTestId('plan-edit-saved')).toBeTruthy();

    await act(async () => {
      fireEvent.changeText(field, '3000');
      await Promise.resolve();
    });
    expect(screen.getByText('You picked 400 px, you typed 3,000 mm.')).toBeTruthy();
    await press(screen.getByTestId('plan-scale-set'));
    expect(screen.queryByTestId('plan-scale')).toBeNull();
    expect(screen.queryByText(PLAN_SCALE.below)).toBeNull();
    expect(screen.getByText(PLAN_SCALE.done)).toBeTruthy();
    // FR-3: the row stays, in the website's words.
    expect(screen.getByText('Scale set from a length you typed')).toBeTruthy();
    expect(screen.getByLabelText(PLAN_SCALE.a11ySet)).toBeTruthy();

    await press(screen.getByTestId('plan-edit-undo'));
    expect(screen.getByTestId('plan-scale')).toBeTruthy();
    // The panel sits under the drawing, so a line above it says so.
    expect(screen.getByText(PLAN_SCALE.below)).toBeTruthy();
    expect(screen.queryByTestId('plan-scale-set-row')).toBeNull();
    await press(screen.getByTestId('plan-edit-redo'));
    await press(screen.getByTestId('plan-edit-save'));
    await flush();
    const sent = saved().scene as PlanScene;
    expect(sent.levels[0]!.underlay!.calibrated).toBe(true);
    // Measured inside the room: the drawn wall is longer by its two half joins.
    expect(Math.round(wallLengths(sent, TOP)!.inside_face)).toBe(3_000);
    expect(sent.walls.every((w) => w.length.source === 'calibrated')).toBe(true);
  });

  it('sets the scale between two corners, from the plan or the list, with no drag', async () => {
    await open('on');
    await press(screen.getByTestId('plan-scale-open'));
    await press(screen.getByTestId('plan-scale-way-corners'));
    expect(screen.getByText(PLAN_SCALE.pickRoom)).toBeTruthy();
    await press(screen.getByTestId(/^plan-edit-pick-/));
    expect(screen.getByText(PLAN_SCALE.pickCorners)).toBeTruthy();
    // Each corner is on the plan, numbered, and in the list by its number and place.
    const at = (down: 'top' | 'bottom', across: 'left' | 'right') => {
      const name = new RegExp(`^Corner \\d, ${down} ${across}$`);
      const row = screen.getAllByLabelText(name).map((e) => String(e.props.testID));
      return row.find((id) => id.startsWith('plan-scale-corner-'))!;
    };
    const [from, to] = [at('top', 'left'), at('bottom', 'right')];
    const n = (id: string) => Number(id.split('-').at(-1));
    await press(screen.getByTestId(`plan-pin-${n(from) - 1}`));
    expect(screen.getByTestId(from).props.accessibilityState).toEqual({ selected: true });
    expect(screen.getByText(PLAN_SCALE.pickSecond)).toBeTruthy();
    // A tap that lands on a wall or the floor beside a corner loses nothing.
    await press(screen.getByTestId(`plan-wall-${TOP}`));
    await press(screen.getByTestId(to));
    expect(screen.getByText(PLAN_SCALE.pickedCorners(n(from), n(to), '500'))).toBeTruthy();
    expect(screen.queryByTestId('plan-handle-room')).toBeNull();

    await press(screen.getByTestId('plan-scale-centre_line'));
    await press(screen.getByTestId('plan-scale-unit-m'));
    await act(async () => {
      fireEvent.changeText(screen.getByTestId('plan-scale-length'), '4');
      await Promise.resolve();
    });
    expect(screen.getByText('You picked 500 px, you typed 4,000 mm.')).toBeTruthy();
    // The keyboard covers the button, so its own Done key sets the scale too.
    await act(async () => {
      fireEvent(screen.getByTestId('plan-scale-length'), 'submitEditing');
      await Promise.resolve();
    });
    expect(screen.getByTestId('plan-scale-set-row')).toBeTruthy();
    expect(screen.queryByTestId(/^plan-pin-/)).toBeNull();
    await press(screen.getByTestId('plan-edit-save'));
    await flush();
    // 5,000 across the drawing is 4,000 in the room: every side is four fifths as long.
    const sent = saved().scene as PlanScene;
    expect(Math.round(wallLengths(sent, TOP)!.centre_line)).toBe(3_200);
    expect(sent.levels[0]!.underlay!.calibrated).toBe(true);
  });

  it('a plan with no picture has no scale row', async () => {
    await open('on', homePlan());
    expect(screen.queryByTestId('plan-scale')).toBeNull();
    expect(screen.queryByTestId('plan-scale-set-row')).toBeNull();
  });

  it('says what to do when the picture or the walls are missing', async () => {
    await open('on', applyPlanCommand(traced, { type: 'set_underlay', underlay: null }));
    expect(screen.getByText(PLAN_SCALE.noPicture)).toBeTruthy();
    expect(screen.queryByTestId('plan-scale-open')).toBeNull();
    screen.unmount();
    await open(
      'on',
      applyPlanCommand(createBlankPlan('Empty'), { type: 'set_underlay', underlay: PICTURE }),
    );
    expect(screen.getByText(PLAN_SCALE.noWalls)).toBeTruthy();
  });
});
