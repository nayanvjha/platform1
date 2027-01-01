import { PLAN_NOT_CHECKED } from '@tatva/contracts';
import { act, fireEvent, screen } from '@testing-library/react-native';
import type {
  Approval,
  PlanComparison,
  PlanDetail,
  PlanThread,
  PlanVersionSummary,
} from '@tatva/contracts';
import { designApprovalWording } from '@tatva/core';
import { simpleUnits } from '@tatva/design';
import { Text as SvgText } from 'react-native-svg';
import { State } from 'react-native-gesture-handler';
import { fireGestureHandler, getByGestureTestId } from 'react-native-gesture-handler/jest-utils';
import {
  keepInView,
  planToScreen,
  screenToPlan,
  type PlanViewGeometry,
} from '@/components/plans/PlanView2D';
import { resetFeatures } from '@/lib/features';
import {
  changeLines,
  decisionsOn,
  lastApprovedBefore,
  numberThreads,
  pinsOnLevel,
} from '@/lib/plan-review';
import { AT, homeDetail, homePlan, PLAN_ID, PROJECT_ID } from '@/lib/plan-test-fixtures';
import { emitConnection, show } from '@/lib/testing/fixtures';
import { PLAN_REVIEW } from './copy';
import { PlanReviewScreen } from './PlanReviewScreen';

/**
 * Design parity P2.18 (076, 077): review a plan version with pin comments. The real API client runs
 * (`@/lib/api` is the actual module); only HTTP is replaced, by a `fetch` that answers per method
 * and path and records every request. Every name is a TEST FIXTURE.
 */

type Reply = { status: number; body?: unknown };
type Route = (body: unknown) => Reply;
const mockRoutes: Record<string, Route> = {};
const mockCalls: { method: string; path: string; url: string; body: unknown }[] = [];
jest.mock('@/lib/api', () => {
  global.fetch = ((input: string, init?: { method?: string; body?: string }) => {
    const path = new URL(input).pathname.replace('/api/v1', '');
    const method = init?.method ?? 'GET';
    const body: unknown = init?.body ? JSON.parse(init.body) : undefined;
    mockCalls.push({ method, path, url: input, body });
    const r = mockRoutes[`${method} ${path}`];
    if (!r) return new Promise(() => undefined);
    const out = r(body);
    return Promise.resolve(
      new Response(out.body === undefined ? null : JSON.stringify(out.body), {
        status: out.status,
        headers: { 'content-type': 'application/json' },
      }),
    );
  }) as unknown as typeof fetch;
  return jest.requireActual<Record<string, unknown>>('@/lib/api');
});
jest.mock('@/lib/analytics', () => ({ track: jest.fn(), useScreenView: () => undefined }));
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn(), back: jest.fn() },
  Redirect: () => null,
  useLocalSearchParams: () => ({}),
  useNavigation: () => ({ addListener: () => () => undefined, dispatch: jest.fn() }),
}));

const ok =
  (body: unknown, status = 200) =>
  () => ({ status, body });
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
const flags = (on: Record<string, boolean>) =>
  ok({
    flags: Object.fromEntries(
      Object.entries(on).map(([k, v]) => [k, { state: v ? 'on' : 'off', missing: [] }]),
    ),
  });

const scene = homePlan('user');
const LEVEL = scene.levels[0]!.id;
const T1 = '00000000-0000-4000-8000-0000000c2181';
const T2 = '00000000-0000-4000-8000-0000000c2182';
const T3 = '00000000-0000-4000-8000-0000000c2183';
const MEERA = '00000000-0000-4000-8000-0000000c2190';

function thread(
  id: string,
  over: Partial<PlanThread> & { text?: string; started?: string } = {},
): PlanThread {
  const { text = 'Please check the puja room door.', started = AT, ...rest } = over;
  return {
    id,
    anchor: { kind: 'point', level_id: LEVEL, x_mm: 2_000, y_mm: 1_500 },
    x_mm: 2_000,
    y_mm: 1_500,
    made_on_version: 3,
    orphaned_in_version: null,
    resolved: false,
    unread: false,
    last_activity_at: started,
    comments: [
      {
        id: `${id.slice(0, -4)}aaaa`,
        author: { id: MEERA, first_name: 'Meera', is_me: false },
        body: text,
        state: 'visible',
        mentions: [],
        created_at: started,
        edited_at: null,
        can_edit: false,
        can_delete: false,
        can_report: true,
      },
    ],
    ...rest,
  };
}

const version3: PlanVersionSummary = {
  version: 3,
  kind: 'save',
  note: 'I moved the kitchen counter to the east wall.',
  status: 'rule_checked',
  errors: 0,
  warnings: 0,
  author: { id: MEERA, label: 'Meera' },
  created_at: AT,
  restored_from: null,
  label: null,
};

function approval(over: Partial<Approval> = {}): Approval {
  return {
    id: '00000000-0000-4000-8000-0000000c21a1',
    home_project_id: PROJECT_ID,
    subject_kind: 'plan_version',
    subject_id: PLAN_ID,
    subject_version: 2,
    scope: 'design',
    decision: 'approved',
    approver_name: 'Ananya',
    approver_role: 'homeowner',
    wording_version: 'design-approve-v1',
    content_hash: 'a'.repeat(64),
    supersedes_id: null,
    backfilled: false,
    decided_at: AT,
    ...over,
  };
}

const comparison: PlanComparison = {
  rooms: {
    added: [],
    removed: [],
    resized: [
      {
        id: 'k',
        name: 'Kitchen',
        level_id: LEVEL,
        area_before_mm2: 12_000_000,
        area_after_mm2: 14_400_000,
        least_width_before_mm: 3_000,
        least_width_after_mm: 3_600,
      },
    ],
    renamed: [],
  },
  totals: {
    rooms_before: 4,
    rooms_after: 4,
    area_before_mm2: 0,
    area_after_mm2: 0,
    wall_length_before_mm: 0,
    wall_length_after_mm: 0,
  },
  checks: { only_before: [], only_after: [], unchanged: 0 },
  status_before: null,
  status_after: null,
};

const person = (role: 'owner' | 'professional' | 'editor', isMe: boolean) => ({
  role,
  status: role === 'owner' ? 'owner' : 'active',
  first_name: role,
  phone_last4: null,
  is_me: isMe,
  plans: [],
});

function serve({
  detail = homeDetail(scene),
  myProjectRole = 'owner',
  threads = [thread(T1), thread(T2, { anchor: { kind: 'plan' }, x_mm: null, y_mm: null })],
  approvals = [approval()],
  spine = true,
  extra = {},
}: {
  detail?: PlanDetail;
  threads?: PlanThread[];
  approvals?: Approval[];
  spine?: boolean;
  myProjectRole?: 'owner' | 'professional' | 'editor';
  extra?: Record<string, Route>;
} = {}) {
  const people =
    myProjectRole === 'owner'
      ? [person('owner', true)]
      : [person('owner', false), person(myProjectRole, true)];
  for (const k of Object.keys(mockRoutes)) delete mockRoutes[k];
  Object.assign(mockRoutes, {
    [`GET /app/features`]: flags({ project_spine: spine }),
    [`GET /plans/${PLAN_ID}`]: ok(detail),
    [`GET /plans/${PLAN_ID}/threads`]: ok({ items: threads, unread_count: 0, people: [] }),
    [`GET /plans/${PLAN_ID}/versions`]: ok({ items: [version3], next_cursor: null }),
    [`GET /plans/${PLAN_ID}/compare`]: ok(comparison),
    [`GET /home-projects/${PROJECT_ID}/approvals`]: ok({ data: approvals }),
    [`GET /home-projects/${PROJECT_ID}/people`]: ok({ project_id: PROJECT_ID, people }),
    ...extra,
  });
}

/** Opens the screen and gives the plan a size, as the phone's layout pass does. */
async function open() {
  show(<PlanReviewScreen id={PLAN_ID} />);
  await flush();
  await act(async () => {
    fireEvent(screen.getByTestId('plan-2d'), 'layout', {
      nativeEvent: { layout: { width: 360, height: 360, x: 0, y: 0 } },
    });
    await Promise.resolve();
  });
  await flush();
}
const calls = (method: string, path: string) =>
  mockCalls.filter((c) => c.method === method && c.path === path);

describe('P2.18 helpers', () => {
  it('the whole plan cannot be dragged away, and a zoomed plan stops at its edge', () => {
    expect(keepInView({ s: 1, tx: 80, ty: -300 }, 300, 400)).toEqual({ s: 1, tx: 0, ty: -0 });
    expect(keepInView({ s: 2, tx: 900, ty: -50 }, 300, 400)).toEqual({ s: 2, tx: 150, ty: -50 });
  });

  it('screen and plan points round-trip at any zoom and pan', () => {
    const g: PlanViewGeometry = {
      box: { minX: -600, minY: -600, w: 8_800, h: 7_800 },
      width: 360,
      height: 319,
      k: 360 / 8_800,
      view: { s: 2.5, tx: -40, ty: 25 },
    };
    const p = { x: 3_210, y: 1_234 };
    const back = screenToPlan(planToScreen(p, g), g);
    expect(back.x).toBeCloseTo(p.x, 6);
    expect(back.y).toBeCloseTo(p.y, 6);
  });

  it('numbers threads by start, lists open first, pins only placed ones on the level', () => {
    const items = [
      thread(T2, { started: '2026-11-17T08:00:00.000Z', resolved: true }),
      thread(T1, { started: '2026-11-16T08:00:00.000Z' }),
      thread(T3, { started: '2026-11-18T08:00:00.000Z', anchor: { kind: 'plan' }, x_mm: null }),
    ];
    const n = numberThreads(items);
    expect(n.map((x) => [x.n, x.thread.id])).toEqual([
      [1, T1],
      [3, T3],
      [2, T2],
    ]);
    expect(pinsOnLevel(n, LEVEL).map((x) => x.n)).toEqual([1, 2]);
    expect(pinsOnLevel(n, 'other-level')).toEqual([]);
  });

  it('finds the last approved version and the decisions on this one', () => {
    const rows = [
      approval({ subject_version: 1 }),
      approval({ id: '00000000-0000-4000-8000-0000000c21a2', subject_version: 2 }),
      approval({
        id: '00000000-0000-4000-8000-0000000c21a3',
        subject_version: 3,
        decision: 'rejected',
        approver_role: 'professional',
        approver_name: 'Rohit',
      }),
      approval({ id: '00000000-0000-4000-8000-0000000c21a4', subject_id: T1, subject_version: 2 }),
    ];
    expect(lastApprovedBefore(rows, PLAN_ID, 3)).toBe(2);
    expect(lastApprovedBefore(rows, PLAN_ID, 1)).toBeNull();
    expect(decisionsOn(rows, PLAN_ID, 3).map((r) => r.approver_name)).toEqual(['Rohit']);
    // Version 2's approval later withdrawn: version 1 is the last one still approved.
    const withdrawn = [
      ...rows,
      approval({
        id: '00000000-0000-4000-8000-0000000c21a5',
        subject_version: 2,
        decision: 'withdrawn',
        decided_at: '2026-11-17T08:00:00.000Z',
      }),
    ];
    expect(lastApprovedBefore(withdrawn, PLAN_ID, 3)).toBe(1);
  });

  it('says what changed in plain lines', () => {
    const lines = changeLines(comparison, simpleUnits('metric'));
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(/^Kitchen resized from .+ to .+$/);
  });
});

describe('076 and 077: review a plan version on the phone', () => {
  jest.setTimeout(120_000);
  beforeEach(() => {
    mockCalls.length = 0;
    resetFeatures();
  });
  afterEach(() => resetFeatures());

  it('077: shows the shape of the screen while the plan loads', async () => {
    for (const k of Object.keys(mockRoutes)) delete mockRoutes[k];
    show(<PlanReviewScreen id={PLAN_ID} />);
    await flush();
    expect(screen.getByTestId('plan-review-loading')).toBeTruthy();
  });

  describe('a room name and its size are never under a comment pin', () => {
    // As wide as the plan's own box, the type is 13 points, which gives the scale.
    const words = () =>
      screen
        .UNSAFE_getAllByType(SvgText)
        .map((t) => t.props as { x: number; y: number; fontSize: number; children: string });
    const widen = async (width: number) => {
      await act(async () => {
        fireEvent(screen.getByTestId('plan-2d'), 'layout', {
          nativeEvent: { layout: { width, height: width, x: 0, y: 0 } },
        });
        await Promise.resolve();
      });
    };
    const kitchen = () => {
      const all = words();
      const i = all.findIndex((t) => t.children === 'Kitchen');
      // The size lines follow the name and are set smaller.
      const size = all.slice(i + 1).findIndex((t) => t.fontSize === all[i]?.fontSize);
      return i < 0 ? [] : all.slice(i, size < 0 ? undefined : i + 1 + size);
    };
    const pinAt = (x_mm: number, y_mm: number, id = T1) =>
      thread(id, { anchor: { kind: 'point', level_id: LEVEL, x_mm, y_mm }, x_mm, y_mm });
    /** How far the nearest word is from the pin's edge, in plan millimetres; under 0 they meet. */
    const gap = (lines: ReturnType<typeof words>, pin: { x: number; y: number }) => {
      const half = (22 / 13) * lines[0]!.fontSize;
      return Math.min(
        ...lines.map((t) =>
          Math.max(
            Math.abs(t.x - pin.x) - half - (t.children.length * t.fontSize * 0.4) / 2,
            // Letters stand on the line and go about 0.7 em up from it.
            Math.abs(t.y - t.fontSize * 0.35 - pin.y) - half - t.fontSize * 0.35,
          ),
        ),
      );
    };

    it('moves the name and the size beside the pin', async () => {
      serve({ threads: [] });
      await open();
      await widen(420);
      const before = kitchen();
      expect(before.length).toBeGreaterThan(1);
      screen.unmount();

      // The middle of the Kitchen, where a comment usually goes.
      const pin = { x: 2_000, y: 1_800 };
      serve({ threads: [pinAt(pin.x, pin.y)] });
      await open();
      await widen(420);
      expect(screen.getByTestId(`plan-pin-${T1}`)).toBeTruthy();
      const after = kitchen();
      expect(after.map((t) => t.children).join(' ')).toBe(before.map((t) => t.children).join(' '));
      expect(gap(before, pin)).toBeLessThan(0);
      expect(gap(after, pin)).toBeGreaterThanOrEqual(0);
    });

    it('with pins all over the room, says nothing there rather than half a word', async () => {
      const ids = Array.from({ length: 10 }, (_, i) => `${T1.slice(0, -2)}${i + 10}`);
      serve({ threads: ids.map((id, i) => pinAt(1_550 + i * 100, 1_300 + i * 110, id)) });
      await open();
      await widen(600);
      expect(screen.getByTestId(`plan-pin-${ids[9]}`)).toBeTruthy();
      expect(kitchen()).toEqual([]);
      // The rooms with no pin are named as before.
      expect(words().some((t) => t.children === 'Living room')).toBe(true);
    });
  });

  it('PS-02: with the scale gate on, the drawing says what its sizes are measured between', async () => {
    serve({ extra: { [`GET /app/features`]: flags({ mvx_plan_scale_gate: true }) } });
    await open();
    expect(screen.getByTestId('plan-size-basis')).toBeTruthy();
  });

  it('PS-05: the findings summary says the errors and warnings, or that there are none', async () => {
    const [found] = homeDetail(scene).findings.length
      ? homeDetail(scene).findings
      : [
          {
            rule_id: 'R-1',
            severity: 'error' as const,
            basis: 'geometric' as const,
            message: 'x',
            element_ids: [],
            source: null,
          },
        ];
    const of = (...severities: ('error' | 'warning' | 'info')[]) => ({
      ...homeDetail(scene),
      findings: severities.map((severity) => ({ ...found!, severity })),
    });
    for (const [detail, words] of [
      [of(), 'No findings'],
      [of('error', 'warning', 'warning', 'info'), '1 error, 2 warnings'],
      [of('info'), 'No errors or warnings'],
    ] as const) {
      serve({ detail });
      await open();
      expect(screen.getByTestId('review-findings')).toHaveTextContent(words);
      screen.unmount();
    }
  });

  it('076: the plan with numbered pins, the note, what changed and the comments', async () => {
    serve();
    await open();
    expect(screen.getByText(PLAN_REVIEW.heading(3))).toBeTruthy();
    expect(screen.getByText(version3.note!)).toBeTruthy();
    // PS-05 (FR-8): the label of the version under review, with what was not checked.
    expect(screen.getByTestId('plan-label')).toBeTruthy();
    expect(screen.getByText(new RegExp(PLAN_NOT_CHECKED))).toBeTruthy();
    expect(screen.getByTestId(`plan-pin-${T1}`)).toBeTruthy();
    // The whole-plan comment has no pin, but it is in the list.
    expect(screen.queryByTestId(`plan-pin-${T2}`)).toBeNull();
    expect(screen.getByTestId(`review-thread-${T2}`)).toBeTruthy();
    expect(screen.getByText(PLAN_REVIEW.changedSince(2))).toBeTruthy();
    expect(screen.getByText(/Kitchen resized from/)).toBeTruthy();
    const cmp = calls('GET', `/plans/${PLAN_ID}/compare`);
    expect(cmp).toHaveLength(1);
    expect(new URL(cmp[0]!.url).search).toBe('?a=2&b=3');
    expect(screen.getByTestId('review-approve')).toBeTruthy();
  });

  it('comment on a spot: tap the plan, write, post a point thread on this level', async () => {
    serve({
      threads: [],
      extra: {
        [`POST /plans/${PLAN_ID}/threads`]: (b) => {
          const body = b as { anchor: { x_mm: number; y_mm: number }; body: string };
          return ok(
            thread(T3, {
              text: body.body,
              x_mm: body.anchor.x_mm,
              y_mm: body.anchor.y_mm,
              anchor: { kind: 'point', level_id: LEVEL, ...body.anchor },
            }),
            201,
          )();
        },
      },
    });
    await open();
    expect(screen.getByText(PLAN_REVIEW.commentsNone)).toBeTruthy();
    await press(screen.getByTestId('review-comment-spot'));
    expect(screen.getByTestId('review-placing')).toBeTruthy();
    await act(async () => {
      fireGestureHandler(getByGestureTestId('plan-place-pin'), [
        { state: State.BEGAN, x: 180, y: 100 },
        { state: State.ACTIVE, x: 180, y: 100 },
        { state: State.END, x: 180, y: 100 },
      ]);
      await Promise.resolve();
    });
    await flush();
    expect(screen.getByText(PLAN_REVIEW.composeSpot)).toBeTruthy();
    fireEvent.changeText(screen.getByTestId('review-compose'), 'Counter is now 3 200 mm');
    await press(screen.getByText(PLAN_REVIEW.send));
    const posted = calls('POST', `/plans/${PLAN_ID}/threads`);
    expect(posted).toHaveLength(1);
    const body = posted[0]!.body as {
      anchor: { kind: string; level_id: string; x_mm: number; y_mm: number };
      body: string;
      mentions: string[];
    };
    expect(body.body).toBe('Counter is now 3 200 mm');
    expect(body.mentions).toEqual([]);
    expect(body.anchor.kind).toBe('point');
    expect(body.anchor.level_id).toBe(LEVEL);
    expect(Number.isInteger(body.anchor.x_mm)).toBe(true);
    expect(Number.isInteger(body.anchor.y_mm)).toBe(true);
    // A tap on the middle column lands on the plan's middle, in millimetres.
    expect(body.anchor.x_mm).toBeGreaterThan(3_000);
    expect(body.anchor.x_mm).toBeLessThan(4_600);
    expect(screen.getByTestId(`plan-pin-${T3}`)).toBeTruthy();
    expect(screen.queryByTestId('review-placing')).toBeNull();
  });

  it('comment on the whole plan posts a plan anchor', async () => {
    serve({
      threads: [],
      extra: {
        [`POST /plans/${PLAN_ID}/threads`]: ok(
          thread(T3, { anchor: { kind: 'plan' }, x_mm: null, y_mm: null }),
          201,
        ),
      },
    });
    await open();
    await press(screen.getByTestId('review-comment-whole'));
    fireEvent.changeText(screen.getByTestId('review-compose'), 'Looks good overall');
    await press(screen.getByText(PLAN_REVIEW.send));
    expect(
      (calls('POST', `/plans/${PLAN_ID}/threads`)[0]!.body as { anchor: unknown }).anchor,
    ).toEqual({ kind: 'plan' });
    expect(screen.getByTestId(`review-thread-${T3}`)).toBeTruthy();
  });

  it('a refused comment says why and keeps the words', async () => {
    serve({
      extra: {
        [`POST /plans/${PLAN_ID}/threads`]: apiError(409, 'PLAN_COMMENT_LIMIT_REACHED'),
      },
    });
    await open();
    await press(screen.getByTestId('review-comment-whole'));
    fireEvent.changeText(screen.getByTestId('review-compose'), 'One more');
    await press(screen.getByText(PLAN_REVIEW.send));
    expect(screen.getByText(PLAN_REVIEW.tooMany)).toBeTruthy();
  });

  it('a pin opens its thread: reply and mark resolved through the thread routes', async () => {
    const replied = thread(T1);
    replied.comments.push({
      ...replied.comments[0]!,
      id: '00000000-0000-4000-8000-0000000cbbbb',
      author: { id: null, first_name: null, is_me: true },
      body: 'Done',
    });
    serve({
      extra: {
        [`POST /plans/${PLAN_ID}/threads/${T1}/comments`]: ok(replied, 201),
        [`POST /plans/${PLAN_ID}/threads/${T1}/resolve`]: ok({ ...replied, resolved: true }),
      },
    });
    await open();
    await press(screen.getByTestId(`plan-pin-${T1}`));
    expect(screen.getByTestId(`thread-${T1}`)).toBeTruthy();
    fireEvent.changeText(screen.getByTestId('thread-reply'), 'Done');
    await press(screen.getByTestId('thread-reply-send'));
    expect(calls('POST', `/plans/${PLAN_ID}/threads/${T1}/comments`)[0]!.body).toEqual({
      body: 'Done',
      mentions: [],
    });
    expect(screen.getAllByText('Done').length).toBeGreaterThan(0);
    await press(screen.getByTestId('thread-resolve'));
    expect(calls('POST', `/plans/${PLAN_ID}/threads/${T1}/resolve`)).toHaveLength(1);
    expect(screen.getByText(PLAN_REVIEW.reopen)).toBeTruthy();
  });

  it('approve: shows the recorded wording, then records plan_version approved', async () => {
    serve({
      extra: {
        [`POST /home-projects/${PROJECT_ID}/approvals`]: ok(
          approval({ subject_version: 3, id: '00000000-0000-4000-8000-0000000c21b1' }),
          201,
        ),
      },
    });
    await open();
    await press(screen.getByTestId('review-approve'));
    expect(screen.getByText(designApprovalWording('Our home', 3))).toBeTruthy();
    mockRoutes[`GET /home-projects/${PROJECT_ID}/approvals`] = ok({
      data: [approval({ subject_version: 3, id: '00000000-0000-4000-8000-0000000c21b1' })],
    });
    await press(screen.getByText(PLAN_REVIEW.approveConfirm));
    expect(calls('POST', `/home-projects/${PROJECT_ID}/approvals`)[0]!.body).toEqual({
      subject_kind: 'plan_version',
      subject_id: PLAN_ID,
      version: 3,
      scope: 'design',
      decision: 'approved',
      wording_version: 'design-approve-v1',
    });
    expect(screen.getByText(PLAN_REVIEW.approvedNotice(3))).toBeTruthy();
    expect(screen.getByTestId('review-decisions')).toBeTruthy();
    expect(screen.queryByTestId('review-approve')).toBeNull();
  });

  describe('PS-05: a version with an error', () => {
    const fault: PlanDetail = {
      ...homeDetail(scene),
      findings: [
        {
          rule_id: 'R1',
          severity: 'error',
          basis: 'geometric',
          message: 'The bedroom has no door.',
          element_ids: ['r1'],
          source: null,
          level_id: LEVEL,
        },
      ],
    };
    const gated = (on: boolean) => ({
      detail: fault,
      extra: { [`GET /app/features`]: flags({ project_spine: true, mvx_plan_approval_gate: on }) },
    });

    it('says what to fix at the press, asking nothing of the server', async () => {
      serve(gated(true));
      await open();
      await press(screen.getByTestId('review-approve'));
      expect(screen.getByTestId('gate-notice')).toBeTruthy();
      expect(screen.getByText('The bedroom has no door.')).toBeTruthy();
      expect(screen.queryByText(PLAN_REVIEW.approveConfirm)).toBeNull();
      expect(calls('POST', `/home-projects/${PROJECT_ID}/approvals`)).toHaveLength(0);
      // The kept findings may be out of date: a second press lets the server decide.
      await press(screen.getByTestId('review-approve'));
      expect(screen.getByText(PLAN_REVIEW.approveConfirm)).toBeTruthy();
    });

    it('asks as before while the switch is off', async () => {
      serve(gated(false));
      await open();
      await press(screen.getByTestId('review-approve'));
      expect(screen.queryByTestId('gate-notice')).toBeNull();
      expect(screen.getByText(PLAN_REVIEW.approveConfirm)).toBeTruthy();
    });
  });

  it('offline, Approve says it needs a connection and asks nothing', async () => {
    serve({});
    await open();
    act(() => emitConnection(false, false));
    await press(screen.getByTestId('review-approve'));
    expect(screen.getByText(PLAN_REVIEW.needsConnection)).toBeTruthy();
    expect(screen.queryByText(PLAN_REVIEW.approveConfirm)).toBeNull();
    act(() => emitConnection(true, true));
  });

  it('ask for changes: posts the words on the whole plan, then records rejected', async () => {
    serve({
      extra: {
        [`POST /plans/${PLAN_ID}/threads`]: ok(
          thread(T3, { anchor: { kind: 'plan' }, x_mm: null, y_mm: null }),
          201,
        ),
        [`POST /home-projects/${PROJECT_ID}/approvals`]: ok(
          approval({ subject_version: 3, decision: 'rejected' }),
          201,
        ),
      },
    });
    await open();
    await press(screen.getByTestId('review-ask-changes'));
    fireEvent.changeText(screen.getByTestId('review-compose'), 'Move the puja door');
    await press(screen.getByText(PLAN_REVIEW.changesSend));
    const order = mockCalls.filter((c) => c.method === 'POST').map((c) => c.path);
    expect(order).toEqual([`/plans/${PLAN_ID}/threads`, `/home-projects/${PROJECT_ID}/approvals`]);
    expect(calls('POST', `/plans/${PLAN_ID}/threads`)[0]!.body).toEqual({
      anchor: { kind: 'plan' },
      body: 'Move the puja door',
      mentions: [],
    });
    expect(
      (calls('POST', `/home-projects/${PROJECT_ID}/approvals`)[0]!.body as { decision: string })
        .decision,
    ).toBe('rejected');
    expect(screen.getByText(PLAN_REVIEW.changesNotice)).toBeTruthy();
  });

  it('a newer version saved meanwhile: says so and offers Reload', async () => {
    serve({
      extra: { [`POST /home-projects/${PROJECT_ID}/approvals`]: apiError(409, 'APPROVAL_STALE') },
    });
    await open();
    await press(screen.getByTestId('review-approve'));
    await press(screen.getByText(PLAN_REVIEW.approveConfirm));
    expect(screen.getByText(PLAN_REVIEW.decideStale)).toBeTruthy();
    expect(screen.getByText(PLAN_REVIEW.reload)).toBeTruthy();
  });

  it('project record switch off: no decision buttons and no approvals read', async () => {
    serve({ spine: false });
    await open();
    expect(screen.queryByTestId('review-approve')).toBeNull();
    expect(calls('GET', `/home-projects/${PROJECT_ID}/approvals`)).toHaveLength(0);
    expect(screen.queryByTestId('review-changes')).toBeNull();
    // Comments still work: they belong to the plan, not the project record.
    expect(screen.getByTestId('review-comment-spot')).toBeTruthy();
  });

  it('ask for changes, decision fails once: the retry sends only the decision', async () => {
    let fail = true;
    serve({
      extra: {
        [`POST /plans/${PLAN_ID}/threads`]: ok(
          thread(T3, { anchor: { kind: 'plan' }, x_mm: null, y_mm: null }),
          201,
        ),
        [`POST /home-projects/${PROJECT_ID}/approvals`]: () => {
          if (fail) {
            fail = false;
            return apiError(503, 'SERVICE_UNAVAILABLE')();
          }
          return ok(approval({ subject_version: 3, decision: 'rejected' }), 201)();
        },
      },
    });
    await open();
    await press(screen.getByTestId('review-ask-changes'));
    fireEvent.changeText(screen.getByTestId('review-compose'), 'Move the puja door');
    await press(screen.getByText(PLAN_REVIEW.changesSend));
    expect(screen.getByText(PLAN_REVIEW.decideFailed)).toBeTruthy();
    await press(screen.getByText(PLAN_REVIEW.changesSend));
    expect(calls('POST', `/plans/${PLAN_ID}/threads`)).toHaveLength(1);
    expect(calls('POST', `/home-projects/${PROJECT_ID}/approvals`)).toHaveLength(2);
    expect(screen.getByText(PLAN_REVIEW.changesNotice)).toBeTruthy();
  });

  it('a project editor comments but is not offered the decision', async () => {
    serve({ detail: { ...homeDetail(scene), my_role: 'editor' }, myProjectRole: 'editor' });
    await open();
    expect(screen.getByTestId('review-comment-spot')).toBeTruthy();
    expect(screen.queryByTestId('review-approve')).toBeNull();
    expect(calls('GET', `/home-projects/${PROJECT_ID}/approvals`)).toHaveLength(0);
  });

  it('the project professional is offered the decision', async () => {
    serve({ detail: { ...homeDetail(scene), my_role: 'editor' }, myProjectRole: 'professional' });
    await open();
    expect(screen.getByTestId('review-approve')).toBeTruthy();
  });

  it('the current version is an autosave: its author line still shows', async () => {
    serve({
      extra: {
        [`GET /plans/${PLAN_ID}/versions`]: ok({
          items: [{ ...version3, kind: 'autosave', note: null }],
          next_cursor: null,
        }),
      },
    });
    await open();
    expect(screen.getByTestId('review-note')).toBeTruthy();
    const v = calls('GET', `/plans/${PLAN_ID}/versions`);
    expect(new URL(v[0]!.url).searchParams.get('autosaves')).toBeNull();
  });

  it('a viewer: no comments read, no comment or decision buttons', async () => {
    serve({ detail: { ...homeDetail(scene), my_role: 'viewer' } });
    await open();
    expect(calls('GET', `/plans/${PLAN_ID}/threads`)).toHaveLength(0);
    expect(screen.getByTestId('review-comments-closed')).toBeTruthy();
    expect(screen.queryByTestId('review-comment-spot')).toBeNull();
    expect(screen.queryByTestId('review-approve')).toBeNull();
  });
});
