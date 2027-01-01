import { act, fireEvent, render, screen } from '@testing-library/react-native';
import type { ParsedChip, SearchParseResult } from '@tatva/contracts';
import * as Haptics from 'expo-haptics';
import type * as ReactModule from 'react';
import { BackHandler } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { IdeasFeed } from '@/components/ideas/IdeasFeed';
import { SearchScreen } from '@/components/ideas/SearchScreen';
import { ToastProvider } from '@/components/Overlays';
import { StudioSearchScreen } from '@/components/studio/StudioSearchScreen';
import type * as ApiModule from '@/lib/api';
import { resetAppFlags } from '@/lib/boards';
import { refreshFeatures, resetFeatures } from '@/lib/features';
import {
  appliedChips,
  feedQueryFor,
  filterCount,
  ideasSearchSession,
  recentSearches,
  removeApplied,
} from '@/lib/ideas';
import { UNDERSTOOD as C } from './understood-copy';

/** SMC-10 part C: a sentence is read into filters, and nothing is searched before "Show results". */

type RequestOpts = { method?: string; body?: unknown };
const mockRequest = jest.fn<Promise<unknown>, [string, RequestOpts?]>();
jest.mock('@/lib/api', () => {
  const actual = jest.requireActual<typeof ApiModule>('@/lib/api');
  return {
    ...actual,
    api: { request: (path: string, opts?: RequestOpts) => mockRequest(path, opts) },
  };
});
const mockBack = jest.fn<void, []>();
jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual<typeof ReactModule>('react');
  return {
    router: { push: jest.fn(), replace: jest.fn(), back: () => mockBack(), canGoBack: () => true },
    useLocalSearchParams: () => ({}),
    useFocusEffect: (cb: () => void | (() => void)) => useEffect(cb, [cb]),
    useNavigation: () => ({ addListener: () => () => undefined, dispatch: jest.fn() }),
  };
});
jest.mock('expo-file-system', () => ({
  Paths: { cache: {} },
  File: class {
    exists = false;
    create() {}
    write() {}
    text = () => Promise.resolve('');
    delete() {}
  },
}));
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ state: { kind: 'signed_out' } }) }));

const { ApiError, NetworkError } = jest.requireActual<typeof ApiModule>('@/lib/api');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const netinfo = () => require('@react-native-community/netinfo') as { __emit: (s: object) => void };
const connect = (on: boolean) =>
  act(() => netinfo().__emit({ isConnected: on, isInternetReachable: on }));

const SAID = 'japandi bedroom with teak under 3 lakh';
const chip = (
  kind: ParsedChip['kind'],
  slug: string,
  label: string,
  source: ParsedChip['source'] = 'exact',
): ParsedChip => ({ kind, slug, label, source });
const ROOM = chip('room', 'bedroom', 'Bedroom');
const STYLE = chip('style', 'japandi', 'Japandi', 'tatva_ai');
const TEAK = chip('material', 'teak', 'Teak');
const CALM = chip('theme', 'calm', 'Calm');
const read = (chips: ParsedChip[], over: Partial<SearchParseResult> = {}): SearchParseResult => ({
  chips,
  not_understood: [],
  mode: 'tatva_ai',
  ...over,
});

let on: boolean;
/** PT-06, `mvx_search_v2`. */
let v2: boolean;
let parse: () => unknown;
let routes: Record<string, () => unknown>;
let backPress: Parameters<typeof BackHandler.addEventListener>[1][];
beforeEach(() => {
  on = true;
  v2 = false;
  parse = () => read([ROOM, STYLE, TEAK]);
  routes = {};
  backPress = [];
  mockBack.mockReset();
  mockRequest.mockReset();
  jest.mocked(Haptics.impactAsync).mockClear();
  resetAppFlags();
  resetFeatures();
  ideasSearchSession.set(null);
  recentSearches.clear();
  jest.spyOn(BackHandler, 'addEventListener').mockImplementation((_event, handler) => {
    backPress.push(handler);
    return { remove: () => void (backPress = backPress.filter((h) => h !== handler)) };
  });
  mockRequest.mockImplementation((path, opts) => {
    const key = `${opts?.method ?? 'GET'} ${path.split('?')[0]}`;
    return new Promise((resolve) => {
      if (path === '/app/features')
        resolve({
          flags: {
            smc_nl_search: { state: on ? 'on' : 'off', missing: [] },
            ...(v2 ? { mvx_search_v2: { state: 'on', missing: [] } } : {}),
          },
        });
      else if (path === '/app/flags') resolve({ canvas: true, boards: false });
      else if (path === '/studio/status') resolve({ enabled: true });
      else if (key === 'POST /search/parse') resolve(parse());
      else if (routes[key]) resolve(routes[key]());
      else throw new ApiError('NOT_FOUND', 404, 'r');
    });
  });
});
afterEach(() => jest.restoreAllMocks());

const flush = () =>
  act(async () => {
    for (let i = 0; i < 30; i += 1) await Promise.resolve();
  });
async function show(ui: ReactModule.ReactElement) {
  await act(async () => void (await refreshFeatures()));
  render(
    <SafeAreaProvider
      initialMetrics={{
        frame: { x: 0, y: 0, width: 390, height: 844 },
        insets: { top: 0, left: 0, right: 0, bottom: 0 },
      }}
    >
      <ToastProvider>{ui}</ToastProvider>
    </SafeAreaProvider>,
  );
  connect(true);
  await flush();
}
const bodies = (path: string) =>
  mockRequest.mock.calls.filter((c) => c[0] === path).map((c) => c[1]?.body);
const say = async (label: string | RegExp, text: string) => {
  fireEvent.changeText(screen.getByLabelText(label), text);
  fireEvent(screen.getByLabelText(label), 'submitEditing');
  await flush();
};
const press = async (label: string) => {
  fireEvent.press(screen.getByLabelText(label));
  await flush();
};
const results = (over: object = {}) => ({
  data: [],
  next_cursor: null,
  meta: {
    thin_supply: false,
    styles_active: false,
    interpreted: [],
    residual: '',
    result_count: 0,
    truncated: false,
    ...over,
  },
});

describe('Ideas search', () => {
  const FIELD = 'Search ideas';
  beforeEach(() => {
    routes['POST /ideas/search'] = () => results();
  });

  it('shows what was understood and searches nothing yet', async () => {
    parse = () =>
      read([ROOM, STYLE, TEAK], {
        not_understood: [
          { text: 'under 3 lakh', reason: 'amount' },
          { text: 'zxq', reason: 'unknown' },
          { text: 'grey walls', reason: 'not_used_here' },
        ],
      });
    await show(<SearchScreen />);
    await say(FIELD, SAID);
    expect(bodies('/search/parse')).toEqual([{ q: SAID, surface: 'ideas' }]);
    expect(bodies('/ideas/search')).toHaveLength(0);
    expect(screen.getByText(C.title)).toBeTruthy();
    expect(screen.getByLabelText('Style, Japandi, remove').props.accessibilityHint).toBe(
      C.fromTatvaAi,
    );
    expect(screen.getByLabelText('Room, Bedroom, remove').props.accessibilityHint).toBe(
      C.fromWords,
    );
    expect(screen.getByText(`${C.amount}: under 3 lakh`)).toBeTruthy();
    expect(screen.getByText(`${C.unknown}: zxq`)).toBeTruthy();
    expect(screen.getByText(`${C.notHere}: grey walls`)).toBeTruthy();
    expect(screen.queryByText(C.simple)).toBeNull();
    expect(mockBack).not.toHaveBeenCalled();
  });

  it('removing a filter searches nothing; Show results sends the filters kept, without the words', async () => {
    await show(<SearchScreen />);
    await say(FIELD, SAID);
    await press('Style, Japandi, remove');
    expect(Haptics.impactAsync).toHaveBeenCalledWith('light');
    expect(screen.queryByLabelText('Style, Japandi, remove')).toBeNull();
    expect(bodies('/ideas/search')).toHaveLength(0);
    await press(C.show);
    expect(bodies('/ideas/search')).toEqual([
      { filters: { room: ['bedroom'], material: ['teak'] }, limit: 20 },
    ]);
    expect(mockBack).toHaveBeenCalledTimes(1);
    expect(recentSearches.list()).toEqual([SAID]);
    expect(appliedChips(ideasSearchSession.get()!).map((c) => c.label)).toEqual([
      'Room: Bedroom',
      'Material: Teak',
    ]);
  });

  it('a band from an amount says how many quotations it rests on', async () => {
    const basis = { quotation_count: 12, as_of: '2026-12-01T00:00:00.000Z' };
    parse = () =>
      read([ROOM, { ...chip('budget', 'comfort', 'Comfort', 'amount_band'), basis }], {
        mode: 'words_only',
      });
    await show(<SearchScreen />);
    await say(FIELD, 'bedroom under 3 lakh');
    expect(screen.getByLabelText('Budget, Comfort, remove').props.accessibilityHint).toBe(
      C.fromAmount,
    );
    const line = 'From your amount, using 12 Tatva quotations as of Tue 1 Dec 2026';
    expect(screen.getByText(line)).toBeTruthy();
    await press('Budget, Comfort, remove');
    expect(screen.queryByText(line)).toBeNull();
  });

  it('a theme has no filter, so its name is the text', async () => {
    parse = () => read([ROOM, CALM]);
    await show(<SearchScreen />);
    await say(FIELD, 'calm bedroom');
    await press(C.show);
    expect(bodies('/ideas/search')).toEqual([
      { q: 'Calm', filters: { room: ['bedroom'] }, limit: 20 },
    ]);
  });

  it('filters the feed knows are read from the feed', async () => {
    parse = () => read([ROOM, chip('budget', 'premium', 'Premium')]);
    await show(<SearchScreen />);
    await say(FIELD, 'premium bedroom');
    await press(C.show);
    expect(bodies('/ideas/search')).toHaveLength(0);
    const kept = ideasSearchSession.get()!;
    expect(kept.q).toBe('');
    expect(feedQueryFor(kept.filters)).toMatchObject({ rooms: ['bedroom'], budget: 'premium' });
    expect(recentSearches.list()).toEqual(['premium bedroom']);
    expect(mockBack).toHaveBeenCalledTimes(1);
  });

  it('with every filter removed the sentence itself is searched', async () => {
    parse = () => read([ROOM]);
    await show(<SearchScreen />);
    await say(FIELD, SAID);
    await press('Room, Bedroom, remove');
    expect(screen.getByText(C.nothing)).toBeTruthy();
    await press(C.show);
    expect(bodies('/ideas/search')).toEqual([{ q: SAID, filters: {}, limit: 20 }]);
  });

  it('says when Tatva AI did not read the words', async () => {
    parse = () => read([ROOM], { mode: 'words_only', reason: 'consent_required' });
    await show(<SearchScreen />);
    await say(FIELD, SAID);
    expect(screen.getByText(C.simple)).toBeTruthy();
  });

  it('Android back puts the filters away first; typing does too', async () => {
    await show(<SearchScreen />);
    await say(FIELD, SAID);
    expect(backPress).toHaveLength(1);
    act(() => void expect(backPress[0]!({} as never)).toBe(true));
    expect(screen.queryByText(C.title)).toBeNull();
    expect(backPress).toHaveLength(0);
    expect(mockBack).not.toHaveBeenCalled();
    await say(FIELD, SAID);
    expect(screen.getByText(C.title)).toBeTruthy();
    fireEvent.changeText(screen.getByLabelText(FIELD), 'oak');
    expect(screen.queryByText(C.title)).toBeNull();
  });

  it('an answer that comes after the words changed is dropped', async () => {
    let answer: (r: SearchParseResult) => void = () => undefined;
    parse = () => new Promise<SearchParseResult>((r) => (answer = r));
    await show(<SearchScreen />);
    await say(FIELD, SAID);
    expect(screen.getByTestId('understood-reading')).toBeTruthy();
    fireEvent.changeText(screen.getByLabelText(FIELD), 'oak');
    answer(read([ROOM]));
    await flush();
    expect(screen.queryByText(C.title)).toBeNull();
  });

  it('a recent search is read in the same way', async () => {
    recentSearches.add('teak kitchen');
    await show(<SearchScreen />);
    await press('teak kitchen');
    expect(bodies('/search/parse')).toEqual([{ q: 'teak kitchen', surface: 'ideas' }]);
  });

  it('a server that cannot read sentences means a plain word search', async () => {
    parse = () => {
      throw new ApiError('INTERNAL_ERROR', 500, 'r');
    };
    await show(<SearchScreen />);
    await say(FIELD, SAID);
    expect(bodies('/ideas/search')).toEqual([{ q: SAID, filters: {}, limit: 20 }]);
  });

  it('too many searches says so and searches nothing; no connection searches nothing', async () => {
    parse = () => {
      throw new ApiError('RATE_LIMITED', 429, 'r');
    };
    await show(<SearchScreen />);
    await say(FIELD, SAID);
    expect(
      screen.getByText('Too many searches in a short time. Wait a minute and try again.'),
    ).toBeTruthy();
    parse = () => {
      throw new NetworkError('r', false);
    };
    await say(FIELD, SAID);
    expect(bodies('/ideas/search')).toHaveLength(0);
  });

  it('offline the filters stay and cannot be used', async () => {
    // Filters the feed knows need no request, so only the button itself can hold them back.
    parse = () => read([ROOM]);
    await show(<SearchScreen />);
    await say(FIELD, SAID);
    connect(false);
    await press(C.show);
    expect(mockBack).not.toHaveBeenCalled();
    expect(screen.getByText(C.title)).toBeTruthy();
  });

  it('PT-06: a budget filter names the words it came from', async () => {
    v2 = true;
    parse = () =>
      read([ROOM, chip('budget', 'premium', 'Premium', 'synonym')], {
        scope_chips: [
          { key: 'budget', value: 'premium', label: 'Premium', words: 'high end' },
        ] as SearchParseResult['scope_chips'],
      });
    await show(<SearchScreen />);
    await say(FIELD, 'high end bedroom');
    expect(bodies('/search/parse')).toEqual([
      { q: 'high end bedroom', surface: 'ideas', scope: 'ideas' },
    ]);
    expect(screen.getByLabelText('Budget, Premium, remove').props.accessibilityHint).toBe(
      C.fromSaid('high end'),
    );
  });

  it('PT-06: results matched by words are marked so, and ones Tatva AI read are not', async () => {
    parse = () => read([ROOM, TEAK], { mode: 'words_only', reason: 'guest' });
    await show(<SearchScreen />);
    await say(FIELD, SAID);
    await press(C.show);
    expect(ideasSearchSession.get()).toMatchObject({ byWords: true });
    parse = () => read([ROOM, TEAK]);
    await say(FIELD, SAID);
    await press(C.show);
    expect(ideasSearchSession.get()!.byWords).toBeUndefined();
  });

  it('switched off, a submit searches at once', async () => {
    on = false;
    await show(<SearchScreen />);
    await say(FIELD, SAID);
    expect(bodies('/search/parse')).toHaveLength(0);
    expect(bodies('/ideas/search')).toEqual([{ q: SAID, filters: {}, limit: 20 }]);
  });
});

describe('the kept search on Ideas', () => {
  const state = {
    q: '',
    filters: {
      colour_family: ['beige'],
      material: ['teak'],
      budget: 'premium' as const,
    },
    chips: [],
    residual: '',
    labels: { 'colour_family:beige': 'Beige', 'material:teak': 'Teak' },
  };

  it('a colour or a material is asked with POST, and its chips are named', async () => {
    routes['POST /ideas/search'] = () => results();
    ideasSearchSession.set(state);
    await show(<IdeasFeed />);
    expect(bodies('/ideas/search')).toEqual([{ filters: state.filters, limit: 20 }]);
    for (const l of ['Colour: Beige', 'Material: Teak', 'Budget: Premium'])
      expect(screen.getByLabelText(`Remove ${l}`)).toBeTruthy();
  });

  it('PT-06: says the results were matched by words', async () => {
    routes['POST /ideas/search'] = () => results();
    ideasSearchSession.set({ ...state, byWords: true });
    await show(<IdeasFeed />);
    expect(screen.getByTestId('ideas-by-words').props.children).toBe('Matched by words');
  });

  it('PT-06: with nothing found, offers the search without one filter, with its count', async () => {
    v2 = true;
    routes['POST /ideas/search'] = () => results();
    routes['POST /ideas/search/counts'] = () => ({ counts: [0, 24, 2] });
    ideasSearchSession.set(state);
    await show(<IdeasFeed />);
    const asked = bodies('/ideas/search/counts') as { searches: { filters: object }[] }[];
    expect(asked).toHaveLength(1);
    expect(asked[0]!.searches).toHaveLength(3);
    const offers = screen.getAllByText(/^Remove .* more$/).map((t) => String(t.props.children));
    expect(offers).toHaveLength(2);
    expect(offers[0]).toMatch(/to see 24 more$/);
    // Taking the offer runs the very search that was counted.
    fireEvent.press(screen.getByText(offers[0]!));
    await flush();
    expect(bodies('/ideas/search').at(-1)).toMatchObject(asked[0]!.searches[1]!);
  });

  it('the filter sheet counts them with POST and keeps their names', async () => {
    routes['POST /ideas/search'] = () => results({ result_count: 4 });
    routes['GET /taxonomy/styles'] = () => ({ data: [] });
    routes['GET /ideas'] = () => ({ ...results(), next_cursor: 'more' });
    ideasSearchSession.set(state);
    await show(<IdeasFeed />);
    await press('Filters, 3 selected');
    await act(() => new Promise((r) => setTimeout(r, 400)));
    await flush();
    expect(bodies('/ideas/search').at(-1)).toEqual({ filters: state.filters, limit: 1 });
    fireEvent.press(screen.getByText('Show 4 ideas'));
    await flush();
    expect(screen.getByLabelText('Remove Colour: Beige')).toBeTruthy();

    // Clearing them all in the sheet ends the search.
    await press('Filters, 3 selected');
    fireEvent.press(screen.getAllByText('Clear all').at(-1)!);
    await act(() => new Promise((r) => setTimeout(r, 400)));
    fireEvent.press(screen.getByText(/^Show \d* ?ideas$/));
    await flush();
    expect(ideasSearchSession.get()).toBeNull();
  });

  it('each one counts and can be removed; the last one clears the search', () => {
    expect(filterCount(state.filters)).toBe(3);
    const one = removeApplied(state, 'filter:material:teak')!;
    expect(one.filters.material).toEqual([]);
    const two = removeApplied(one, 'filter:colour_family:beige')!;
    expect(two.filters.colour_family).toEqual([]);
    expect(two.filters.budget).toBe('premium');
    expect(removeApplied(two, 'filter:budget:premium')).toBeNull();
  });
});

describe('Studio search', () => {
  const FIELD = /^Search designs/;
  beforeEach(() => {
    routes['POST /studio/find'] = () => ({ ...results({ related: [] }), scope: 'designs' });
  });

  it('shows the filters first, then searches with the ones kept', async () => {
    await show(<StudioSearchScreen />);
    await say(FIELD, SAID);
    expect(bodies('/search/parse')).toEqual([{ q: SAID, surface: 'studio' }]);
    expect(bodies('/studio/find')).toHaveLength(0);
    await press('Style, Japandi, remove');
    expect(bodies('/studio/find')).toHaveLength(0);
    // The server names the filters it used; the screen shows those.
    routes['POST /studio/find'] = () => ({
      ...results({ related: [], interpreted: [ROOM, TEAK], result_count: 1 }),
      scope: 'designs',
    });
    await press(C.show);
    const [asked] = bodies('/studio/find') as { q?: string; chips: object[] }[];
    expect(asked!.q).toBeUndefined();
    expect(asked!.chips).toEqual([
      { kind: 'room', slug: 'bedroom' },
      { kind: 'material', slug: 'teak' },
    ]);
    expect(screen.queryByText(C.title)).toBeNull();
    expect(screen.getByLabelText('Room, Bedroom, remove')).toBeTruthy();
  });

  it('with no filter left the sentence is searched as words', async () => {
    parse = () => read([]);
    await show(<StudioSearchScreen />);
    await say(FIELD, SAID);
    await press(C.show);
    expect(bodies('/studio/find')).toMatchObject([{ q: SAID }]);
  });

  it('a failure to read searches the words; switched off it searches at once', async () => {
    parse = () => {
      throw new ApiError('INTERNAL_ERROR', 500, 'r');
    };
    await show(<StudioSearchScreen />);
    await say(FIELD, SAID);
    expect(bodies('/studio/find')).toMatchObject([{ q: SAID }]);
    on = false;
    screen.unmount();
    mockRequest.mockClear();
    await show(<StudioSearchScreen />);
    await say(FIELD, SAID);
    expect(bodies('/search/parse')).toHaveLength(0);
    expect(bodies('/studio/find')).toHaveLength(1);
  });

  it('PT-06: with nothing found, offers the search without one filter, for the words searched only', async () => {
    v2 = true;
    routes['POST /studio/find'] = () => ({
      ...results({ related: [], interpreted: [ROOM, TEAK] }),
      scope: 'designs',
    });
    routes['POST /studio/find/counts'] = () => ({ counts: [0, 24] });
    await show(<StudioSearchScreen />);
    await say(FIELD, SAID);
    await press(C.show);
    await flush();
    const offer = 'Remove Teak to see 24 more';
    expect(screen.getByText(offer)).toBeTruthy();
    expect(screen.queryByText(/^Remove Bedroom to see/)).toBeNull();
    // Words being typed were not searched for, so nothing is counted for them.
    fireEvent.changeText(screen.getByLabelText(FIELD), 'zz 4');
    await flush();
    expect(screen.queryByText(offer)).toBeNull();
    fireEvent.changeText(screen.getByLabelText(FIELD), 'zz 45');
    await flush();
    expect(bodies('/studio/find/counts')).toHaveLength(1);
  });

  it('PT-06: taking the offer runs the very search that was counted', async () => {
    v2 = true;
    routes['POST /studio/find'] = () => ({
      ...results({ related: [], interpreted: [ROOM, TEAK] }),
      scope: 'designs',
    });
    routes['POST /studio/find/counts'] = () => ({ counts: [0, 24] });
    await show(<StudioSearchScreen />);
    await say(FIELD, SAID);
    await press(C.show);
    await flush();
    const [asked] = bodies('/studio/find/counts') as { searches: object[] }[];
    fireEvent.press(screen.getByText('Remove Teak to see 24 more'));
    await flush();
    expect(bodies('/studio/find').at(-1)).toMatchObject(asked!.searches[1]!);
  });

  it('people are found by name, so their search reads no sentence', async () => {
    await show(<StudioSearchScreen />);
    await say(FIELD, SAID);
    await press(C.show);
    fireEvent.press(screen.getByText('People'));
    await flush();
    await say(FIELD, 'kavya rao');
    expect(bodies('/search/parse')).toHaveLength(1);
    expect(bodies('/studio/find').at(-1)).toMatchObject({ q: 'kavya rao', scope: 'people' });
  });

  it('too many searches shows the wait message', async () => {
    parse = () => {
      throw new ApiError('RATE_LIMITED', 429, 'r');
    };
    await show(<StudioSearchScreen />);
    await say(FIELD, SAID);
    expect(bodies('/studio/find')).toHaveLength(0);
    expect(screen.queryByText(C.title)).toBeNull();
    expect(screen.getByText(/wait/i)).toBeTruthy();
  });
});
