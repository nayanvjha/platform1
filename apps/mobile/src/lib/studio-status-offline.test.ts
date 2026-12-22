import { NetworkError } from '@/lib/api';
import type * as ApiModule from '@/lib/api';
import { CANVAS_FIRST_PAGE_CACHE, loadCanvasFirstPage } from './canvas-feed';
import { IDEAS_FIRST_PAGE_CACHE, loadFirstPage } from './ideas';
import { refreshStudioStatus, resetStudioStatus } from './studio';

// PT-03 (UX-03 walk, 21 Dec 2026): the Ideas list opened without a connection only when it had
// been opened earlier in the same session. The Studio switch was kept in memory only, so a cold
// launch offline counted the Studio as off and the feed read the plain feed's copy, while the
// online launch had written the Canvas feed's copy. The answer is now kept for an offline launch,
// as the feature switches are (EC-003).

type RequestOpts = { method?: string };
const mockRequest = jest.fn<Promise<unknown>, [string, RequestOpts?]>();
jest.mock('@/lib/api', () => {
  const actual = jest.requireActual<typeof ApiModule>('@/lib/api');
  return {
    ...actual,
    api: { request: (path: string, opts?: RequestOpts) => mockRequest(path, opts) },
  };
});
// The phone's cache directory, kept across launches: launch copies and the feed copies.
const mockKept = new Map<string, unknown>();
const mockDisk = new Map<string, unknown>();
jest.mock('@/lib/offline-cache', () => ({
  ...jest.requireActual<object>('@/lib/offline-cache'),
  readLaunch: (key: string) => Promise.resolve(mockKept.get(key) ?? null),
  writeLaunch: (key: string, value: unknown) => {
    mockKept.set(key, value);
  },
  readCache: (key: string) =>
    Promise.resolve(
      mockDisk.has(key) ? { value: mockDisk.get(key), savedAt: '2026-12-21T10:00:00.000Z' } : null,
    ),
  writeCache: (key: string, value: unknown) => {
    mockDisk.set(key, value);
  },
}));

/** The Ideas feed's own choice (IdeasFeed `oneFeed`): the Canvas feed while the Studio is on. */
const openIdeas = async () =>
  (await refreshStudioStatus()) ? loadCanvasFirstPage({}) : loadFirstPage({});
const page = { data: [], next_cursor: null, meta: { scope: null, widened: false } };

const offline = () => mockRequest.mockRejectedValueOnce(new NetworkError('r', false));

beforeEach(() => {
  mockRequest.mockReset();
  mockKept.clear();
  mockDisk.clear();
  resetStudioStatus();
});

describe('Studio switch on an offline launch (PT-03)', () => {
  it('uses the answer this phone kept when the next launch has no connection', async () => {
    mockRequest.mockResolvedValueOnce({ enabled: true });
    await expect(refreshStudioStatus()).resolves.toBe(true);

    resetStudioStatus(); // a new launch: nothing in memory
    offline();
    await expect(refreshStudioStatus()).resolves.toBe(true);
  });

  it('with nothing kept, the Studio counts as off', async () => {
    offline();
    await expect(refreshStudioStatus()).resolves.toBe(false);
  });

  it('a server error is not treated as offline: the kept answer is not used', async () => {
    mockRequest.mockResolvedValueOnce({ enabled: true });
    await refreshStudioStatus();
    resetStudioStatus();
    mockRequest.mockRejectedValueOnce(new Error('500'));
    await expect(refreshStudioStatus()).resolves.toBe(false);
  });

  it('a kept answer is asked again on the next read, so going online corrects it', async () => {
    mockRequest.mockResolvedValueOnce({ enabled: true });
    await refreshStudioStatus();
    resetStudioStatus();
    offline();
    await refreshStudioStatus();
    mockRequest.mockResolvedValueOnce({ enabled: false });
    await expect(refreshStudioStatus()).resolves.toBe(false);
  });

  it('a cold launch offline opens the Ideas list from the copy the online launch wrote', async () => {
    mockRequest.mockImplementation((path: string) =>
      Promise.resolve(path === '/studio/status' ? { enabled: true } : page),
    );
    const online = await openIdeas();
    expect(online.fromCache).toBe(false);
    expect([...mockDisk.keys()]).toEqual([CANVAS_FIRST_PAGE_CACHE]);

    resetStudioStatus(); // the app is closed and opened again without a connection
    mockRequest.mockReset();
    mockRequest.mockRejectedValue(new NetworkError('r', false));
    const offlineOpen = await openIdeas();
    expect(offlineOpen.fromCache).toBe(true);
    expect(mockDisk.has(IDEAS_FIRST_PAGE_CACHE)).toBe(false);
  });
});
