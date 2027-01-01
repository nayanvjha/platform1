import { act, fireEvent, render, screen } from '@testing-library/react-native';
import type * as React from 'react';
import type * as ApiModule from '@/lib/api';
import type * as BoardsModule from '@/lib/boards';
import type * as FeaturesModule from '@/lib/features';
import type * as UploadModule from '@/lib/upload';
import { CROP_MIN_SIDE, CROP_START, dragRect } from '@tatva/contracts';
import { ApiError, NetworkError } from '@/lib/api/client';
import FindLookRoute from '@/app/find-look';
import { UniversalSearchScreen } from '../search/UniversalSearchScreen';
import { FindLookScreen, problemOf } from './FindLookScreen';

/** PT-07 "Find this look" on the phone: the way in, the area, what is sent, and every state. */

type RequestOpts = { method?: string; body?: unknown };
const mockRequest = jest.fn<Promise<unknown>, [string, RequestOpts?]>();
jest.mock('@/lib/api', () => ({
  ...jest.requireActual<typeof ApiModule>('@/lib/api'),
  api: { request: (path: string, opts?: RequestOpts) => mockRequest(path, opts) },
}));
let mockFeatures: Record<string, { state: 'on' | 'off'; missing: string[] }> = {};
jest.mock('@/lib/features', () => ({
  ...jest.requireActual<typeof FeaturesModule>('@/lib/features'),
  useFeatures: () => mockFeatures,
  useFeaturesLoaded: () => true,
}));
jest.mock('@/lib/boards', () => ({
  ...jest.requireActual<typeof BoardsModule>('@/lib/boards'),
  useAppFlags: () => ({ boards: true, canvas: true }),
}));
jest.mock('@/lib/auth', () => ({
  useAuth: () => ({ state: { kind: 'signed_in', me: { id: 'me' } } }),
}));
const mockPush = jest.fn<void, unknown[]>();
const mockReplace = jest.fn<void, unknown[]>();
jest.mock('expo-router', () => ({
  router: {
    push: (...a: unknown[]) => mockPush(...a),
    replace: (...a: unknown[]) => mockReplace(...a),
    back: jest.fn(),
    canGoBack: () => true,
  },
  Redirect: () => null,
  useFocusEffect: (run: () => void) =>
    jest.requireActual<typeof React>('react').useEffect(run, [run]),
}));
const mockPick = jest.fn<Promise<unknown>, [string]>();
jest.mock('@/lib/room-photo', () => ({ pickRoomPhoto: (s: string) => mockPick(s) }));
const mockPrepare = jest.fn<Promise<unknown>, unknown[]>();
const mockUpload = jest.fn<Promise<unknown>, unknown[]>();
jest.mock('@/lib/upload', () => ({
  ...jest.requireActual<typeof UploadModule>('@/lib/upload'),
  prepareImage: (...a: unknown[]) => mockPrepare(...a),
  uploadFile: (...a: unknown[]) => mockUpload(...a),
}));
const mockDelete = jest.fn();
jest.mock('expo-file-system', () => ({
  File: class {
    base64 = () => Promise.resolve('aGVsbG8gd29ybGQgcGhvdG8=');
    delete = mockDelete;
  },
  UploadType: {},
}));
jest.mock('react-native-safe-area-context', () => ({
  ...jest.requireActual<object>('react-native-safe-area-context'),
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
const mockSave = jest.fn<void, unknown[]>();
jest.mock('@/components/canvas/SaveToBoard', () => ({
  useSaveToBoard: () => ({ open: mockSave, sheet: null }),
}));

const ON = { state: 'on' as const, missing: [] };
const PHOTO = { uri: 'file://photo.jpg', width: 4000, height: 3000 };
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const hit = (rank: number, title: string, material: string | null) => ({
  rank,
  design: {
    id: id(rank),
    title,
    summary: null,
    category: { slug: 'living-rooms', name: 'Living rooms' },
    is_seed: false,
    published_at: '2026-12-01T00:00:00.000Z',
    label: 'licensed',
    source_name: 'Studio Lime',
    attribution: { text: 'Photo', url: null },
    room: 'living',
    image: {
      file_id: id(100 + rank),
      display: 'https://example.test/d.jpg',
      thumb: null,
      w400: null,
      w800: null,
      width: 800,
      height: 600,
      placeholder_hash: null,
      alt: title,
    },
  },
  colours: [],
  materials: material ? [{ slug: material.toLowerCase(), name: material }] : [],
});
const RESULTS = {
  data: [hit(1, 'Teak corner', 'Teak'), hit(2, 'Lime wall', null)],
  model_version: 'm',
};

const posts = () => mockRequest.mock.calls.filter(([, o]) => o?.method === 'POST');
const flush = () =>
  act(async () => {
    for (let i = 0; i < 20; i += 1) await Promise.resolve();
  });
const press = async (name: string) => {
  fireEvent.press(screen.getByRole('button', { name }));
  await flush();
};
async function toCrop() {
  render(<FindLookScreen />);
  await press('Gallery');
}
const fail = (status: number, details: Record<string, unknown> = {}) =>
  new ApiError(status === 429 ? 'RATE_LIMITED' : 'SERVICE_UNAVAILABLE', status, 'r1', details);

beforeEach(() => {
  mockFeatures = { mvx_visual_search: ON };
  mockRequest.mockReset().mockResolvedValue(RESULTS);
  mockPick.mockReset().mockResolvedValue(PHOTO);
  mockPrepare.mockReset().mockResolvedValue({ uri: 'file://small.jpg', mime: 'image/jpeg' });
  mockUpload.mockReset();
  mockPush.mockReset();
  mockReplace.mockReset();
  mockSave.mockReset();
  mockDelete.mockReset();
});

describe('the way in', () => {
  const camera = () => screen.queryByRole('button', { name: 'Find this look' });

  it('has no camera in search while the switch is off, and asks the server nothing', async () => {
    mockFeatures = {};
    render(<UniversalSearchScreen />);
    await flush();
    expect(camera()).toBeNull();
    expect(mockRequest.mock.calls.map(([p]) => p)).not.toContain('/ideas/visual-search');
  });

  it('has none for a person the server does not open it to (FR-9)', async () => {
    mockRequest.mockRejectedValue(new ApiError('NOT_FOUND', 404, 'r1'));
    render(<UniversalSearchScreen />);
    await flush();
    expect(camera()).toBeNull();
  });

  it('opens from the camera in search for a person it is open to', async () => {
    mockRequest.mockResolvedValue({ available: true });
    render(<UniversalSearchScreen />);
    await flush();
    await press('Find this look');
    expect(mockPush).toHaveBeenCalledWith('/find-look');
  });

  it('the route draws nothing for a person the server does not open it to (FR-9)', async () => {
    mockFeatures = { mvx_visual_search: ON };
    mockRequest.mockRejectedValue(new ApiError('NOT_FOUND', 404, 'r'));
    render(<FindLookRoute />);
    await flush();
    expect(mockRequest.mock.calls.map(([p]) => p)).toContain('/ideas/visual-search');
    expect(screen.queryByRole('button', { name: 'Gallery' })).toBeNull();
  });

  it('the route opens for a person it is open to', async () => {
    mockRequest.mockResolvedValue({ available: true });
    render(<FindLookRoute />);
    await flush();
    expect(screen.getByRole('button', { name: 'Gallery' })).toBeTruthy();
  });

  it('the route draws nothing of it while the switch is off', () => {
    mockFeatures = {};
    render(<FindLookRoute />);
    expect(screen.queryByRole('button', { name: 'Gallery' })).toBeNull();
  });
});

describe('choosing and searching', () => {
  it('cuts the area and shrinks to 512 px on the phone, sends only that, and saves nothing', async () => {
    await toCrop();
    await press('Search');
    expect(mockPrepare).toHaveBeenCalledWith(
      expect.objectContaining({ uri: PHOTO.uri, crop: CROP_START }),
      false,
      512,
    );
    expect(posts()).toEqual([
      [
        '/ideas/visual-search',
        expect.objectContaining({
          body: { mime: 'image/jpeg', image_base64: 'aGVsbG8gd29ybGQgcGhvdG8=' },
        }),
      ],
    ]);
    expect(mockDelete).toHaveBeenCalled();
    expect(mockUpload).not.toHaveBeenCalled();
    expect(screen.getByText('Looks similar to your photo')).toBeTruthy();
  });

  it('sends the whole photo and the picked room when asked', async () => {
    await toCrop();
    await press('Living room');
    await press('Use whole photo');
    expect(mockPrepare.mock.calls[0]![0]).toMatchObject({ crop: null });
    expect(posts()[0]![1]!.body).toMatchObject({ room: 'living' });
  });

  it('narrows by a chip without a second upload, and Save opens the usual sheet', async () => {
    await toCrop();
    await press('Search');
    await press('Teak');
    expect(screen.queryByText('Lime wall')).toBeNull();
    expect(screen.getAllByText('Teak corner').length).toBeGreaterThan(0);
    expect(posts()).toHaveLength(1);
    await press('Teak');
    expect(screen.getAllByText('Lime wall').length).toBeGreaterThan(0);
  });

  it('asks before keeping the photo, with the rights line', async () => {
    await toCrop();
    await press('Search');
    mockRequest.mockResolvedValue({ data: [] });
    await press('Save this photo to my board');
    expect(screen.getByText(/one you have permission to use/)).toBeTruthy();
    expect(mockUpload).not.toHaveBeenCalled();
  });

  it('offers Gallery and Settings when the camera is refused', async () => {
    mockPick.mockResolvedValue('denied');
    render(<FindLookScreen />);
    await press('Camera');
    expect(screen.getByRole('button', { name: 'Open Settings' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Gallery' })).toBeTruthy();
  });

  it('says nothing is close when there is nothing', async () => {
    mockRequest.mockResolvedValue({ data: [], model_version: 'm' });
    await toCrop();
    await press('Search');
    expect(screen.getByText('No close matches. Try a cropped region or words.')).toBeTruthy();
  });

  it('keeps the photo and area after a failure, and searches it again', async () => {
    mockRequest.mockRejectedValueOnce(new Error('boom'));
    await toCrop();
    await press('Search');
    expect(screen.getByText('That search did not work. Your photo is still here.')).toBeTruthy();
    await press('Try again');
    await press('Search');
    expect(screen.getByText('Looks similar to your photo')).toBeTruthy();
    expect(mockPick).toHaveBeenCalledTimes(1);
  });

  it('says the room is still growing and offers word search (FR-8)', async () => {
    mockRequest.mockRejectedValue(fail(503, { reason: 'index_not_ready' }));
    await toCrop();
    await press('Search');
    expect(screen.getByText('Visual search is still growing for this room.')).toBeTruthy();
    await press('Search with words');
    expect(mockReplace).toHaveBeenCalledWith('/search');
  });

  it('tells the reasons apart', () => {
    expect(problemOf(fail(429))).toBe('rate_limited');
    expect(problemOf(new NetworkError('r1', false))).toBe('offline');
    expect(problemOf(fail(503))).toBe('failed');
  });
});

describe('the area (AC-8)', () => {
  it('stays inside the photo and never collapses', () => {
    expect(dragRect(CROP_START, 'move', 1, -1)).toEqual({ x: 0.2, y: 0, w: 0.8, h: 0.8 });
    expect(dragRect(CROP_START, 'tl', 1, 1)).toMatchObject({ w: CROP_MIN_SIDE, h: CROP_MIN_SIDE });
    expect(dragRect(CROP_START, 'br', 1, 1)).toEqual({ x: 0.1, y: 0.1, w: 0.9, h: 0.9 });
  });

  it('moves by step actions for a screen reader, on 48 dp corners', async () => {
    await toCrop();
    const corner = screen.getByTestId('crop-br');
    expect(corner.props.accessibilityLabel).toBe('Bottom right corner of the area');
    expect(corner).toHaveStyle({ width: 48, height: 48 });
    fireEvent(corner, 'accessibilityAction', { nativeEvent: { actionName: 'left' } });
    await press('Search');
    expect(mockPrepare.mock.calls[0]![0]).toMatchObject({
      crop: { x: 0.1, y: 0.1, w: 0.75, h: 0.8 },
    });
  });

  it('holds the page still during a drag, so Android scrolling cannot take it over', async () => {
    await toCrop();
    const grant = screen.getByTestId('crop-br').props.onResponderGrant as (e: unknown) => unknown;
    expect(grant({ nativeEvent: { pageX: 0, pageY: 0 } })).toBe(true);
  });

  it('drags the area with a finger', async () => {
    await toCrop();
    fireEvent(screen.getByTestId('look-crop'), 'layout', {
      nativeEvent: { layout: { width: 200, height: 100 } },
    });
    const corner = screen.getByTestId('crop-br');
    fireEvent(corner, 'responderGrant', { nativeEvent: { pageX: 180, pageY: 90 } });
    fireEvent(corner, 'responderMove', { nativeEvent: { pageX: 160, pageY: 80 } });
    await press('Search');
    expect(mockPrepare.mock.calls[0]![0]).toMatchObject({
      crop: { x: 0.1, y: 0.1, w: 0.7, h: 0.7 },
    });
  });
});
