import { act, fireEvent, screen, within } from '@testing-library/react-native';
import { SavePlan, type Me, type PlanDetail } from '@tatva/contracts';
import type * as ReactModule from 'react';
import type * as Zod from 'zod';
import { HomeProjectScreen } from '@/components/plans/HomeProjectScreen';
import { forgetPlans } from '@/lib/plans';
import { resetLocale, setLocaleOverride } from '@/lib/i18n';
import { emitConnection, show } from '@/lib/testing/fixtures';
import { AT, homeDetail, homePlan, PLAN_ID, PROJECT_ID } from '@/lib/plan-test-fixtures';

/**
 * Design parity P2.9 (004, 005, 008 to 010, 014): the Rooms view inside the home project hub. The
 * real API client runs (`@/lib/api` is the actual module); only HTTP is replaced, by a `fetch` that
 * answers per method and path and records every request body. Every name is a TEST FIXTURE.
 */

type Reply = { status: number; body?: unknown };
type Route = (body: unknown) => Reply;
const mockRoutes: Record<string, Route> = {};
const mockCalls: { method: string; path: string; search: string; body: unknown }[] = [];
jest.mock('@/lib/api', () => {
  global.fetch = ((input: string, init?: { method?: string; body?: string }) => {
    const path = new URL(input).pathname.replace('/api/v1', '');
    const method = init?.method ?? 'GET';
    const body: unknown = init?.body ? JSON.parse(init.body) : undefined;
    mockCalls.push({ method, path, search: new URL(input).search, body });
    const r = mockRoutes[`${method} ${path}`];
    if (!r) return new Promise(() => undefined);
    const out = r(body);
    // Status 0 is a dropped connection: fetch itself rejects.
    if (out.status === 0) return Promise.reject(new TypeError('Network request failed'));
    return Promise.resolve(
      out.status === 204
        ? new Response(null, { status: 204 })
        : new Response(JSON.stringify(out.body), {
            status: out.status,
            headers: { 'content-type': 'application/json' },
          }),
    );
  }) as unknown as typeof fetch;
  return jest.requireActual<Record<string, unknown>>('@/lib/api');
});
jest.mock('@/lib/analytics', () => ({ track: jest.fn(), useScreenView: () => undefined }));
const mockPush = jest.fn<void, unknown[]>();
jest.mock('expo-router', () => {
  const React = jest.requireActual<typeof ReactModule>('react');
  return {
    router: { push: (...a: unknown[]) => mockPush(...a), replace: jest.fn(), back: jest.fn() },
    Redirect: () => null,
    useLocalSearchParams: () => ({}),
    useFocusEffect: (cb: () => void | (() => void)) => React.useEffect(cb, [cb]),
  };
});
// AHS-P08.2 (D-AHS-17): the edit and drawings entries need `phone_plan_edit` on.
let mockPhoneEdit = true;
let mockCapture = false;
let mockUpload = false;
jest.mock('@/lib/features', () => {
  const actual = jest.requireActual<Record<string, unknown>>('@/lib/features');
  return {
    ...actual,
    useFeatures: () => ({
      ...(mockPhoneEdit ? { phone_plan_edit: { state: 'on' } } : {}),
      ...(mockCapture ? { plan_site_visit: { state: 'on' } } : {}),
      ...(mockUpload ? { mvx_plan_upload_in_project: { state: 'on' } } : {}),
    }),
    useFeaturesLoaded: () => true,
  };
});
const mockShare = jest.fn<Promise<boolean>, [string, string]>(() => Promise.resolve(true));
jest.mock('@/lib/share', () => ({
  publicUrl: (p: string) => `https://tatva.test${p}`,
  shareLink: (title: string, url: string) => mockShare(title, url),
}));
const mockAuth = { state: { kind: 'signed_in', me: null as unknown as Me } };
jest.mock('@/lib/auth', () => {
  const { z } = jest.requireActual<typeof Zod>('zod');
  return { useAuth: () => mockAuth, NoContent: z.undefined() };
});

const HP = PROJECT_ID;
const SHARE = '00000000-0000-4000-8000-000000005101';
const TOKEN = 'A'.repeat(20) + '_' + 'b'.repeat(22);
const ok = (body: unknown) => () => ({ status: 200, body });
const apiError = (status: number, code: string) => () => ({
  status,
  body: { error: { code, message: 'x', details: {}, request_id: 'r' } },
});

const hubPlan = {
  id: PLAN_ID,
  title: 'Our home',
  current_version: 3,
  status: 'rule_checked' as const,
  errors: 0,
  warnings: 1,
  updated_at: AT,
  project_id: HP,
  based_on_plan_id: null,
};

function serve({
  role = 'owner',
  plans = [hubPlan],
  detail = homeDetail(homePlan('user')),
  extra = {},
}: {
  role?: 'owner' | 'viewer';
  plans?: (typeof hubPlan)[];
  detail?: PlanDetail;
  extra?: Record<string, Route>;
} = {}) {
  for (const k of Object.keys(mockRoutes)) delete mockRoutes[k];
  const people =
    role === 'owner'
      ? [
          {
            role: 'owner',
            status: 'owner',
            first_name: 'Ananya',
            phone_last4: null,
            is_me: true,
            plans: [],
          },
        ]
      : [
          {
            role: 'owner',
            status: 'owner',
            first_name: 'Ananya',
            phone_last4: null,
            is_me: false,
            plans: [],
          },
          {
            role: 'viewer',
            status: 'active',
            first_name: 'Ravi',
            phone_last4: null,
            is_me: true,
            plans: [],
          },
        ];
  Object.assign(mockRoutes, {
    [`GET /home-projects/${HP}/people`]: ok({ project_id: HP, people }),
    [`GET /home-projects/${HP}/steps`]: ok({ project_id: HP, items: [], max: 100 }),
    [`GET /home-projects/${HP}`]: ok({
      id: HP,
      name: 'TEST Rao residence',
      archived: false,
      plan_count: plans.length,
      updated_at: AT,
      cover: null,
      brief: null,
      requirements: null,
      design: null,
      plans,
    }),
    [`GET /home-projects/${HP}/jobs`]: ok({ data: [] }),
    [`GET /home-projects/${HP}/approvals`]: ok({ data: [] }),
    [`GET /home-projects/${HP}/requirements`]: ok({ plan_id: null, version: null, rows: [] }),
    [`GET /plans/${PLAN_ID}`]: ok(detail),
    [`GET /plans/${PLAN_ID}/room-links`]: ok({ items: [] }),
    [`GET /plans/${PLAN_ID}/locks`]: ok({ items: [] }),
    [`GET /rate-cards`]: apiError(404, 'NOT_FOUND'),
    ...extra,
  });
}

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

async function openRooms() {
  show(<HomeProjectScreen id={HP} name="TEST Rao residence" />);
  await flush();
  await press(screen.getByRole('tab', { name: 'Rooms' }));
  await flush();
}

describe('Rooms in the project hub (P2.9)', () => {
  jest.setTimeout(240_000);
  beforeEach(() => {
    mockPush.mockReset();
    mockShare.mockClear();
    mockCalls.length = 0;
    forgetPlans();
  });

  it('004: lists the current plan rooms read from GET /plans/:id', async () => {
    serve();
    await openRooms();
    expect(mockCalls.some((c) => c.method === 'GET' && c.path === `/plans/${PLAN_ID}`)).toBe(true);
    expect(screen.getByTestId('mode-body-rooms')).toBeTruthy();
    expect(screen.getByTestId('rooms-title').props.children).toBe('Rooms 4');
    for (const n of ['Kitchen', 'Bedroom 1', 'Bedroom 2', 'Living room'])
      expect(screen.getByText(n)).toBeTruthy();
    expect(screen.getByTestId('rooms-add')).toBeTruthy();
    expect(screen.queryByTestId('rooms-view-only')).toBeNull();
  });

  it('PS-06: asks for the plan label only with the upload switch on, and shows it', async () => {
    mockUpload = true;
    const plans = [{ ...hubPlan, plan_label: 'Level 2: Sizes not measured' }];
    const route = `GET /home-projects/${HP}`;
    serve();
    const hub = mockRoutes[route]!(undefined).body as object;
    mockRoutes[route] = ok({ ...hub, plans });
    await openRooms();
    expect(screen.getByTestId('rooms-plan-label').props.children).toBe(
      'Level 2: Sizes not measured',
    );
    expect(mockCalls.find((c) => c.path === `/home-projects/${HP}`)?.search).toBe(
      '?include=plan_label',
    );
    mockUpload = false;
  });

  it('PS-06 FR-1: "Upload a plan" into this project, with and without a plan, for an editor only', async () => {
    mockUpload = true;
    for (const plans of [[hubPlan], []]) {
      mockPush.mockReset();
      serve({ plans });
      const { unmount } = show(<HomeProjectScreen id={HP} name="TEST Rao residence" />);
      await flush();
      await press(screen.getByRole('tab', { name: 'Rooms' }));
      await flush();
      await press(screen.getByTestId('rooms-upload-plan'));
      expect(mockPush).toHaveBeenCalledWith({
        pathname: '/plans/upload',
        params: { project: HP },
      });
      unmount();
    }
    // An archived project takes no new plan.
    serve();
    const route = `GET /home-projects/${HP}`;
    mockRoutes[route] = ok({ ...(mockRoutes[route]!(undefined).body as object), archived: true });
    const shelved = show(<HomeProjectScreen id={HP} name="TEST Rao residence" />);
    await flush();
    await press(screen.getByRole('tab', { name: 'Rooms' }));
    await flush();
    expect(screen.queryByTestId('rooms-upload-plan')).toBeNull();
    shelved.unmount();
    serve({ role: 'viewer' });
    const viewer = show(<HomeProjectScreen id={HP} name="TEST Rao residence" />);
    await flush();
    await press(screen.getByRole('tab', { name: 'Rooms' }));
    await flush();
    expect(screen.queryByTestId('rooms-upload-plan')).toBeNull();
    viewer.unmount();
    mockUpload = false;
    serve();
    await openRooms();
    expect(screen.queryByTestId('rooms-upload-plan')).toBeNull();
  });

  it('a project with no plan shows a real empty state', async () => {
    serve({ plans: [] });
    await openRooms();
    expect(screen.getByTestId('rooms-no-plan')).toBeTruthy();
    expect(mockCalls.some((c) => c.path.startsWith('/plans/'))).toBe(false);
    // The owner is never told "View only" while there is no plan to read a role from.
    expect(screen.queryByTestId('rooms-view-only')).toBeNull();
  });

  it('a plan not shared with the caller (404) says so, without a retry loop', async () => {
    serve({ extra: { [`GET /plans/${PLAN_ID}`]: apiError(404, 'NOT_FOUND') } });
    await openRooms();
    expect(
      screen.getByText('This plan is not shared with you, so its rooms are not shown.'),
    ).toBeTruthy();
    expect(screen.queryByTestId('rooms-view-only')).toBeNull();
    expect(screen.queryByText('Try again')).toBeNull();
  });

  it('offline mid-session: the rooms of the plan last opened, with Add disabled', async () => {
    serve();
    const first = show(<HomeProjectScreen id={HP} name="TEST Rao residence" />);
    await flush();
    await press(screen.getByRole('tab', { name: 'Rooms' }));
    await flush();
    first.unmount();
    mockRoutes[`GET /plans/${PLAN_ID}`] = () => ({ status: 0 });
    try {
      await openRooms();
      // The connection store listens only while a screen is mounted, so the drop comes now.
      await act(async () => {
        emitConnection(false, false);
        await Promise.resolve();
      });
      await flush();
      expect(
        screen.getByText("You're offline. Showing the rooms of the last plan you opened."),
      ).toBeTruthy();
      expect(screen.getByTestId('rooms-title').props.children).toBe('Rooms 4');
      expect(screen.getByTestId('rooms-add').props.accessibilityState).toMatchObject({
        disabled: true,
      });
    } finally {
      emitConnection(true, true);
    }
  });

  it('005: Add a room runs the engine and saves a new version with PUT /plans/:id', async () => {
    const before = homeDetail(homePlan('user'));
    serve({
      detail: before,
      extra: {
        [`PUT /plans/${PLAN_ID}`]: (body) => {
          const b = body as SavePlan;
          return {
            status: 200,
            body: { ...before, current_version: 4, scene: b.scene, findings: [] },
          };
        },
      },
    });
    await openRooms();
    await press(screen.getByTestId('rooms-add'));
    expect(screen.getByTestId('add-room-sheet')).toBeTruthy();
    // 005: a page of its own, with the project under the title and Save in the bar.
    expect(screen.getByRole('header', { name: 'Add a room' })).toBeTruthy();
    expect(
      within(screen.getByTestId('add-room-sheet')).getByTestId('app-bar-subtitle'),
    ).toHaveTextContent('TEST Rao residence');
    expect(screen.getByRole('button', { name: 'Save' })).toBeTruthy();
    // The project is read only in the form.
    expect(screen.getByTestId('add-room-project').props.value).toBe('TEST Rao residence');
    fireEvent.changeText(screen.getByTestId('add-room-name'), 'TEST Puja room');
    await press(screen.getByTestId('add-room-type-pooja'));
    const living = before.scene.rooms.find((r) => r.name === 'Living room')!;
    await press(screen.getByTestId(`add-room-near-${living.id}`));
    await press(screen.getByTestId('add-room-save'));
    await flush();
    const put = mockCalls.find((c) => c.method === 'PUT');
    expect(put?.path).toBe(`/plans/${PLAN_ID}`);
    // The body passes the server's own check (`ZodPipe(SavePlan)` on PUT /plans/:id).
    const body = SavePlan.parse(put!.body);
    expect(body.base_version).toBe(3);
    expect(body.kind).toBe('save');
    const rooms = (body.scene as PlanDetail['scene']).rooms;
    expect(rooms).toHaveLength(before.scene.rooms.length + 1);
    expect(rooms.some((r) => r.name === 'TEST Puja room' && r.type === 'pooja')).toBe(true);
    // The list now reads the saved version.
    expect(screen.getByTestId('rooms-title').props.children).toBe('Rooms 5');
    expect(screen.getByText('TEST Puja room added to the plan.')).toBeTruthy();
  });

  it('a version conflict (409) closes the form, says so and reads the plan again', async () => {
    serve({ extra: { [`PUT /plans/${PLAN_ID}`]: apiError(409, 'DESIGN_VERSION_CONFLICT') } });
    await openRooms();
    const reads = () =>
      mockCalls.filter((c) => c.method === 'GET' && c.path === `/plans/${PLAN_ID}`).length;
    const first = reads();
    await press(screen.getByTestId('rooms-add'));
    await press(screen.getByTestId('add-room-type-pooja'));
    await press(screen.getByTestId('add-room-save'));
    await flush();
    expect(screen.queryByTestId('add-room-sheet')).toBeNull();
    expect(
      screen.getByText(
        'Someone saved this plan a moment ago. The rooms are loaded again; try once more.',
      ),
    ).toBeTruthy();
    expect(reads()).toBe(first + 1);
  });

  describe('004, 014: room photos', () => {
    const [first] = homePlan('user').rooms;
    const capture = (cover: boolean) => ({
      plan_id: PLAN_ID,
      plan_title: 'Our home',
      my_role: 'owner',
      owner_first_name: 'Ananya',
      rooms: homePlan('user').rooms.map((r) => ({
        room_id: r.id,
        name: r.name,
        room_type: r.type,
        photo_count: cover && r.id === first!.id ? 1 : 0,
        cover:
          cover && r.id === first!.id
            ? { file_id: SHARE, url: null, path: '/files/x/content?s=1', added_at: AT }
            : null,
        length_mm: null,
        width_mm: null,
        size_state: null,
      })),
    });
    afterEach(() => {
      mockCapture = false;
    });

    it('a room with a site photo shows it; one that does not load goes back to the icon', async () => {
      mockCapture = true;
      serve({ extra: { [`GET /plans/${PLAN_ID}/site-capture`]: ok(capture(true)) } });
      await openRooms();
      await flush();
      const thumb = within(screen.getByTestId(`rooms-row-${first!.id}`)).getByTestId('room-thumb');
      expect((thumb.props.source as { uri: string }[])[0]!.uri).toContain('/files/x/content?s=1');
      expect(screen.getAllByTestId('room-thumb')).toHaveLength(1);
      fireEvent(thumb, 'error');
      expect(screen.queryByTestId('room-thumb')).toBeNull();
    });

    it('no photo yet, or site capture off: plain rows, and off asks the server nothing', async () => {
      mockCapture = true;
      serve({ extra: { [`GET /plans/${PLAN_ID}/site-capture`]: ok(capture(false)) } });
      await openRooms();
      await flush();
      expect(screen.queryByTestId('room-thumb')).toBeNull();
      screen.unmount();
      mockCapture = false;
      mockCalls.length = 0;
      serve();
      await openRooms();
      await flush();
      expect(mockCalls.some((c) => c.path.endsWith('/site-capture'))).toBe(false);
    });
  });

  it('005: closing says it does not save, and nothing is sent', async () => {
    serve();
    await openRooms();
    await press(screen.getByTestId('rooms-add'));
    fireEvent.changeText(screen.getByTestId('add-room-name'), 'TEST Puja room');
    await press(screen.getByLabelText('Close without saving'));
    expect(screen.queryByTestId('add-room-sheet')).toBeNull();
    expect(mockCalls.some((c) => c.method === 'PUT')).toBe(false);
  });

  it('005: a connection lost while it is open turns Save off and says why', async () => {
    serve();
    await openRooms();
    await press(screen.getByTestId('rooms-add'));
    act(() => emitConnection(false, false));
    const page = within(screen.getByTestId('add-room-sheet'));
    expect(page.getByText("You're offline. Connect to add a room.")).toBeTruthy();
    expect(page.getByTestId('add-room-save')).toBeDisabled();
    act(() => emitConnection(true, true));
  });

  it('only one of width and depth is refused before anything is sent', async () => {
    serve();
    await openRooms();
    await press(screen.getByTestId('rooms-add'));
    // The unit is drawn as text, never a bare string (the phone shows nothing for those).
    expect(screen.getAllByText('ft')).toHaveLength(2);
    fireEvent.changeText(screen.getByTestId('add-room-width'), '10');
    await press(screen.getByTestId('add-room-save'));
    await flush();
    expect(
      screen.getByText('Give both the width and the depth, or leave both empty.'),
    ).toBeTruthy();
    expect(mockCalls.some((c) => c.method === 'PUT')).toBe(false);
  });

  it('008 to 010: a room opens its sheet with its size and the lines counted for it', async () => {
    serve();
    await openRooms();
    const kitchen = homePlan('user').rooms.find((r) => r.name === 'Kitchen')!;
    await press(screen.getByTestId(`rooms-row-${kitchen.id}`));
    await flush();
    expect(screen.getByTestId('room-sheet')).toBeTruthy();
    expect(screen.getByText('TEST Rao residence. Our home, version 3')).toBeTruthy();
    expect(screen.getByText('Items in the kitchen')).toBeTruthy();
    expect(Number(screen.getByTestId('room-estimate-count').props.children)).toBeGreaterThan(0);
    expect(screen.getByTestId('room-estimate-label')).toHaveTextContent('Estimate, not a quote');
    // No rupee figure without a published rate card (404 here).
    expect(screen.queryByTestId('estimate-band')).toBeNull();
    await press(screen.getByTestId('room-sheet-plan'));
    expect(mockPush).toHaveBeenCalledWith(`/plans/${PLAN_ID}`);
  });

  it('014: a viewer sees "View only. Shared by" the owner, and no Add or Share', async () => {
    serve({ role: 'viewer', detail: { ...homeDetail(homePlan('user')), my_role: 'viewer' } });
    await openRooms();
    expect(screen.getByTestId('rooms-view-only')).toBeTruthy();
    expect(screen.getByText('Shared by Ananya', { exact: false })).toBeTruthy();
    expect(screen.queryByTestId('rooms-add')).toBeNull();
    expect(screen.queryByTestId('rooms-share')).toBeNull();
  });

  it('014: the owner makes a view-only link (POST /plans/:id/shares) and shares its URL', async () => {
    let links: { id: string; created_at: string; expires_at: string | null }[] = [];
    serve({
      extra: {
        [`GET /plans/${PLAN_ID}/shares`]: () => ({
          status: 200,
          body: {
            links,
            members: [],
            conversations: [],
            limits: { members_per_plan: 10, links_per_plan: 5 },
          },
        }),
        [`POST /plans/${PLAN_ID}/shares`]: () => {
          links = [{ id: SHARE, created_at: AT, expires_at: '2026-12-16T08:00:00.000Z' }];
          return {
            status: 201,
            body: { share_id: SHARE, token: TOKEN, expires_at: '2026-12-16T08:00:00.000Z' },
          };
        },
        [`DELETE /plans/${PLAN_ID}/shares/${SHARE}`]: () => {
          links = [];
          return { status: 204 };
        },
      },
    });
    await openRooms();
    await press(screen.getByTestId('rooms-share'));
    await flush();
    expect(screen.getByText('No live links.')).toBeTruthy();
    await press(screen.getByTestId('rooms-share-make'));
    await flush();
    const post = mockCalls.find((c) => c.method === 'POST');
    expect(post?.path).toBe(`/plans/${PLAN_ID}/shares`);
    expect(post?.body).toEqual({ expiry: '30_days' });
    expect(mockShare).toHaveBeenCalledWith(
      'Our home, view only',
      `https://tatva.test/studio/plan/shared/${TOKEN}`,
    );
    expect(screen.getByText('1 link is live')).toBeTruthy();
    await press(screen.getByTestId(`rooms-share-stop-${SHARE}`));
    await flush();
    expect(mockCalls.some((c) => c.method === 'DELETE')).toBe(true);
    expect(screen.getByText('That link no longer opens the plan.')).toBeTruthy();
  });

  it('P4.1: the owner opens Edit plan and Drawings', async () => {
    serve();
    await openRooms();
    await press(screen.getByTestId('rooms-edit-plan'));
    expect(mockPush).toHaveBeenCalledWith(`/plans/edit/${PLAN_ID}`);
    await press(screen.getByTestId('rooms-drawings'));
    expect(mockPush).toHaveBeenCalledWith(`/plans/drawings/${PLAN_ID}`);
  });

  it('P4.1: a viewer has no Edit plan', async () => {
    serve({ role: 'viewer', detail: { ...homeDetail(homePlan('user')), my_role: 'viewer' } });
    await openRooms();
    expect(screen.queryByTestId('rooms-edit-plan')).toBeNull();
    expect(screen.getByTestId('rooms-drawings')).toBeTruthy();
  });

  it('AHS-P08.2: with phone_plan_edit off, the owner sees neither Edit plan nor Drawings', async () => {
    mockPhoneEdit = false;
    try {
      serve();
      await openRooms();
      expect(screen.queryByTestId('rooms-edit-plan')).toBeNull();
      expect(screen.queryByTestId('rooms-drawings')).toBeNull();
    } finally {
      mockPhoneEdit = true;
    }
  });
});

describe('Hindi (P3.1, screen 115): Rooms in the hub', () => {
  jest.setTimeout(240_000);
  beforeEach(() => {
    mockCalls.length = 0;
    forgetPlans();
  });
  afterEach(() => resetLocale());

  it('the Rooms mode reads in Hindi; room names from the plan stay as written', async () => {
    await setLocaleOverride('hi');
    serve();
    show(<HomeProjectScreen id={HP} name="TEST Rao residence" />);
    await flush();
    await press(screen.getByRole('tab', { name: 'कमरे' }));
    await flush();
    expect(screen.getByTestId('rooms-title').props.children).toBe('कमरे 4');
    for (const n of ['Kitchen', 'Bedroom 1', 'Bedroom 2', 'Living room'])
      expect(screen.getByText(n)).toBeTruthy();
  });
});
