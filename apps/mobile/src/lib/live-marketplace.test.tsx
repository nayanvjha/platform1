import { act, render, renderHook, screen } from '@testing-library/react-native';
import { AppState, type AppStateStatus } from 'react-native';
import { z } from 'zod';
import { ProfessionalExtras } from '@/components/discovery/ProfessionalExtras';
import type * as ApiModule from '@/lib/api';
import {
  NO_FILTERS,
  resetDiscoveryCache,
  useListedTrades,
  usePublicRead,
  useResults,
} from './discovery';
import {
  REREAD_HOLD_MS,
  REREAD_SPREAD_MS,
  resetLiveMarketplace,
  REVISION_POLL_MS,
} from './live-marketplace';
import type * as ScreenFocus from './screen-focus';

/** The marketplace's live check (TATVA-DOCS/51 build spec B) with fake timers and a fake server. */

type RequestOpts = { method?: string; body?: unknown; background?: boolean };
const mockRequest = jest.fn<Promise<unknown>, [string, RequestOpts?]>();
jest.mock('@/lib/api', () => {
  const actual = jest.requireActual<typeof ApiModule>('@/lib/api');
  return {
    ...actual,
    api: { request: (path: string, opts?: RequestOpts) => mockRequest(path, opts) },
  };
});
jest.mock('./offline-cache', () => ({
  readLaunch: () => Promise.resolve(null),
  writeLaunch: () => undefined,
  readCache: jest.fn(() => Promise.resolve(null)),
  writeCache: jest.fn(),
  dropCache: jest.fn(),
}));
const { useScreenInFront } = jest.requireMock<{
  useScreenInFront: jest.MockedFunction<typeof ScreenFocus.useScreenInFront>;
}>('./screen-focus');
const cache = jest.requireMock<{ dropCache: jest.Mock }>('./offline-cache');
const { ApiError, NetworkError } = jest.requireActual<typeof ApiModule>('@/lib/api');

let revision: string | Error;
let answer: (path: string, opts?: RequestOpts) => Promise<unknown>;
let onAppState: ((s: AppStateStatus) => void) | null;

const flush = async (ms = 0) => {
  await act(async () => {
    if (ms) jest.advanceTimersByTime(ms);
    for (let i = 0; i < 20; i += 1) await Promise.resolve();
    // A changed revision is read after a random wait, which these tests make zero.
    jest.advanceTimersByTime(0);
    for (let i = 0; i < 20; i += 1) await Promise.resolve();
  });
};
const paths = () => mockRequest.mock.calls.map(([p]) => p);
const reads = (prefix: string) => paths().filter((p) => p.startsWith(prefix)).length;
const person = (id: string) => ({ id, slug: id });
const list = (ids: string[], next_cursor: string | null = null) => ({
  data: ids.map(person),
  next_cursor,
  meta: null,
});

beforeEach(() => {
  jest.useFakeTimers();
  jest.spyOn(Math, 'random').mockReturnValue(0);
  resetLiveMarketplace();
  resetDiscoveryCache();
  mockRequest.mockReset();
  cache.dropCache.mockClear();
  useScreenInFront.mockReturnValue(true);
  revision = 'r1';
  mockRequest.mockImplementation((path, opts) => {
    if (path !== '/discovery/revision') return answer(path, opts);
    return revision instanceof Error ? Promise.reject(revision) : Promise.resolve({ revision });
  });
  onAppState = null;
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_e, fn) => {
    onAppState = fn;
    return { remove: jest.fn() };
  });
  Object.defineProperty(AppState, 'currentState', { value: 'active', configurable: true });
});
afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

const SOURCE = { text: null, filters: NO_FILTERS };
const results = () => renderHook(() => useResults(SOURCE, { screenId: 'H-30' }));
/** Opens the list and lets its first read and the first check settle. */
async function opened(hook = results) {
  const view = hook();
  await flush();
  await flush(REVISION_POLL_MS);
  mockRequest.mockClear();
  return view;
}

describe('the open list follows the marketplace', () => {
  it('shows an approved professional at the next check, silently, as a background read', async () => {
    let ids = ['a'];
    answer = () => Promise.resolve(list(ids));
    const seen: boolean[] = [];
    const { result } = await opened(() =>
      renderHook(() => {
        const r = useResults(SOURCE, { screenId: 'H-30' });
        seen.push(r.searching || r.refreshing);
        return r;
      }),
    );
    expect(result.current.items!.map((i) => i.id)).toEqual(['a']);
    await flush(REVISION_POLL_MS);
    expect(reads('/professionals')).toBe(0);

    seen.length = 0;
    ids = ['b', 'a'];
    revision = 'r2';
    await flush(REVISION_POLL_MS);
    expect(result.current.items!.map((i) => i.id)).toEqual(['b', 'a']);
    expect(seen).not.toContain(true);
    const read = mockRequest.mock.calls.find(([p]) => p === '/professionals')!;
    expect(read[1]!.background).toBe(true);
    await flush(REVISION_POLL_MS * 3);
    expect(reads('/professionals')).toBe(1);
  });

  it('keeps every page already loaded, and the place in the list', async () => {
    let first = ['a', 'b'];
    answer = (path) =>
      Promise.resolve(
        path.includes('limit=40')
          ? list([...first, 'c'], 'c2')
          : path.includes('cursor=c1')
            ? list(['c'], 'c2')
            : list(first, 'c1'),
      );
    const { result } = await opened();
    act(() => result.current.loadMore());
    await flush();
    expect(result.current.items).toHaveLength(3);
    first = ['new', 'a'];
    revision = 'r2';
    await flush(REVISION_POLL_MS);
    expect(result.current.items!.map((i) => i.id)).toEqual(['new', 'a', 'c']);
    expect(result.current.nextCursor).toBe('c2');
  });

  it('reads a long list again in the largest pages, not one by one', async () => {
    const many = (n: number, from = 0) => Array.from({ length: n }, (_, i) => String(from + i));
    let page = 0;
    answer = (path) => {
      const size = Number(new URLSearchParams(path.split('?')[1]).get('limit') ?? 20);
      page += 1;
      return Promise.resolve(list(many(size, page * 100), `c${page}`));
    };
    const { result } = await opened();
    for (let i = 0; i < 3; i += 1) {
      act(() => result.current.loadMore());
      await flush();
    }
    expect(result.current.items).toHaveLength(80);
    mockRequest.mockClear();
    revision = 'r2';
    await flush(REVISION_POLL_MS);
    expect(paths().filter((p) => p.startsWith('/professionals'))).toEqual([
      '/professionals?limit=50',
      expect.stringMatching(/cursor=.*&limit=30$/),
    ]);
    expect(result.current.items).toHaveLength(80);
  });

  it('spreads phones out: each waits its own part of a second before it reads', async () => {
    answer = () => Promise.resolve(list(['a']));
    await opened();
    jest.mocked(Math.random).mockReturnValue(0.9);
    revision = 'r2';
    await flush(REVISION_POLL_MS);
    expect(reads('/professionals')).toBe(0);
    await flush(REREAD_SPREAD_MS);
    expect(reads('/professionals')).toBe(1);
  });

  it('drops its answer when "load more" ran meanwhile, then tries again', async () => {
    const slow: ((v: unknown) => void)[] = [];
    let hold = false;
    answer = (path) => {
      if (path.includes('cursor=c1')) return Promise.resolve(list(['c']));
      if (hold) return new Promise((resolve) => slow.push(resolve));
      return Promise.resolve(list(['a'], 'c1'));
    };
    const { result } = await opened();
    hold = true;
    revision = 'r2';
    await flush(REVISION_POLL_MS);
    act(() => result.current.loadMore());
    await flush();
    slow[0]!(list(['late'], 'c1'));
    await flush();
    expect(result.current.items!.map((i) => i.id)).toEqual(['a', 'c']);
    hold = false;
    await flush(REVISION_POLL_MS);
    expect(reads('/professionals')).toBeGreaterThan(2);
  });

  it('shows no error when the silent read fails, waits, then catches up', async () => {
    let fail = false;
    answer = () =>
      fail ? Promise.reject(new NetworkError('r', false)) : Promise.resolve(list(['a']));
    const { result } = await opened();
    fail = true;
    revision = 'r2';
    await flush(REVISION_POLL_MS);
    expect(result.current).toMatchObject({ status: 'ready', problem: null, searching: false });
    expect(reads('/professionals')).toBe(1);
    await flush(REVISION_POLL_MS);
    expect(reads('/professionals')).toBe(1);
    fail = false;
    for (let t = 0; t <= REREAD_HOLD_MS; t += REVISION_POLL_MS) await flush(REVISION_POLL_MS);
    expect(reads('/professionals')).toBe(2);
  });
});

describe('when the check runs', () => {
  it('stops behind another screen and in the background, and asks at once on the way back', async () => {
    answer = () => Promise.resolve(list(['a']));
    const { rerender } = await opened();
    act(() => onAppState!('background'));
    await flush(REVISION_POLL_MS * 5);
    expect(reads('/discovery/revision')).toBe(0);
    act(() => onAppState!('active'));
    await flush();
    expect(reads('/discovery/revision')).toBe(1);

    useScreenInFront.mockReturnValue(false);
    rerender({});
    mockRequest.mockClear();
    await flush(REVISION_POLL_MS * 5);
    expect(mockRequest).not.toHaveBeenCalled();
  });

  it('shares one check between everything on the screen', async () => {
    answer = () => Promise.resolve(list(['a']));
    await opened(() =>
      renderHook(() => {
        useListedTrades();
        return useResults(SOURCE, { screenId: 'H-30' });
      }),
    );
    await flush(REVISION_POLL_MS);
    expect(reads('/discovery/revision')).toBe(1);
  });

  it('keeps quiet for as long as the server asks', async () => {
    answer = () => Promise.resolve(list(['a']));
    await opened();
    revision = new ApiError('RATE_LIMITED', 429, 'r', { retry_after_s: 40 });
    await flush(REVISION_POLL_MS);
    expect(reads('/discovery/revision')).toBe(1);
    revision = 'r2';
    for (let t = 0; t < 36_000; t += REVISION_POLL_MS) await flush(REVISION_POLL_MS);
    expect(reads('/discovery/revision')).toBe(1);
    for (let t = 0; t < 12_000; t += REVISION_POLL_MS) await flush(REVISION_POLL_MS);
    expect(reads('/discovery/revision')).toBeGreaterThan(1);
  });

  it('an older server without the route costs a few quiet tries only', async () => {
    revision = new ApiError('NOT_FOUND', 404, 'r');
    answer = () => Promise.resolve(list(['a']));
    const { result } = await opened();
    await flush(REVISION_POLL_MS * 10);
    expect(result.current).toMatchObject({ status: 'ready', problem: null });
    expect(reads('/discovery/revision')).toBeLessThan(4);
  });
});

describe('trades and an open profile', () => {
  it('a trade appears with its first professional', async () => {
    let data = [person('carpenters')];
    answer = () => Promise.resolve({ data });
    const { result } = await opened(() => renderHook(() => useListedTrades()) as never);
    data = [...data, person('architects')];
    revision = 'r2';
    await flush(REVISION_POLL_MS);
    expect((result.current as unknown as { value: unknown[] }).value).toHaveLength(2);
  });

  it('an older answer about trades never replaces a newer one', async () => {
    const slow: ((v: unknown) => void)[] = [];
    let hold = false;
    let data = [person('carpenters')];
    answer = () =>
      hold ? new Promise((resolve) => slow.push(resolve)) : Promise.resolve({ data });
    const { result } = await opened(() => renderHook(() => useListedTrades()) as never);
    const trades = result as unknown as { current: { value: unknown[]; retry: () => void } };
    hold = true;
    act(() => trades.current.retry());
    await flush();
    hold = false;
    data = [...data, person('architects')];
    revision = 'r2';
    await flush(REVISION_POLL_MS);
    expect(trades.current.value).toHaveLength(2);
    slow[0]!({ data: [person('carpenters')] });
    await flush();
    expect(trades.current.value).toHaveLength(2);
  });

  const Name = z.object({ name: z.string() });
  const read = (key: string, load: () => Promise<{ name: string }>) => () =>
    renderHook(() => usePublicRead(key, load, Name));

  it('a suspended professional becomes not available and leaves no copy; a reinstated one returns', async () => {
    let gone = false;
    const load = () =>
      gone
        ? Promise.reject(new ApiError('NOT_FOUND', 404, 'r'))
        : Promise.resolve({ name: 'Anaya' });
    answer = load;
    const view = read('profile:anaya', load)();
    await flush();
    await flush(REVISION_POLL_MS);
    expect(view.result.current).toMatchObject({ status: 'ready', data: { name: 'Anaya' } });
    gone = true;
    revision = 'r2';
    await flush(REVISION_POLL_MS);
    expect(view.result.current).toMatchObject({ status: 'not_found', data: null });
    expect(cache.dropCache).toHaveBeenCalledWith('profile:anaya');
    gone = false;
    revision = 'r3';
    await flush(REVISION_POLL_MS);
    expect(view.result.current).toMatchObject({ status: 'ready', data: { name: 'Anaya' } });
  });

  it('qualifications and prices follow the marketplace as the profile does', async () => {
    const price = (paise: number) => ({
      logo: null,
      qualifications: [],
      rates: [{ basis: 'per_visit', amount_min_paise: paise, amount_max_paise: null, note: null }],
    });
    let now: unknown = price(250_000);
    answer = () =>
      now ? Promise.resolve(now) : Promise.reject(new ApiError('NOT_FOUND', 404, 'r'));
    render(
      <ProfessionalExtras
        pro={{ slug: 'anaya', display_name: 'Anaya Sen', business_name: null }}
      />,
    );
    await flush();
    await flush(REVISION_POLL_MS);
    expect(screen.getByText('Rs 2,500 per visit')).toBeTruthy();
    now = price(300_000);
    revision = 'r2';
    await flush(REVISION_POLL_MS);
    expect(screen.getByText('Rs 3,000 per visit')).toBeTruthy();
    now = null;
    revision = 'r3';
    await flush(REVISION_POLL_MS);
    expect(screen.queryByText('Typical prices')).toBeNull();
  });

  it('a read that shows no professional is left alone', async () => {
    const load = jest.fn(() => Promise.resolve({ name: 'x' }));
    read('home:continue', load)();
    await flush();
    revision = 'r2';
    await flush(REVISION_POLL_MS * 3);
    expect(load).toHaveBeenCalledTimes(1);
    expect(mockRequest).not.toHaveBeenCalled();
  });
});

it('the real focus check is the router’s own', () => {
  jest.isolateModules(() => {
    jest.doMock('expo-router', () => ({ useIsFocused: () => 'from the router' }));
    const real = jest.requireActual<typeof ScreenFocus>('./screen-focus');
    expect(real.useScreenInFront()).toBe('from the router');
  });
});
