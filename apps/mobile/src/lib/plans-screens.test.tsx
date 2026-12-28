import { useState } from 'react';
import { act, fireEvent, screen, within } from '@testing-library/react-native';
import {
  OUTPUT_LEVEL_NOT_SCALED_LABEL,
  PLAN_NOT_CHECKED,
  type AppFeatures,
  type FeatureFlagId,
  type Me,
  type PlanDetail,
  type PlanRoomLink,
} from '@tatva/contracts';
import {
  analysePlan,
  areaText,
  CHECKS_SCREENING_LINE,
  feetInches,
  gridPlan,
  northBearingWords,
  outerExtents,
  planNorth,
} from '@tatva/design';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type * as ReactModule from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { State } from 'react-native-gesture-handler';
import { fireGestureHandler, getByGestureTestId } from 'react-native-gesture-handler/jest-utils';
import { Text as SvgText } from 'react-native-svg';
import type * as Zod from 'zod';
import AccountScreen from '@/app/(tabs)/account';
import PlansLayout from '@/app/plans/_layout';
import { PLAN_APP } from '@/components/plans/copy';
import { swingOf } from '@/components/plans/PlanView2D';
import { PlanListScreen, PlanViewerScreen } from '@/components/plans/PlanScreens';
import type * as ApiModule from '@/lib/api';
import { baseMe, emitConnection, show } from '@/lib/testing/fixtures';
import { OfflineBanner } from '@/components/States';
import { formatDay, formatTime } from './dates';
import { refreshFeatures, resetFeatures } from './features';
import { AT, homeDetail, homePlan, PLAN_ID, PROJECT_ID } from './plan-test-fixtures';
import { planUnits, roomRows } from './plan-view-model';
import PlanViewerRoute from '@/app/plans/[id]';
import { forgetPlans } from './plans';
import { nextFrame } from './testing/frame';

/**
 * BF-151 section 15 / DS-041 section 13: the phone's home plan screens. The list groups plans by
 * home project; the viewer has Plan, Rooms, 3D and Checks; rooms show provenance in words and open
 * a linked room design; 404, a newer scene, and offline with and without a plan in memory each say
 * so; the switch and sign-in gate the route group and the Account row; the phone only ever reads.
 */

type Opts = { method?: string; body?: unknown };
const mockRequest = jest.fn<Promise<unknown>, [string, Opts?]>();
jest.mock('@/lib/api', () => {
  const actual = jest.requireActual<typeof ApiModule>('@/lib/api');
  return { ...actual, api: { request: (path: string, opts?: Opts) => mockRequest(path, opts) } };
});
const { ApiError, NetworkError } = jest.requireActual<typeof ApiModule>('@/lib/api');
const mockTrack = jest.fn<void, unknown[]>();
jest.mock('@/lib/analytics', () => ({
  track: (...a: unknown[]) => mockTrack(...a),
  useScreenView: () => undefined,
}));
const mockPush = jest.fn<void, unknown[]>();
const mockDismissTo = jest.fn<void, unknown[]>();
const mockSegments = { current: ['plans'] as string[] };
const mockRedirect = jest.fn<void, unknown[]>();
let mockParams: Record<string, string> = {};
/** What the screen on show runs when it comes back into view. */
let mockFocused: () => void | (() => void) = () => undefined;
jest.mock('expo-router', () => {
  const React = jest.requireActual<typeof ReactModule>('react');
  return {
    router: {
      push: (...a: unknown[]) => mockPush(...a),
      replace: jest.fn(),
      back: jest.fn(),
      canGoBack: () => true,
      dismissTo: (...a: unknown[]) => mockDismissTo(...a),
    },
    Redirect: ({ href }: { href: string }) => {
      mockRedirect(href);
      return null;
    },
    Stack: () => React.createElement('Text', null, 'plans-stack'),
    useLocalSearchParams: () => mockParams,
    useSegments: () => mockSegments.current,
    useFocusEffect: (cb: () => void | (() => void)) => {
      mockFocused = cb;
      React.useEffect(cb, [cb]);
    },
  };
});
const mockAuth = {
  state: { kind: 'signed_in', me: null as unknown as Me } as
    { kind: 'signed_in'; me: Me } | { kind: 'signed_out' } | { kind: 'loading' },
  signIn: jest.fn(),
  forget: jest.fn(),
  signOut: jest.fn(),
  setMe: jest.fn(),
};
jest.mock('@/lib/app-status', () => ({
  AppStatusProvider: ({ children }: { children: unknown }) => children,
  useAppStatus: () => ({ state: { kind: 'loading' }, refresh: jest.fn() }),
}));
jest.mock('@/lib/auth', () => {
  const { z } = jest.requireActual<typeof Zod>('zod');
  return {
    AuthProvider: ({ children }: { children: unknown }) => children,
    useAuth: () => mockAuth,
    NoContent: z.undefined(),
  };
});

const flags = (on: FeatureFlagId[]): AppFeatures => ({
  flags: Object.fromEntries(on.map((id) => [id, { state: 'on', missing: [] }])),
});
const detail = homeDetail();
const ANOTHER = '00000000-0000-4000-8000-0000000b1512';
const DESIGN = '00000000-0000-4000-8000-0000000b1513';
const summary = (id: string, title: string, project: string | null, updated = AT) => ({
  id,
  title,
  current_version: 1,
  status: 'user_edited' as const,
  errors: 0,
  warnings: 0,
  updated_at: updated,
  project_id: project,
});
const link = (roomId: string): PlanRoomLink => ({
  id: '00000000-0000-4000-8000-0000000b1514',
  plan_id: PLAN_ID,
  plan_room_id: roomId,
  design_project_id: DESIGN,
  linked_plan_version: 1,
  linked_design_version: 1,
  reviewed_plan_version: 1,
  reviewed_design_version: 1,
  plan_changed: false,
  room_changed: false,
  created_at: AT,
});

type Routes = Record<string, () => Promise<unknown>>;
function serve(routes: Routes, features: FeatureFlagId[] = ['plan_app_viewer']) {
  mockRequest.mockImplementation((path: string) => {
    if (path === '/app/features') return Promise.resolve(flags(features));
    const r = routes[path];
    return r ? r() : new Promise(() => undefined);
  });
}
const flush = async () => {
  await act(async () => {
    for (let i = 0; i < 10; i += 1) await Promise.resolve();
  });
  // The drawing and the actions under it come a frame after the page.
  await nextFrame();
};

beforeEach(() => {
  mockRequest.mockReset();
  mockTrack.mockReset();
  mockPush.mockReset();
  mockDismissTo.mockReset();
  mockRedirect.mockReset();
  resetFeatures();
  forgetPlans();
  mockAuth.state = { kind: 'signed_in', me: baseMe };
  emitConnection(true, true);
});

afterEach(() => {
  // Every request the phone made was a read (DS-041 criterion: no PUT, POST or DELETE to /plans).
  for (const [path, opts] of mockRequest.mock.calls)
    expect({ path, method: opts?.method ?? 'GET' }).toEqual({ path, method: 'GET' });
});

describe('the list (DS-041 item 3)', () => {
  it('groups plans under their home projects, newest first', async () => {
    serve({
      '/home-projects?archived=false&limit=50': () =>
        Promise.resolve({
          items: [
            {
              id: PROJECT_ID,
              name: 'Gurugram house',
              archived: false,
              plan_count: 2,
              updated_at: AT,
              cover: null,
            },
          ],
          next_cursor: null,
        }),
      '/plans': () =>
        Promise.resolve({
          items: [
            summary(PLAN_ID, 'Our home', PROJECT_ID, '2026-11-10T08:00:00.000Z'),
            summary(ANOTHER, 'Second try', PROJECT_ID, '2026-11-15T08:00:00.000Z'),
            summary('00000000-0000-4000-8000-0000000b1515', 'Loose plan', null),
          ],
        }),
    });
    show(<PlanListScreen />);
    await flush();
    expect(screen.getByText('Your home plans')).toBeTruthy();
    expect(screen.getByText('Gurugram house')).toBeTruthy();
    expect(screen.getByText(PLAN_APP.otherPlans)).toBeTruthy();
    const titles = screen
      .getAllByText(/^(Our home|Second try|Loose plan)$/)
      .map((n) => n.props.children as string);
    expect(titles).toEqual(['Second try', 'Our home', 'Loose plan']);
    expect(screen.getAllByText(/^Changed by you, updated/).length).toBe(3);
    fireEvent.press(screen.getByText('Our home'));
    expect(mockPush).toHaveBeenCalledWith(`/plans/${PLAN_ID}?from=list`);
  });

  it('PS-05: a row says how far to trust its sizes, never "Measured layout" for an unscaled plan', async () => {
    serve({
      '/home-projects?archived=false&limit=50': () =>
        Promise.resolve({ items: [], next_cursor: null }),
      '/plans': () =>
        Promise.resolve({
          items: [
            { ...summary(PLAN_ID, 'Traced', null), scale_known: false },
            { ...summary(ANOTHER, 'Drawn', null), scale_known: true },
          ],
        }),
    });
    show(<PlanListScreen />);
    await flush();
    const row = (id: string) => within(screen.getByTestId(`plan-row-${id}`));
    expect(
      row(PLAN_ID).getByText(new RegExp(`^${OUTPUT_LEVEL_NOT_SCALED_LABEL}\\. Version`)),
    ).toBeTruthy();
    expect(row(PLAN_ID).queryByText(/Measured layout/)).toBeNull();
    expect(row(ANOTHER).getByText(/Measured layout\. Version/)).toBeTruthy();
    expect(screen.getByText(PLAN_NOT_CHECKED)).toBeTruthy();
  });

  it('says where to make a plan when there is none', async () => {
    serve({
      '/home-projects?archived=false&limit=50': () =>
        Promise.resolve({ items: [], next_cursor: null }),
      '/plans': () => Promise.resolve({ items: [] }),
    });
    show(<PlanListScreen />);
    await flush();
    expect(screen.getByTestId('plans-empty').props.children).toMatch(
      /^Your home plans appear here\. Make one on a laptop or tablet/,
    );
  });

  it('back from a saved plan, reads the list again, and keeps it when that fails', async () => {
    let version = 7;
    let down = false;
    serve({
      '/home-projects?archived=false&limit=50': () =>
        Promise.resolve({ items: [], next_cursor: null }),
      '/plans': () =>
        down
          ? Promise.reject(new Error('down'))
          : Promise.resolve({
              items: [
                {
                  ...summary(PLAN_ID, 'Our home', null),
                  current_version: version,
                  scale_known: true,
                },
              ],
            }),
    });
    show(<PlanListScreen />);
    await flush();
    const row = () => within(screen.getByTestId(`plan-row-${PLAN_ID}`));
    expect(row().getByText(/Version 7/)).toBeTruthy();
    version = 9;
    act(() => void mockFocused());
    await flush();
    expect(row().getByText(/Version 9/)).toBeTruthy();
    down = true;
    act(() => void mockFocused());
    await flush();
    expect(row().getByText(/Version 9/)).toBeTruthy();
    expect(screen.queryByText(PLAN_APP.listError)).toBeNull();
  });

  it('shows words while loading and a retry on error', async () => {
    serve({});
    const { unmount } = show(<PlanListScreen />);
    expect(screen.getByText(PLAN_APP.listLoading)).toBeTruthy();
    unmount();
    serve({ '/plans': () => Promise.reject(new Error('down')) });
    show(<PlanListScreen />);
    await flush();
    expect(screen.getByText(PLAN_APP.listError)).toBeTruthy();
  });
});

describe('the viewer (DS-041 items 5 to 13, BF-151 items 1 to 3, 10)', () => {
  const viewer = (routes: Routes = {}) =>
    serve({
      [`/plans/${PLAN_ID}`]: () => Promise.resolve(detail),
      [`/plans/${PLAN_ID}/room-links`]: () =>
        Promise.resolve({ items: [link(detail.scene.rooms[0]!.id)] }),
      ...routes,
    });

  it('follows a link to the estimate while the plan is already open', async () => {
    viewer();
    let follow: () => void = () => undefined;
    function Host() {
      const [linked, setLinked] = useState(false);
      follow = () => setLinked(true);
      return (
        <PlanViewerScreen
          id={PLAN_ID}
          start={linked ? { tab: 'estimate', by: 'room' } : undefined}
        />
      );
    }
    show(<Host />);
    await flush();
    expect(screen.getByTestId('plan-2d')).toBeTruthy();
    act(() => follow());
    await flush();
    expect(screen.queryByTestId('plan-2d')).toBeNull();
    expect(screen.getByRole('tab', { name: 'By room' }).props.accessibilityState).toMatchObject({
      selected: true,
    });
  });

  it('a pinch zooms the plan already drawn, one finger then moves it, and Fit puts it back', async () => {
    viewer();
    show(<PlanViewerScreen id={PLAN_ID} />);
    await flush();
    fireEvent(screen.getByTestId('plan-2d'), 'layout', {
      nativeEvent: { layout: { width: 360, height: 300, x: 0, y: 0 } },
    });
    const stage = () => {
      const style = screen.getByTestId('plan-2d-stage').props.style as { transform: object[] };
      return Object.assign({}, ...StyleSheet.flatten(style).transform) as { scale: number };
    };
    expect(stage()).toEqual({ scale: 1, translateX: 0, translateY: 0 });
    act(() =>
      fireGestureHandler(getByGestureTestId('plan-2d-pinch'), [
        { state: State.BEGAN, scale: 1 },
        { state: State.ACTIVE, scale: 1.5 },
        { state: State.ACTIVE, scale: 2 },
        { state: State.END, scale: 2 },
      ]),
    );
    expect(stage().scale).toBe(2);
    await flush(); // One finger may move the plan only once it is zoomed.
    act(() =>
      fireGestureHandler(getByGestureTestId('plan-2d-pan'), [
        { state: State.BEGAN, translationX: 0, translationY: 0 },
        { state: State.ACTIVE, translationX: 20, translationY: 10 },
        { state: State.ACTIVE, translationX: 40, translationY: 20 },
        { state: State.END, translationX: 40, translationY: 20 },
      ]),
    );
    expect(stage()).toEqual({ scale: 2, translateX: 40, translateY: 20 });
    fireEvent.press(screen.getByLabelText('Fit the whole plan on screen'));
    expect(stage()).toEqual({ scale: 1, translateX: 0, translateY: 0 });
  });

  it('PS-05: opens on the parts a blocker names, in the finding words, and can be put away', async () => {
    const room = detail.scene.rooms[1]!;
    const wall = detail.scene.walls[0]!;
    const finding = {
      rule_id: 'PL-X-01',
      severity: 'error' as const,
      basis: 'geometric' as const,
      message: 'Bedroom 1 needs a door.',
      element_ids: [room.id, wall.id],
      source: null,
    };
    viewer({
      [`/plans/${PLAN_ID}`]: () => Promise.resolve({ ...detail, findings: [finding] }),
    });
    show(<PlanViewerScreen id={PLAN_ID} start={{ tab: 'plan', show: [room.id, wall.id] }} />);
    await flush();
    expect(screen.getByText('Bedroom 1 needs a door.')).toBeTruthy();
    expect(screen.getByText('Marked on the plan below.')).toBeTruthy();
    fireEvent(screen.getByTestId('plan-2d'), 'layout', {
      nativeEvent: { layout: { width: 360, height: 300, x: 0, y: 0 } },
    });
    expect(screen.getByTestId(`plan-room-${room.id}`).props.strokeWidth).toBeTruthy();
    fireEvent.press(screen.getByRole('button', { name: 'Dismiss' }));
    expect(screen.queryByText('Bedroom 1 needs a door.')).toBeNull();
    expect(screen.getByTestId(`plan-room-${room.id}`).props.strokeWidth).toBeUndefined();
  });

  it('PS-05: two checks on one part: the banner says the one that was tapped', async () => {
    const room = detail.scene.rooms[1]!;
    const finding = (rule_id: string, message: string) => ({
      rule_id,
      severity: 'error' as const,
      basis: 'geometric' as const,
      message,
      element_ids: [room.id],
      source: null,
    });
    viewer({
      [`/plans/${PLAN_ID}`]: () =>
        Promise.resolve({
          ...detail,
          findings: [
            finding('PL-X-01', 'It needs a door.'),
            finding('PL-X-02', 'It is too small.'),
          ],
        }),
    });
    const at = (rule: string) => (
      <PlanViewerScreen id={PLAN_ID} start={{ tab: 'plan', show: [room.id], rule }} />
    );
    const second = show(at('PL-X-02'));
    await flush();
    expect(screen.getByText('It is too small.')).toBeTruthy();
    expect(screen.queryByText('It needs a door.')).toBeNull();
    second.unmount();
    // Raised only by the server's gate: no other check's words stand in for it.
    show(at('PL-GATE'));
    await flush();
    expect(screen.getByText(PLAN_APP.markedPlan)).toBeTruthy();
  });

  it('PS-05: a plan opened on a fault scrolls to its message and drawing; one opened plainly stays', async () => {
    const proto = View.prototype as { measureLayout: unknown };
    const real = proto.measureLayout;
    proto.measureLayout = (_to: unknown, done: (x: number, y: number) => void) => done(0, 900);
    const scrollTo = jest
      .spyOn(ScrollView.prototype, 'scrollTo')
      .mockImplementation(() => undefined);
    viewer();
    const plain = show(<PlanViewerScreen id={PLAN_ID} />);
    await flush();
    expect(screen.queryByTestId('plan-marked')).toBeNull();
    plain.unmount();
    show(
      <PlanViewerScreen
        id={PLAN_ID}
        start={{ tab: 'plan', show: [detail.scene.rooms[0]!.id], rule: 'PL-X-01' }}
      />,
    );
    await flush();
    expect(scrollTo).not.toHaveBeenCalled();
    fireEvent(screen.getByTestId('plan-marked'), 'layout', { nativeEvent: {} });
    expect(scrollTo).toHaveBeenCalledTimes(1);
    expect((scrollTo.mock.calls[0]![0] as { y: number }).y).toBeGreaterThan(0);
    scrollTo.mockRestore();
    proto.measureLayout = real;
  });

  it('PS-05: a part that has left the plan since opens the checks instead', async () => {
    viewer();
    show(<PlanViewerScreen id={PLAN_ID} start={{ tab: 'plan', show: ['gone'] }} />);
    await flush();
    expect(screen.queryByTestId('plan-2d')).toBeNull();
    expect(screen.getByRole('tab', { name: 'Checks' }).props.accessibilityState).toMatchObject({
      selected: true,
    });
  });

  it('says "Opening your plan" while it loads', () => {
    serve({});
    show(<PlanViewerScreen id={PLAN_ID} />);
    expect(screen.getByText('Opening your plan')).toBeTruthy();
  });

  it('shows the plan with its status in words and the four tabs, view only', async () => {
    viewer();
    show(<PlanViewerScreen id={PLAN_ID} from="list" />);
    await flush();
    expect(screen.getByText(/^Checked by Tatva's rules\. View only on the phone\.$/)).toBeTruthy();
    for (const t of ['Plan', 'Rooms', '3D', 'Checks']) expect(screen.getByText(t)).toBeTruthy();
    expect(screen.getByTestId('plan-2d')).toBeTruthy();
    expect(screen.getByText('Fit')).toBeTruthy();
    expect(mockTrack).toHaveBeenCalledWith('plan_app_viewer_opened', {
      plan_id: PLAN_ID,
      from: 'list',
      ask: false,
    });
  });

  /** A room picked in Rooms, then the plan again: the same pick a tap on the drawing makes. */
  const pickKitchen = () => {
    fireEvent.press(screen.getByText('Rooms'));
    fireEvent.press(screen.getByLabelText('Kitchen, 13 ft 1 in by 11 ft 10 in, north-west'));
    // In a project the mode bar says Plan too; the tab strip comes first.
    fireEvent.press(screen.getAllByText('Plan')[0]!);
  };
  const role = (my_role: 'owner' | 'viewer', project: string | null = null) => ({
    ...detail,
    my_role,
    project_id: project,
  });
  const project = {
    id: PROJECT_ID,
    name: 'Gurugram house',
    archived: false,
    plan_count: 1,
    updated_at: AT,
    cover: null,
    brief: null,
    requirements: null,
    design: null,
    plans: [{ id: PLAN_ID }],
  };

  /** The plan opened and given a size, as the phone's layout pass does; everything it draws. */
  const drawn = async (scene: PlanDetail['scene'], width = 720) => {
    viewer({ [`/plans/${PLAN_ID}`]: () => Promise.resolve({ ...detail, scene }) });
    show(<PlanViewerScreen id={PLAN_ID} />);
    await flush();
    fireEvent(screen.getByTestId('plan-2d'), 'layout', {
      nativeEvent: { layout: { width, height: width, x: 0, y: 0 } },
    });
    return JSON.stringify(screen.toJSON());
  };

  /** The same plan with every wall measured, or guessed. */
  const walled = (source: 'calibrated' | 'ai_estimate') => ({
    ...detail.scene,
    walls: detail.scene.walls.map((w) => ({ ...w, length: { ...w.length, source } })),
  });

  it('062: the outside width and depth, each room by its size, and north', async () => {
    const all = await drawn(walled('calibrated'));
    const out = outerExtents(detail.scene, detail.scene.levels[0]!.id)!;
    for (const mm of [out.width_mm, out.depth_mm]) expect(all).toContain(`"${feetInches(mm)}"`);
    expect(screen.getByTestId('plan-2d').props.accessibilityLabel).toContain(
      `${feetInches(out.width_mm)} wide and ${feetInches(out.depth_mm)} deep outside.`,
    );
    expect(all).toContain('"13 ft 1 in by 11 ft 10 in"');
    // No area is written on a room; the floor's total is one line under the drawing (PS-04).
    expect(
      screen.UNSAFE_getAllByType(SvgText).filter((t) => /sq ft/.test(String(t.props.children))),
    ).toEqual([]);
    expect(screen.getByTestId('plan-north').props.accessibilityLabel).toBe(
      northBearingWords(planNorth(detail.scene)!.bearing_deg),
    );
  });

  it('062: no name or size is written across a door, even one that reaches the middle', async () => {
    const scene = {
      ...detail.scene,
      openings: detail.scene.openings.map((o) =>
        o.kind === 'door' ? { ...o, width_mm: 2000 } : o,
      ),
    };
    await drawn(scene);
    const swings = analysePlan(scene, scene.levels[0]!.id).openings.flatMap(
      (o) => swingOf(o) ?? [],
    );
    expect(swings.length).toBeGreaterThan(0);
    const words = screen
      .UNSAFE_getAllByType(SvgText)
      .map((t) => t.props as { x: number; y: number; fontSize: number; children: string });
    expect(words.length).toBeGreaterThan(4);
    const across = words.filter((w) => {
      const half = (w.children.length * w.fontSize * 0.4) / 2;
      return swings.some(({ sweep }) => {
        const [xs, ys] = [sweep.map((p) => p.x), sweep.map((p) => p.y)];
        return (
          w.x + half > Math.min(...xs) &&
          w.x - half < Math.max(...xs) &&
          w.y > Math.min(...ys) &&
          w.y < Math.max(...ys)
        );
      });
    });
    expect(across).toEqual([]);
  });

  it('PS-04: the area line adds up the rooms, says "about" on a guess, and never gives a part', async () => {
    const level = detail.scene.levels[0]!.id;
    const sum = analysePlan(detail.scene, level).rooms.reduce((s, g) => s + g.net_area_mm2, 0);
    const words = areaText(sum, 'imperial');
    const line = () => screen.queryByTestId('plan-area')?.props.children as string | undefined;
    await drawn(walled('calibrated'));
    expect(line()).toBe(`The rooms add up to ${words}, inside the walls.`);
    screen.unmount();
    await drawn(walled('ai_estimate'));
    expect(line()).toBe(`The rooms add up to about ${words}, inside the walls.`);
    screen.unmount();
    // One room is not closed by walls: no total.
    await drawn({
      ...walled('calibrated'),
      rooms: detail.scene.rooms.map((r, i) =>
        i === 0 ? { ...r, anchor: { x_mm: -90000, y_mm: -90000 } } : r,
      ),
    });
    expect(line()).toBeUndefined();
    screen.unmount();
    // Traced over a picture whose scale was never set: no total while the scale gate is on.
    const picture = {
      file_name: 'plan.png',
      width_px: 1_000,
      height_px: 800,
      mm_per_px: 10,
      calibrated: false,
      opacity: 0.5,
    };
    const traced = {
      ...walled('calibrated'),
      levels: detail.scene.levels.map((l) => ({ ...l, underlay: picture })),
    };
    for (const gate of [false, true]) {
      resetFeatures();
      serve(
        { [`/plans/${PLAN_ID}`]: () => Promise.resolve({ ...detail, scene: traced }) },
        gate ? ['plan_app_viewer', 'mvx_plan_scale_gate'] : undefined,
      );
      show(<PlanViewerScreen id={PLAN_ID} />);
      await flush();
      expect(screen.getByTestId('plan-2d')).toBeTruthy();
      expect(line() === undefined).toBe(gate);
      screen.unmount();
    }
  });

  it('062: sizes that rest on a guess say so, and no north is drawn when none is known', async () => {
    const out = outerExtents(detail.scene, detail.scene.levels[0]!.id)!;
    const all = await drawn({ ...walled('ai_estimate'), north: null, facing: null });
    expect(all).toContain(`"${feetInches(out.width_mm)} est."`);
    expect(all).toContain('"13 ft 1 in by 11 ft 10 in est."');
    expect(screen.queryByTestId('plan-north')).toBeNull();
  });

  // 008, 009: the strip used to lead to Rooms, away from the plan. It is now the head of a sheet
  // that opens over the plan, so the room's facts and the drawing are seen together.
  it('a room tapped on the plan opens a sheet over it: name and size, then its facts', async () => {
    viewer();
    show(<PlanViewerScreen id={PLAN_ID} />);
    await flush();
    expect(screen.queryByTestId('picked-room')).toBeNull();
    pickKitchen();
    const row = screen.getByTestId('picked-room');
    expect(within(row).getByText('Kitchen')).toBeTruthy();
    expect(within(row).getByText('13 ft 1 in x 11 ft 10 in')).toBeTruthy();
    expect(screen.queryByText('Floor area')).toBeNull();
    fireEvent.press(row);
    expect(screen.getByTestId('plan-2d')).toBeTruthy();
    expect(screen.getByText('Floor area')).toBeTruthy();
    expect(screen.getByText('Where the size came from')).toBeTruthy();
    expect(screen.getByText('Items in the kitchen')).toBeTruthy();
    fireEvent.press(within(screen.getByTestId('detent-sheet')).getByLabelText('Close'));
    expect(screen.queryByTestId('detent-sheet')).toBeNull();
  });

  it('009: the sheet edits that room for an owner who may edit on the phone', async () => {
    serve(
      {
        [`/plans/${PLAN_ID}`]: () => Promise.resolve(role('owner')),
        [`/plans/${PLAN_ID}/room-links`]: () => Promise.resolve({ items: [] }),
      },
      ['plan_app_viewer', 'phone_plan_edit'],
    );
    show(<PlanViewerScreen id={PLAN_ID} />);
    await flush();
    pickKitchen();
    fireEvent.press(screen.getByTestId('picked-room'));
    fireEvent.press(screen.getByText('Edit Kitchen'));
    expect(mockPush).toHaveBeenCalledWith(
      `/plans/edit/${PLAN_ID}?room=${encodeURIComponent(detail.scene.rooms[0]!.id)}`,
    );
  });

  it('009: someone who only looks gets the room design when there is one, never Edit', async () => {
    viewer({ [`/plans/${PLAN_ID}`]: () => Promise.resolve(role('viewer')) });
    show(<PlanViewerScreen id={PLAN_ID} />);
    await flush();
    pickKitchen();
    fireEvent.press(screen.getByTestId('picked-room'));
    expect(screen.queryByTestId('room-sheet-edit')).toBeNull();
    fireEvent.press(screen.getByTestId('room-sheet-design'));
    expect(mockPush).toHaveBeenCalledWith(`/design/${DESIGN}`);
  });

  it("006: a project's plan carries its name, version and modes, and goes back to open one", async () => {
    viewer({
      [`/plans/${PLAN_ID}`]: () => Promise.resolve(role('owner', PROJECT_ID)),
      [`/home-projects/${PROJECT_ID}`]: () => Promise.resolve(project),
    });
    show(<PlanViewerScreen id={PLAN_ID} />);
    await flush();
    expect(screen.getByText('Gurugram house')).toBeTruthy();
    expect(screen.getByTestId('plan-caption').props.children).toBe(
      PLAN_APP.versionSaved(
        detail.current_version,
        `${formatDay(detail.updated_at)}, ${formatTime(detail.updated_at)}`,
      ),
    );
    expect(screen.getByTestId('mode-plan').props.accessibilityState).toEqual({ selected: true });
    expect(screen.queryByTestId('mode-rooms')).toBeNull();
    // This page is the plan: pressing Plan does not open it a second time.
    fireEvent.press(screen.getByTestId('mode-plan'));
    expect(mockPush).not.toHaveBeenCalled();
    expect(mockDismissTo).not.toHaveBeenCalled();
    fireEvent.press(screen.getByTestId('mode-brief'));
    expect(mockDismissTo).toHaveBeenCalledWith({
      pathname: '/plans/project/[id]',
      params: { id: PROJECT_ID, mode: 'brief', at: expect.any(String) as string },
    });
    // 008: the sheet stands where the bar was, and gives it back when closed.
    pickKitchen();
    expect(screen.queryByTestId('mode-plan')).toBeNull();
    fireEvent.press(screen.getByLabelText('Close'));
    expect(screen.getByTestId('mode-plan')).toBeTruthy();
  });

  it('006: a plan shared without its project stands alone and says nothing about it', async () => {
    viewer({
      [`/plans/${PLAN_ID}`]: () => Promise.resolve(role('viewer', PROJECT_ID)),
      [`/home-projects/${PROJECT_ID}`]: () =>
        Promise.reject(new ApiError('NOT_FOUND', 404, 'not found')),
    });
    show(<PlanViewerScreen id={PLAN_ID} />);
    await flush();
    expect(screen.queryByTestId('mode-plan')).toBeNull();
    expect(screen.getByTestId('plan-2d')).toBeTruthy();
    expect(screen.getByTestId('ask-about-plan')).toBeTruthy();
    expect(screen.queryByText(/could not/)).toBeNull();
  });

  it('Rooms: names, sizes, provenance words, direction, and the room designer link', async () => {
    viewer();
    show(<PlanViewerScreen id={PLAN_ID} />);
    await flush();
    fireEvent.press(screen.getByText('Rooms'));
    expect(screen.getByLabelText('Kitchen, 13 ft 1 in by 11 ft 10 in, north-west')).toBeTruthy();
    expect(screen.getByText('13 ft 1 in x 11 ft 10 in, 146 sq ft')).toBeTruthy();
    expect(screen.getAllByText(/^Tatva's guess, please check\. /).length).toBe(4);
    fireEvent.press(screen.getByText(PLAN_APP.openRoom));
    expect(mockPush).toHaveBeenCalledWith(`/design/${DESIGN}`);
    // The three rooms with no link say why.
    expect(screen.getAllByText(PLAN_APP.notLinked)).toHaveLength(3);
  });

  it('AHS-P08.2: with phone_3d on, 3D opens the 3D viewer (Isometric while the app has no site address)', async () => {
    serve(
      {
        [`/plans/${PLAN_ID}`]: () => Promise.resolve(detail),
        [`/plans/${PLAN_ID}/room-links`]: () => Promise.resolve({ items: [] }),
      },
      ['plan_app_viewer', 'phone_3d'],
    );
    show(<PlanViewerScreen id={PLAN_ID} />);
    await flush();
    fireEvent.press(screen.getByText('3D'));
    // No EXPO_PUBLIC_SITE_URL in tests: the viewer falls back to the Isometric view by itself.
    expect(screen.getByTestId('plan-iso')).toBeTruthy();
    expect(screen.queryByTestId('plan-3d-webview')).toBeNull();
  });

  it('065: the 3D tab says where sizes are changed, to someone who may change them', async () => {
    for (const [my_role, flags] of [
      ['owner', ['plan_app_viewer', 'phone_plan_edit']],
      ['viewer', ['plan_app_viewer', 'phone_plan_edit']],
      ['owner', ['plan_app_viewer']],
    ] as const) {
      serve({ [`/plans/${PLAN_ID}`]: () => Promise.resolve({ ...detail, my_role }) }, [...flags]);
      await act(async () => {
        await refreshFeatures();
      });
      const { unmount } = show(<PlanViewerScreen id={PLAN_ID} />);
      await flush();
      const may = my_role === 'owner' && flags.length === 2;
      // "Edit plan" is there to press whenever the line names it, and only then.
      expect(screen.queryAllByTestId('viewer-edit-plan')).toHaveLength(may ? 1 : 0);
      expect(screen.queryByText(PLAN_APP.viewOnly3d)).toBeNull();
      fireEvent.press(screen.getByText('3D'));
      expect(screen.queryAllByText(PLAN_APP.viewOnly3d)).toHaveLength(may ? 1 : 0);
      unmount();
    }
  });

  it('3D draws the massing view, and refuses a plan over the face cap with the message', async () => {
    viewer();
    const { unmount } = show(<PlanViewerScreen id={PLAN_ID} />);
    await flush();
    fireEvent.press(screen.getByText('3D'));
    expect(screen.getByTestId('plan-iso')).toBeTruthy();
    expect(screen.getByText('Turn left')).toBeTruthy();
    unmount();
    const big = homeDetail(gridPlan(400));
    serve({ [`/plans/${PLAN_ID}`]: () => Promise.resolve(big) });
    show(<PlanViewerScreen id={PLAN_ID} />);
    await flush();
    fireEvent.press(screen.getByText('3D'));
    expect(
      screen.getByText(
        "This home is too large for the phone's 3D view. The 2D plan shows everything.",
      ),
    ).toBeTruthy();
  });

  it('Checks shows the BF-120 cards read-only under the screening line', async () => {
    viewer();
    show(<PlanViewerScreen id={PLAN_ID} />);
    await flush();
    fireEvent.press(screen.getByText('Checks'));
    expect(screen.getByText(CHECKS_SCREENING_LINE)).toBeTruthy();
    expect(screen.getAllByText('Needs attention').length).toBeGreaterThan(0);
  });

  it('007, 068: a link can open the plan on its materials, and a room line names the plan version', async () => {
    viewer();
    show(<PlanViewerScreen id={PLAN_ID} start={{ tab: 'estimate', by: 'material' }} />);
    await flush();
    expect(screen.getByTestId('estimate-by-material')).toBeTruthy();
    fireEvent.press(screen.getByRole('tab', { name: 'By room' }));
    expect(screen.getAllByText('Source: Plan version 3').length).toBeGreaterThan(0);
  });

  it('007: the route reads the link, and an unknown list or tab opens nothing strange', async () => {
    const at = async (params: Record<string, string>) => {
      viewer();
      mockParams = { id: PLAN_ID, ...params };
      const { unmount } = show(<PlanViewerRoute />);
      await flush();
      const seen = {
        material: !!screen.queryByTestId('estimate-by-material'),
        estimate: !!screen.queryByTestId('plan-estimate'),
      };
      unmount();
      mockParams = {};
      return seen;
    };
    expect(await at({ tab: 'estimate', by: 'material' })).toEqual({
      material: true,
      estimate: true,
    });
    expect(await at({ tab: 'estimate', by: 'nonsense' })).toEqual({
      material: false,
      estimate: true,
    });
    expect(await at({ tab: 'nonsense' })).toEqual({ material: false, estimate: false });
  });

  it('`?ask=1` opens the viewer with "Ask about this plan" open', async () => {
    viewer();
    show(<PlanViewerScreen id={PLAN_ID} ask />);
    await flush();
    expect(screen.getByText(PLAN_APP.askLead)).toBeTruthy();
    expect(mockTrack).toHaveBeenCalledWith('plan_app_viewer_opened', {
      plan_id: PLAN_ID,
      from: 'link',
      ask: true,
    });
  });

  it('a 404 says the plan is not available and shows no data', async () => {
    serve({
      [`/plans/${PLAN_ID}`]: () => Promise.reject(new ApiError('NOT_FOUND', 404, 'not found')),
    });
    show(<PlanViewerScreen id={PLAN_ID} />);
    await flush();
    expect(screen.getByText(PLAN_APP.notAvailable)).toBeTruthy();
    expect(screen.queryByTestId('plan-2d')).toBeNull();
  });

  it('a scene this build cannot read asks for an app update', async () => {
    serve({
      [`/plans/${PLAN_ID}`]: () =>
        Promise.resolve({ ...detail, scene: { ...detail.scene, schema: 'plan-9' } }),
    });
    show(<PlanViewerScreen id={PLAN_ID} />);
    await flush();
    expect(screen.getByText(PLAN_APP.newer)).toBeTruthy();
  });

  it('offline: the last plan opened this session, or a retry when there is none', async () => {
    viewer();
    const first = show(<PlanViewerScreen id={PLAN_ID} />);
    await flush();
    first.unmount();
    emitConnection(false, false);
    serve({ [`/plans/${PLAN_ID}`]: () => Promise.reject(new NetworkError('req-1', false)) });
    const second = show(<PlanViewerScreen id={PLAN_ID} />);
    await flush();
    expect(screen.getByText("You're offline")).toBeTruthy();
    expect(
      screen.getByText('Actions are paused until you are back. You can still look at this plan.'),
    ).toBeTruthy();
    // 063: the kept plan says which version it is, and its actions do wait.
    expect(screen.getByText(/^Plan version \d+/)).toBeTruthy();
    expect(screen.queryByText(/View only/)).toBeNull();
    for (const id of ['ask-about-plan', 'open-samples'])
      expect(screen.getByTestId(id).props.accessibilityState).toMatchObject({ disabled: true });
    expect(screen.getByTestId('plan-2d')).toBeTruthy();
    second.unmount();
    forgetPlans();
    show(<PlanViewerScreen id={PLAN_ID} />);
    await flush();
    expect(screen.getByText(PLAN_APP.offlineNoCache)).toBeTruthy();
    expect(screen.getByText(PLAN_APP.tryAgain)).toBeTruthy();
  });
});

describe('the connection changes while the plan is on screen (063)', () => {
  const FLAGS: FeatureFlagId[] = [
    'plan_app_viewer',
    'phone_plan_edit',
    'plan_app_review',
    'design_canvas',
  ];
  const serveOwner = () =>
    serve(
      {
        [`/plans/${PLAN_ID}`]: () => Promise.resolve({ ...detail, my_role: 'owner' }),
        [`/plans/${PLAN_ID}/room-links`]: () => Promise.resolve({ items: [] }),
      },
      FLAGS,
    );
  const open = async () => {
    await act(async () => {
      await refreshFeatures();
    });
    show(
      <>
        <PlanViewerScreen id={PLAN_ID} />
        <OfflineBanner />
      </>,
    );
    await flush();
  };
  const connect = async (on: boolean) => {
    act(() => emitConnection(on, on));
    await flush();
  };

  it('with nothing kept, the list and a plan ask for a connection and claim no saved copy', async () => {
    const down = () => Promise.reject(new NetworkError('req-1', false));
    serve({
      '/home-projects?archived=false&limit=50': down,
      '/plans': down,
      [`/plans/${PLAN_ID}`]: down,
    });
    forgetPlans();
    for (const [page, words] of [
      [<PlanListScreen key="list" />, PLAN_APP.listOffline],
      [<PlanViewerScreen key="plan" id={PLAN_ID} />, PLAN_APP.offlineNoCache],
    ] as const) {
      const { unmount } = show(
        <>
          {page}
          <OfflineBanner />
        </>,
      );
      await connect(false);
      expect(screen.getByText(words)).toBeTruthy();
      expect(screen.queryByTestId('offline-strip')).toBeNull();
      expect(screen.queryByText(/saved on this phone/)).toBeNull();
      unmount();
    }
  });

  const waits = (id: string) =>
    (screen.getByTestId(id).props.accessibilityState as { disabled?: boolean }).disabled === true;
  const ACTIONS = ['viewer-edit-plan', 'ask-about-plan', 'open-samples', 'open-review'];

  it('pauses every action, says so once, and gives them back by itself', async () => {
    serveOwner();
    await open();
    expect(ACTIONS.map(waits)).toEqual([false, false, false, false]);
    expect(screen.queryByText(PLAN_APP.offlineBody)).toBeNull();

    await connect(false);
    expect(ACTIONS.map(waits)).toEqual([true, true, true, true]);
    fireEvent.press(screen.getByTestId('viewer-edit-plan'));
    expect(mockPush).not.toHaveBeenCalled();
    // The plan's own words, and not the app's strip as well.
    expect(screen.getAllByText("You're offline")).toHaveLength(1);
    expect(screen.getByText(PLAN_APP.offlineBody)).toBeTruthy();
    expect(screen.queryByTestId('offline-strip')).toBeNull();
    expect(screen.getByTestId('plan-2d')).toBeTruthy();
    // "use Edit plan" is not said while it waits.
    fireEvent.press(screen.getByText('3D'));
    expect(screen.queryByText(PLAN_APP.viewOnly3d)).toBeNull();

    await connect(true);
    expect(screen.getByText(PLAN_APP.viewOnly3d)).toBeTruthy();
    expect(ACTIONS.map(waits)).toEqual([false, false, false, false]);
    expect(screen.queryByText(PLAN_APP.offlineBody)).toBeNull();
    fireEvent.press(screen.getByTestId('viewer-edit-plan'));
    expect(mockPush).toHaveBeenCalledWith(`/plans/edit/${PLAN_ID}`);
  });

  it("pauses a room's own actions too, and never tells the owner to ask the owner", async () => {
    const room = detail.scene.rooms[0]!;
    serveOwner();
    await open();
    fireEvent.press(screen.getByText('Rooms'));
    expect(waits(`design-room-${room.id}`)).toBe(false);
    await connect(false);
    expect(waits(`design-room-${room.id}`)).toBe(true);
    expect(screen.queryByText(PLAN_APP.notLinked)).toBeNull();
    fireEvent.press(screen.getByLabelText(new RegExp(`^${room.name}, `)));
    fireEvent.press(screen.getByText('Plan'));
    fireEvent.press(screen.getByTestId('picked-room'));
    expect(waits('room-sheet-edit')).toBe(true);
    await connect(true);
    expect(waits('room-sheet-edit')).toBe(false);
  });

  it('opened from the kept copy: the actions come back once the plan is read again', async () => {
    serveOwner();
    await open();
    screen.unmount();
    serve({ [`/plans/${PLAN_ID}`]: () => Promise.reject(new NetworkError('req-1', false)) }, FLAGS);
    await open();
    // The server did not answer, before the phone itself has noticed.
    expect(ACTIONS.map(waits)).toEqual([true, true, true, true]);
    await connect(false);
    expect(ACTIONS.map(waits)).toEqual([true, true, true, true]);
    serveOwner();
    await connect(true);
    expect(ACTIONS.map(waits)).toEqual([false, false, false, false]);
    expect(screen.queryByText(PLAN_APP.offlineBody)).toBeNull();
  });
});

describe('switch and sign-in (BF-151 section 14, SD-27 addendum)', () => {
  it('the route group goes home with no error screen while the switch is off', async () => {
    serve({}, []);
    await act(async () => {
      await refreshFeatures();
    });
    show(<PlansLayout />);
    expect(mockRedirect).toHaveBeenCalledWith('/');
  });

  it('G-03: a site visit (NTF-82) opens with the switch off when signed in', async () => {
    mockSegments.current = ['plans', 'visit', '[visitId]'];
    try {
      serve({}, []);
      await act(async () => {
        await refreshFeatures();
      });
      show(<PlansLayout />);
      expect(mockRedirect).not.toHaveBeenCalled();
      expect(screen.getByText('plans-stack')).toBeTruthy();
    } finally {
      mockSegments.current = ['plans'];
    }
  });

  it('G-03: a site visit still goes home when signed out', async () => {
    mockSegments.current = ['plans', 'visit', '[visitId]'];
    mockAuth.state = { kind: 'signed_out' };
    try {
      serve({}, []);
      await act(async () => {
        await refreshFeatures();
      });
      show(<PlansLayout />);
      expect(mockRedirect).toHaveBeenCalledWith('/');
    } finally {
      mockSegments.current = ['plans'];
    }
  });

  it('the route group goes home when signed out', async () => {
    mockAuth.state = { kind: 'signed_out' };
    serve({});
    await act(async () => {
      await refreshFeatures();
    });
    show(<PlansLayout />);
    expect(mockRedirect).toHaveBeenCalledWith('/');
  });

  it('the route group opens when the switch is on and the member is signed in', async () => {
    serve({});
    await act(async () => {
      await refreshFeatures();
    });
    show(<PlansLayout />);
    expect(mockRedirect).not.toHaveBeenCalled();
    expect(screen.getByText('plans-stack')).toBeTruthy();
  });

  it('Account shows "Home plans (preview)" only while the switch is on', async () => {
    const account = { '/me': () => Promise.resolve(baseMe) };
    serve(account, []);
    await act(async () => {
      await refreshFeatures();
    });
    const off = show(<AccountScreen />);
    expect(await screen.findByLabelText('Privacy and consent')).toBeTruthy();
    expect(screen.queryByText('Home plans (preview)')).toBeNull();
    off.unmount();
    serve(account, ['plan_app_viewer']);
    await act(async () => {
      await refreshFeatures();
    });
    show(<AccountScreen />);
    fireEvent.press(await screen.findByText('Home plans (preview)'));
    expect(mockPush).toHaveBeenCalledWith('/plans');
  });
});

describe('read-only by construction (DS-041 criterion, BF-151 section 13)', () => {
  it('no file of the phone viewer sends a write or touches device storage', () => {
    const root = join(__dirname, '..');
    for (const f of [
      'lib/plans.ts',
      'lib/plan-conversation.ts',
      'lib/plan-view-model.ts',
      'components/plans/PlanScreens.tsx',
      'components/plans/ConversationSheet.tsx',
      'components/plans/PlanView2D.tsx',
      'components/plans/PlanIso.tsx',
      // AHS-P08.2: the 3D viewer reads only what the screen holds; no writes, no device storage.
      'components/plans/Plan3DViewer.tsx',
      'lib/plan-3d-web.ts',
      'components/plans/RoomList.tsx',
      'components/plans/PlanChecks.tsx',
      'app/plans/_layout.tsx',
      'app/plans/index.tsx',
      'app/plans/[id].tsx',
    ]) {
      const src = readFileSync(join(root, f), 'utf8');
      expect({ f, write: /method:\s*'(?:PUT|POST|PATCH|DELETE)'/.test(src) }).toEqual({
        f,
        write: false,
      });
      expect({
        f,
        storage: /SecureStore|AsyncStorage|expo-file-system|offline-cache/.test(src),
      }).toEqual({
        f,
        storage: false,
      });
      expect({ f, assistant: /assistant\/turn|buildProposal|\/interpret/.test(src) }).toEqual({
        f,
        assistant: false,
      });
    }
  });
});

describe('provenance words (`06` section 6)', () => {
  it('a room the person measured says "You said"; an estimate says it is a guess', () => {
    const said = homePlan('user');
    expect(roomRows(said, planUnits(said)).map((r) => r.provenance)).toEqual(
      Array(4).fill('You said'),
    );
    const guess = homePlan('ai_estimate');
    expect(roomRows(guess, planUnits(guess)).every((r) => r.estimated)).toBe(true);
  });
});

describe('the drawing files made from the plan (PS-04 AC-9)', () => {
  const FILES = `/plans/${PLAN_ID}/exports`;
  const file = (n: number, version: number, matches: boolean | null) => ({
    id: `00000000-0000-4000-8000-0000000b16${n}0`,
    kind: 'sheets',
    version,
    file_name: `Our house, drawing sheets v${version} A3.pdf`,
    matches,
    created_at: AT,
  });
  const serveFiles = (read: () => Promise<unknown>, more: Routes = {}) =>
    serve({
      [`/plans/${PLAN_ID}`]: () => Promise.resolve(detail),
      [`/plans/${PLAN_ID}/room-links`]: () => Promise.resolve({ items: [] }),
      [FILES]: read,
      ...more,
    });
  const open = async () => {
    show(<PlanViewerScreen id={PLAN_ID} />);
    await flush();
    await flush();
  };

  it('says which file matches the plan and which was made from an earlier version', async () => {
    serveFiles(() => Promise.resolve({ items: [file(1, 4, true), file(2, 3, false)] }));
    await open();
    expect(screen.getByText('Matches this plan.')).toBeTruthy();
    expect(screen.getByText('Made from an earlier version 3.')).toBeTruthy();
  });

  it('with the label switched off it lists the file and claims nothing about it', async () => {
    serveFiles(() => Promise.resolve({ items: [file(1, 3, null)] }));
    await open();
    expect(screen.getByText('Our house, drawing sheets v3 A3.pdf')).toBeTruthy();
    expect(screen.queryByText(/Matches this plan|earlier version/)).toBeNull();
  });

  it.each([
    ['no file', () => Promise.resolve({ items: [] })],
    [
      'drawing files switched off',
      () => Promise.reject(new ApiError('NOT_FOUND', 404, 'not found')),
    ],
  ])('draws nothing with %s', async (_, read) => {
    serveFiles(read);
    await open();
    expect(screen.queryByTestId('plan-files')).toBeNull();
    expect(screen.getByTestId('plan-2d')).toBeTruthy();
  });

  it('opened without a connection it says the list needs one, and lists the files once it is back', async () => {
    let online = false;
    serveFiles(() =>
      online
        ? Promise.resolve({ items: [file(1, 4, true)] })
        : Promise.reject(new ApiError('NETWORK', 0, 'offline')),
    );
    await open();
    act(() => emitConnection(false, false));
    await flush();
    expect(screen.getByText(PLAN_APP.files.listOffline)).toBeTruthy();
    online = true;
    act(() => emitConnection(true, true));
    await flush();
    await flush();
    expect(screen.queryByText(PLAN_APP.files.listOffline)).toBeNull();
    expect(screen.getByText('Matches this plan.')).toBeTruthy();
  });

  it('opening one asks for a fresh link; a file no longer kept says so, and offline it waits', async () => {
    const f = file(1, 4, true);
    serveFiles(() => Promise.resolve({ items: [f] }), {
      [`${FILES}/${f.id}`]: () => Promise.reject(new ApiError('NOT_FOUND', 404, 'not found')),
    });
    await open();
    fireEvent.press(screen.getByLabelText(`Open ${f.file_name}`));
    await flush();
    expect(mockRequest).toHaveBeenCalledWith(`${FILES}/${f.id}`, expect.anything());
    expect(screen.getByText(PLAN_APP.files.failed)).toBeTruthy();
    act(() => emitConnection(false, false));
    await flush();
    expect(screen.getByText('Needs a connection')).toBeTruthy();
  });
});
