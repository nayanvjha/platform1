import { act, fireEvent, screen } from '@testing-library/react-native';
import {
  AddCaptureMeasurement,
  SiteCaptureList,
  SiteCaptureRoom,
  type CaptureMeasurement,
  type Me,
} from '@tatva/contracts';
import type * as ReactModule from 'react';
import { AppState } from 'react-native';
import type * as RN from 'react-native';
import type * as Zod from 'zod';
import { ProjectRooms } from '@/components/projects/ProjectRooms';
import { forgetPlans } from '@/lib/plans';
import { AT, homeDetail, homePlan, PLAN_ID, PROJECT_ID } from '@/lib/plan-test-fixtures';
import { measurementBody, mm, previewState, readMm, sizeWords } from '@/lib/site-capture';
import { show } from '@/lib/testing/fixtures';
import { MeasurementSheet } from './MeasurementSheet';
import { SiteCaptureGate } from './SiteCaptureGate';
import { CHECK_EVERY_MS, SiteCaptureRoomScreen } from './SiteCaptureRoomScreen';
import { SiteCaptureRooms } from './SiteCaptureRooms';

/**
 * Design parity P2.10 (106 to 111): site capture. The real API client runs; only HTTP is replaced
 * by a `fetch` that answers per method and path and records every request body. The photo picker
 * and the native storage transfer (`uploadFile`) are replaced, since they need a device. Every
 * name is a TEST FIXTURE.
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
jest.mock('@/lib/analytics', () => ({ track: jest.fn(), useScreenView: () => undefined }));
const mockPush = jest.fn<void, unknown[]>();
jest.mock('expo-router', () => {
  const React = jest.requireActual<typeof ReactModule>('react');
  const { Text } = jest.requireActual<typeof RN>('react-native');
  return {
    router: { push: (...a: unknown[]) => mockPush(...a), replace: jest.fn(), back: jest.fn() },
    Redirect: ({ href }: { href: string }) => React.createElement(Text, null, `redirect ${href}`),
    useLocalSearchParams: () => ({}),
    useFocusEffect: (cb: () => void | (() => void)) => React.useEffect(cb, [cb]),
  };
});
const mockFeatures: { flags: Record<string, { state: string; missing: string[] }> } = { flags: {} };
let mockLoaded = true;
jest.mock('@/lib/features', () => {
  const actual = jest.requireActual<Record<string, unknown>>('@/lib/features');
  return { ...actual, useFeatures: () => mockFeatures.flags, useFeaturesLoaded: () => mockLoaded };
});
jest.mock('@/lib/share', () => ({
  publicUrl: (p: string) => `https://tatva.test${p}`,
  shareLink: jest.fn(() => Promise.resolve(true)),
}));
const mockAuth = { state: { kind: 'signed_in', me: null as unknown as Me } };
jest.mock('@/lib/auth', () => {
  const { z } = jest.requireActual<typeof Zod>('zod');
  return { useAuth: () => mockAuth, NoContent: z.undefined() };
});
const mockPick = jest.fn<Promise<unknown>, [string]>();
jest.mock('@/lib/room-photo', () => ({ pickRoomPhoto: (s: string) => mockPick(s) }));
type UploadOpts = {
  onPhase?: (p: string) => void;
  onProgress?: (n: number) => void;
  onPrepared?: (p: unknown) => void;
};
const mockUpload = jest.fn<Promise<{ fileId: string }>, [unknown, string, UploadOpts]>();
jest.mock('@/lib/upload', () => {
  const actual = jest.requireActual<Record<string, unknown>>('@/lib/upload');
  return {
    ...actual,
    uploadFile: (p: unknown, purpose: string, o: UploadOpts) => mockUpload(p, purpose, o),
  };
});

const ROOMS = homeDetail(homePlan('user')).scene.rooms;
const LIVING = ROOMS[0]!;
const OTHER = ROOMS[1]!;
const FILE = '00000000-0000-4000-8000-00000000f101';
const MID = '00000000-0000-4000-8000-00000000a101';
const ok = (body: unknown) => () => ({ status: 200, body });
const created = (body: unknown) => () => ({ status: 201, body });
const apiError = (status: number, code: string) => () => ({
  status,
  body: { error: { code, message: 'x', details: {}, request_id: 'r' } },
});

function measurement(over: Partial<CaptureMeasurement> = {}): CaptureMeasurement {
  return {
    id: MID,
    kind: 'length',
    label: null,
    value_mm: 4_200,
    method: 'tape',
    on_site_confirmed: true,
    state: 'site_verified',
    note: null,
    measured_by: 'Ananya',
    measured_at: AT,
    ...over,
  };
}

const header = (role: 'owner' | 'viewer') => ({
  plan_id: PLAN_ID,
  plan_title: 'TEST Rao residence',
  my_role: role,
  owner_first_name: 'Ananya',
});

function list(role: 'owner' | 'viewer' = 'owner'): SiteCaptureList {
  return SiteCaptureList.parse({
    ...header(role),
    rooms: [
      {
        room_id: LIVING.id,
        name: LIVING.name,
        room_type: LIVING.type,
        photo_count: 3,
        cover: { file_id: FILE, url: null, path: `/files/${FILE}/content?x=1`, added_at: AT },
        length_mm: 4_200,
        width_mm: 3_600,
        size_state: 'site_verified',
      },
      {
        room_id: OTHER.id,
        name: OTHER.name,
        room_type: OTHER.type,
        photo_count: 0,
        cover: null,
        length_mm: null,
        width_mm: null,
        size_state: null,
      },
    ],
  });
}

function room(
  role: 'owner' | 'viewer' = 'owner',
  over: Partial<SiteCaptureRoom> = {},
): SiteCaptureRoom {
  return SiteCaptureRoom.parse({
    ...header(role),
    room_id: LIVING.id,
    name: LIVING.name,
    room_type: LIVING.type,
    photos: [],
    measurements: [
      measurement(),
      measurement({
        id: '00000000-0000-4000-8000-00000000a102',
        kind: 'width',
        value_mm: 3_600,
        method: 'laser',
        on_site_confirmed: false,
        state: 'estimated',
      }),
    ],
    note: null,
    limits: { photos_per_room: 20, measurements_per_room: 40 },
    ...over,
  });
}

const BASE = `/plans/${PLAN_ID}/site-capture`;
const ROOM = `${BASE}/rooms/${LIVING.id}`;

function serve(extra: Record<string, Route> = {}) {
  for (const k of Object.keys(mockRoutes)) delete mockRoutes[k];
  Object.assign(mockRoutes, {
    [`GET ${BASE}`]: ok(list()),
    [`GET ${ROOM}`]: ok(room()),
    [`GET /plans/${PLAN_ID}`]: ok(homeDetail(homePlan('user'))),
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
const on = () => {
  mockFeatures.flags = { plan_site_visit: { state: 'on', missing: [] } };
};
const off = () => {
  mockFeatures.flags = {};
};

describe('site capture helpers (P2.10)', () => {
  it('writes sizes the way the reference does and reads typed millimetres', () => {
    expect(mm(4200)).toBe('4 200 mm');
    expect(sizeWords(4200, 3600)).toBe('4 200 by 3 600 mm');
    expect(sizeWords(4200, null)).toBeNull();
    expect(readMm('3 200')).toBe(3200);
    expect(readMm('3,200 mm')).toBe(3200);
    expect(readMm('3.5')).toBeNull();
    expect(readMm('0')).toBeNull();
  });

  it('previews the state with the server rule (D-TB-03)', () => {
    expect(previewState('tape', true)).toBe('site_verified');
    expect(previewState('laser', false)).toBe('estimated');
    expect(previewState('assumed', true)).toBe('estimated');
  });

  it('builds a body the contract accepts, with a name only where one is needed', () => {
    const base = { value: '4 200', method: 'tape', onSite: true, note: '' } as const;
    const length = measurementBody({ ...base, kind: 'length', label: 'ignored' });
    expect(length).toEqual({
      ok: true,
      body: { kind: 'length', value_mm: 4200, method: 'tape', on_site_confirmed: true },
    });
    if (length.ok) expect(AddCaptureMeasurement.safeParse(length.body).success).toBe(true);
    expect(measurementBody({ ...base, kind: 'wall', label: ' ' })).toEqual({
      ok: false,
      reason: 'label',
    });
    expect(measurementBody({ ...base, kind: 'length', label: '', value: 'x' })).toEqual({
      ok: false,
      reason: 'value',
    });
  });
});

describe('site capture screens (P2.10)', () => {
  jest.setTimeout(120_000);
  beforeEach(() => {
    mockPush.mockReset();
    mockPick.mockReset();
    mockUpload.mockReset();
    mockCalls.length = 0;
    mockLoaded = true;
    forgetPlans();
    on();
  });

  it('is unreachable while plan_site_visit is off: the gate goes home and the hub has no entry', async () => {
    off();
    serve();
    show(
      <SiteCaptureGate>
        <SiteCaptureRooms planId={PLAN_ID} />
      </SiteCaptureGate>,
    );
    await flush();
    expect(screen.getByText('redirect /')).toBeTruthy();
    expect(mockCalls.some((c) => c.path.startsWith(BASE))).toBe(false);

    screen.unmount();
    show(
      <ProjectRooms
        projectName="TEST Rao residence"
        plans={[
          {
            id: PLAN_ID,
            title: 'Our home',
            current_version: 3,
            status: 'rule_checked',
            errors: 0,
            warnings: 1,
            updated_at: AT,
            project_id: PROJECT_ID,
            based_on_plan_id: null,
          },
        ]}
        viewOnly={false}
        ownerName="Ananya"
      />,
    );
    await flush();
    expect(screen.getByTestId('rooms-list')).toBeTruthy();
    expect(screen.queryByTestId('rooms-capture')).toBeNull();
  });

  it('the gate waits for the features answer before deciding', async () => {
    mockLoaded = false;
    off();
    serve();
    show(
      <SiteCaptureGate>
        <SiteCaptureRooms planId={PLAN_ID} />
      </SiteCaptureGate>,
    );
    await flush();
    expect(screen.queryByText('redirect /')).toBeNull();
    expect(screen.queryByTestId('capture-rooms')).toBeNull();
  });

  it('with the switch on the hub shows the entry, which opens the capture route', async () => {
    serve();
    show(
      <ProjectRooms
        projectName="TEST Rao residence"
        plans={[
          {
            id: PLAN_ID,
            title: 'Our home',
            current_version: 3,
            status: 'rule_checked',
            errors: 0,
            warnings: 1,
            updated_at: AT,
            project_id: PROJECT_ID,
            based_on_plan_id: null,
          },
        ]}
        viewOnly={false}
        ownerName="Ananya"
      />,
    );
    await flush();
    await press(screen.getByTestId('rooms-capture'));
    expect(mockPush).toHaveBeenCalledWith(`/plans/capture/${PLAN_ID}`);
  });

  it('106: lists the rooms from GET /plans/:id/site-capture with size, photos and state', async () => {
    serve();
    show(
      <SiteCaptureGate>
        <SiteCaptureRooms planId={PLAN_ID} />
      </SiteCaptureGate>,
    );
    await flush();
    expect(mockCalls.some((c) => c.method === 'GET' && c.path === BASE)).toBe(true);
    expect(screen.getByText(LIVING.name)).toBeTruthy();
    expect(screen.getByText('4 200 by 3 600 mm')).toBeTruthy();
    expect(screen.getByText('3 photos')).toBeTruthy();
    expect(screen.getByText('0 photos')).toBeTruthy();
    expect(screen.getByTestId('state-site_verified')).toBeTruthy();
    expect(screen.getByTestId('state-none')).toBeTruthy();
    expect(
      screen.getByText('Sizes come only from what you measure. Photos never set a size.'),
    ).toBeTruthy();
    expect(screen.queryByTestId('capture-view-only')).toBeNull();
    await press(screen.getByTestId(`capture-room-${LIVING.id}`));
    expect(mockPush).toHaveBeenCalledWith(`/plans/capture/${PLAN_ID}/${LIVING.id}`);
  });

  it('107: "Add a room" reuses the hub sheet and saves a new plan version with PUT /plans/:id', async () => {
    const saved = homeDetail(homePlan('user'));
    serve({
      [`PUT /plans/${PLAN_ID}`]: (body) => {
        const scene = (body as { scene: typeof saved.scene }).scene;
        return { status: 200, body: { ...saved, current_version: 4, scene } };
      },
    });
    show(<SiteCaptureRooms planId={PLAN_ID} />);
    await flush();
    await press(screen.getByTestId('capture-add-room'));
    await flush();
    expect(screen.getByTestId('add-room-sheet')).toBeTruthy();
    fireEvent.changeText(screen.getByTestId('add-room-name'), "TEST Aryan's room");
    await press(screen.getByTestId('add-room-type-pooja'));
    await press(screen.getByTestId(`add-room-near-${LIVING.id}`));
    await press(screen.getByTestId('add-room-save'));
    await flush();
    const put = mockCalls.find((c) => c.method === 'PUT' && c.path === `/plans/${PLAN_ID}`);
    expect(put).toBeTruthy();
    const names = (put!.body as { scene: { rooms: { name: string }[] } }).scene.rooms.map(
      (r) => r.name,
    );
    expect(names).toContain("TEST Aryan's room");
    // The list is read again after the save.
    expect(mockCalls.filter((c) => c.method === 'GET' && c.path === BASE).length).toBe(2);
  });

  it('111: a viewer sees "View only. Shared by", no add button and no edit controls', async () => {
    serve({ [`GET ${BASE}`]: ok(list('viewer')), [`GET ${ROOM}`]: ok(room('viewer')) });
    show(<SiteCaptureRooms planId={PLAN_ID} />);
    await flush();
    expect(screen.getByTestId('capture-view-only')).toBeTruthy();
    expect(screen.getByText(/Shared by Ananya/)).toBeTruthy();
    expect(screen.queryByTestId('capture-add-room')).toBeNull();
    expect(mockCalls.some((c) => c.path === `/plans/${PLAN_ID}`)).toBe(false);

    screen.unmount();
    show(<SiteCaptureRoomScreen planId={PLAN_ID} roomId={LIVING.id} />);
    await flush();
    expect(screen.getByTestId('capture-measurement-length')).toBeTruthy();
    expect(screen.queryByTestId('capture-take-photos')).toBeNull();
    expect(screen.queryByTestId('capture-add-measurement')).toBeNull();
    expect(screen.queryByTestId('capture-add-height')).toBeNull();
    expect(screen.getByTestId('capture-note-read')).toBeTruthy();
  });

  it('a 404 (switched off on the server) is a plain message, not a retry loop', async () => {
    serve({ [`GET ${BASE}`]: apiError(404, 'NOT_FOUND') });
    show(<SiteCaptureRooms planId={PLAN_ID} />);
    await flush();
    expect(screen.getByText('Site capture is not available for this plan.')).toBeTruthy();
    expect(screen.queryByText('Try again')).toBeNull();
  });

  it('108: shows the room sizes with who measured them, and "Add" for a missing height', async () => {
    serve();
    show(<SiteCaptureRoomScreen planId={PLAN_ID} roomId={LIVING.id} />);
    await flush();
    expect(mockCalls.some((c) => c.method === 'GET' && c.path === ROOM)).toBe(true);
    expect(screen.getByText('4 200 mm')).toBeTruthy();
    expect(screen.getByText('3 600 mm')).toBeTruthy();
    expect(screen.getAllByText(/^by Ananya, /).length).toBe(2);
    expect(screen.getByTestId('capture-size-height')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Add height' })).toBeTruthy();
    expect(screen.getByTestId('app-bar-subtitle')).toHaveTextContent('TEST Rao residence');
    expect(screen.getByRole('button', { name: 'Back to rooms' })).toBeTruthy();
    // The weaker of length and width.
    expect(screen.getAllByTestId('state-estimated').length).toBeGreaterThan(0);
  });

  it('a photo still being checked is looked at again until it can be shown', async () => {
    Object.defineProperty(AppState, 'currentState', { value: 'active', configurable: true });
    jest.useFakeTimers({ doNotFake: ['setImmediate', 'nextTick'] });
    // The answer is read in real ticks after each fake wait.
    const pass = (ms: number) =>
      act(async () => {
        await jest.advanceTimersByTimeAsync(ms);
        for (let i = 0; i < 20; i += 1) await new Promise((r) => setImmediate(r));
      });
    const photo = (path: string | null) => ({ file_id: FILE, url: null, path, added_at: AT });
    let now = room('owner', { photos: [photo(null)] });
    serve({ [`GET ${ROOM}`]: () => ({ status: 200, body: now }) });
    show(<SiteCaptureRoomScreen planId={PLAN_ID} roomId={LIVING.id} />);
    await pass(50);
    expect(screen.getByLabelText('Photo 1 of 1, checking photo')).toBeTruthy();
    now = room('owner', { photos: [photo(`/files/${FILE}/content?x=1`)] });
    await pass(CHECK_EVERY_MS + 50);
    expect(screen.queryByLabelText('Photo 1 of 1, checking photo')).toBeNull();
    const asked = mockCalls.length;
    await pass(CHECK_EVERY_MS * 3);
    expect(mockCalls.length).toBe(asked);
    jest.useRealTimers();
  });

  it('109: saves a height with POST .../measurements; the preview follows the method', async () => {
    const after = room('owner', {
      measurements: [
        ...room().measurements,
        measurement({
          id: '00000000-0000-4000-8000-00000000a103',
          kind: 'height',
          value_mm: 2_850,
        }),
      ],
    });
    serve({ [`POST ${ROOM}/measurements`]: created(after) });
    show(<SiteCaptureRoomScreen planId={PLAN_ID} roomId={LIVING.id} />);
    await flush();
    await press(screen.getByTestId('capture-add-height'));
    await flush();
    expect(screen.getByTestId('measure-sheet')).toBeTruthy();
    expect(screen.getByTestId('measure-preview-state').props.accessibilityLabel).toBe(
      'Site verified',
    );
    await press(screen.getByRole('radio', { name: 'My best guess' }));
    expect(screen.getByTestId('measure-preview-state').props.accessibilityLabel).toBe('Estimated');
    await press(screen.getByRole('radio', { name: 'Tape' }));
    // Nothing typed: a plain reason, nothing sent.
    await press(screen.getByTestId('measure-save'));
    expect(screen.getByText('Type the size in millimetres, from 1 to 100 000.')).toBeTruthy();
    fireEvent.changeText(screen.getByTestId('measure-value'), '2 850');
    await press(screen.getByTestId('measure-save'));
    await flush();
    const post = mockCalls.find((c) => c.method === 'POST' && c.path === `${ROOM}/measurements`);
    expect(post?.body).toEqual({
      kind: 'height',
      value_mm: 2850,
      method: 'tape',
      on_site_confirmed: true,
    });
    expect(screen.queryByTestId('measure-sheet')).toBeNull();
    expect(screen.getByText('2 850 mm')).toBeTruthy();
  });

  it('109: a wall needs a name', async () => {
    const onSaved = jest.fn();
    serve({ [`POST ${ROOM}/measurements`]: created(room()) });
    show(
      <MeasurementSheet
        planId={PLAN_ID}
        roomId={LIVING.id}
        initialKind="wall"
        onClose={() => undefined}
        onSaved={onSaved}
      />,
    );
    fireEvent.changeText(screen.getByTestId('measure-value'), '4200');
    await press(screen.getByTestId('measure-save'));
    expect(screen.getByText('Give this measurement a name.')).toBeTruthy();
    fireEvent.changeText(screen.getByTestId('measure-label'), 'North wall');
    await press(screen.getByTestId('measure-save'));
    await flush();
    const post = mockCalls.find((c) => c.method === 'POST');
    expect(post?.body).toMatchObject({ kind: 'wall', label: 'North wall', value_mm: 4200 });
    expect(onSaved).toHaveBeenCalled();
  });

  it('110: a photo uploads as site_photo with real progress, then joins the room', async () => {
    let finish: (v: { fileId: string }) => void = () => undefined;
    let opts: UploadOpts = {};
    mockPick.mockResolvedValue({
      uri: 'file:///p1.jpg',
      width: 4000,
      height: 3000,
      mimeType: 'image/jpeg',
      fileSize: 1000,
    });
    mockUpload.mockImplementation((_p, _purpose, o) => {
      opts = o;
      return new Promise((r) => {
        finish = r;
      });
    });
    const after = room('owner', {
      photos: [{ file_id: FILE, url: null, path: `/files/${FILE}/content?x=1`, added_at: AT }],
    });
    serve({ [`POST ${ROOM}/photos`]: created(after) });
    show(<SiteCaptureRoomScreen planId={PLAN_ID} roomId={LIVING.id} />);
    await flush();
    await press(screen.getByTestId('capture-take-photos'));
    await press(screen.getByTestId('capture-pick-camera'));
    await flush();
    expect(mockPick).toHaveBeenCalledWith('camera');
    expect(mockUpload.mock.calls[0]![1]).toBe('site_photo');
    expect(screen.getByTestId('capture-photo-preparing')).toBeTruthy();
    await act(async () => {
      opts.onPhase?.('uploading');
      opts.onProgress?.(0.4);
      await Promise.resolve();
    });
    expect(screen.getByTestId('capture-photo-uploading')).toBeTruthy();
    expect(screen.getByText('Uploading 40%')).toBeTruthy();
    await act(async () => {
      finish({ fileId: FILE });
      await Promise.resolve();
    });
    await flush();
    const post = mockCalls.find((c) => c.method === 'POST' && c.path === `${ROOM}/photos`);
    expect(post?.body).toEqual({ file_id: FILE });
    expect(screen.getByTestId('capture-photo-ready')).toBeTruthy();
    expect(screen.getByTestId('capture-photo-added-chip')).toBeTruthy();
  });

  it('110: a failed upload offers Try again, which sends the photo again', async () => {
    mockPick.mockResolvedValue({
      uri: 'file:///p2.jpg',
      width: 4000,
      height: 3000,
      mimeType: 'image/jpeg',
      fileSize: 1000,
    });
    mockUpload.mockRejectedValueOnce(new Error('network'));
    mockUpload.mockResolvedValueOnce({ fileId: FILE });
    const after = room('owner', {
      photos: [{ file_id: FILE, url: null, path: `/files/${FILE}/content?x=1`, added_at: AT }],
    });
    serve({ [`POST ${ROOM}/photos`]: created(after) });
    show(<SiteCaptureRoomScreen planId={PLAN_ID} roomId={LIVING.id} />);
    await flush();
    await press(screen.getByTestId('capture-take-photos'));
    await press(screen.getByTestId('capture-pick-library'));
    await flush();
    expect(screen.getByTestId('capture-photo-failed')).toBeTruthy();
    await press(screen.getByRole('button', { name: 'Try again, photo 1' }));
    await flush();
    expect(mockUpload).toHaveBeenCalledTimes(2);
    expect(screen.getByTestId('capture-photo-ready')).toBeTruthy();
  });

  it('108: saves the note with PUT .../note', async () => {
    serve({ [`PUT ${ROOM}/note`]: ok(room('owner', { note: 'TEST skirting is loose' })) });
    show(<SiteCaptureRoomScreen planId={PLAN_ID} roomId={LIVING.id} />);
    await flush();
    fireEvent.changeText(screen.getByTestId('capture-note'), 'TEST skirting is loose');
    await press(screen.getByTestId('capture-save-note'));
    await flush();
    const put = mockCalls.find((c) => c.method === 'PUT' && c.path === `${ROOM}/note`);
    expect(put?.body).toEqual({ note: 'TEST skirting is loose' });
    expect(screen.getByText('Note saved.')).toBeTruthy();
  });
});
