import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import type { BoardsSearchResult } from '@tatva/contracts';
import type * as React from 'react';
import { useState } from 'react';
import { TextInput } from 'react-native';
import type * as ApiModule from '@/lib/api';
import type * as ConnectionModule from '@/lib/connection';
import type * as FeaturesModule from '@/lib/features';
import { openSearchPlace, searchPlaces, takeHandedSearch } from '@/lib/search-scope';
import { recentHits, SEARCH_DEBOUNCE_MS } from '@/lib/universal-search';
import { SearchScreen } from '../ideas/SearchScreen';
import { Relaxed } from './Relaxed';
import {
  SEARCH_SUGGEST_MS,
  SearchSuggestions,
  splitLastWord,
  suggestionRows,
  useSearchSuggestions,
} from './SearchSuggestions';
import { SEARCH_SCOPE as C } from './search-scope-copy';
import { UniversalSearchScreen } from './UniversalSearchScreen';

/** PT-06 (`mvx_search_v2`): one search with a scope, over the three search screens there are. */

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
}));
let mockSignedIn = true;
jest.mock('@/lib/auth', () => ({
  useAuth: () => ({ state: { kind: mockSignedIn ? 'signed_in' : 'signed_out' } }),
}));
jest.mock('@/lib/connection', () => ({
  ...jest.requireActual<typeof ConnectionModule>('@/lib/connection'),
  useConnection: () => 'online',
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
  useFocusEffect: (run: () => void) =>
    jest.requireActual<typeof React>('react').useEffect(run, [run]),
}));

const ON = { state: 'on' as const, missing: [] };
const ALL_ON = { mvx_search_v2: ON, mvx_directory_v2: ON, collections: ON };
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const wait = (ms: number) =>
  act(async () => {
    jest.advanceTimersByTime(ms);
    for (let i = 0; i < 10; i += 1) await Promise.resolve();
  });

beforeEach(() => {
  jest.useFakeTimers();
  mockRequest.mockReset().mockRejectedValue(new Error('not asked here'));
  mockPush.mockReset();
  mockReplace.mockReset();
  mockFeatures = ALL_ON;
  mockSignedIn = true;
  recentHits.clear();
  takeHandedSearch('all', 'ideas', 'professionals', 'boards');
});
afterEach(() => jest.useRealTimers());

describe('the scopes', () => {
  it('Professionals waits for the directory, My boards for an account and boards', () => {
    const f = (over: object) => over as unknown as FeaturesModule.Features;
    expect(searchPlaces(f(ALL_ON), true)).toEqual(['all', 'ideas', 'professionals', 'boards']);
    expect(searchPlaces(f(ALL_ON), false)).toEqual(['all', 'ideas', 'professionals']);
    expect(searchPlaces(f({ mvx_search_v2: ON }), true)).toEqual(['all', 'ideas']);
  });

  it('words go to the other screen in memory, once, and never in the address', () => {
    openSearchPlace('ideas', 'teak kitchen');
    expect(mockReplace.mock.calls).toEqual([['/canvas/search']]);
    expect(takeHandedSearch('professionals')).toBeNull();
    expect(takeHandedSearch('ideas')).toEqual({ place: 'ideas', text: 'teak kitchen' });
    expect(takeHandedSearch('ideas')).toBeNull();
    openSearchPlace('professionals', 'teak kitchen');
    expect(JSON.stringify(mockReplace.mock.calls)).not.toContain('teak');
  });

  it('the switch is not drawn while the feature is off', () => {
    mockFeatures = { mvx_directory_v2: ON, collections: ON };
    render(<UniversalSearchScreen />);
    expect(screen.queryByTestId('search-scope')).toBeNull();
  });

  it('choosing Ideas opens the Ideas search in place of this one, with the words', () => {
    render(<UniversalSearchScreen />);
    fireEvent.changeText(screen.getByLabelText('Search Tatva'), 'oak');
    fireEvent.press(screen.getByTestId('search-scope-ideas'));
    expect(mockReplace).toHaveBeenCalledWith('/canvas/search');
    expect(takeHandedSearch('ideas')?.text).toBe('oak');
  });

  it('words carried to Ideas are suggested for at once, before another letter', async () => {
    mockRequest.mockImplementation((path) =>
      path.startsWith('/studio/search/suggest')
        ? Promise.resolve({
            data: [{ kind: 'room', slug: 'kitchen', label: 'Kitchen' }],
            cities: [],
          })
        : Promise.reject(new Error('not asked here')),
    );
    openSearchPlace('ideas', 'kit');
    render(<SearchScreen />);
    await wait(SEARCH_SUGGEST_MS);
    expect(within(screen.getByTestId('suggest-rooms')).getByText('Kitchen')).toBeTruthy();
  });

  it('an empty box offers the popular words in All, and one puts its word in the box', async () => {
    mockRequest.mockImplementation((path) =>
      path === '/studio/search/popular'
        ? Promise.resolve({ data: [{ kind: 'room', slug: 'kitchen', label: 'Kitchen' }] })
        : Promise.reject(new Error('not asked here')),
    );
    render(<UniversalSearchScreen />);
    await wait(0);
    fireEvent.press(
      within(screen.getByTestId('search-popular')).getByRole('button', { name: 'Kitchen' }),
    );
    expect(screen.getByLabelText('Search Tatva').props.value).toBe('Kitchen');
    expect(screen.queryByTestId('search-popular')).toBeNull();
  });

  it('a scope answers its first press while the keyboard is up', () => {
    render(<UniversalSearchScreen />);
    expect(screen.getByTestId('search-scope').props.keyboardShouldPersistTaps).toBe('handled');
  });
});

describe('My boards', () => {
  const found: BoardsSearchResult = {
    data: [
      {
        board_id: id(1),
        board_name: 'Kitchen ideas',
        shared: false,
        name_matched: false,
        total_items: 5,
        items: [
          { item_id: id(11), kind: 'idea', matched: 'note', text: 'teak shelf above the sink' },
          { item_id: id(12), kind: 'idea', matched: 'liked', text: 'Material' },
        ],
      },
      {
        board_id: id(2),
        board_name: 'Teak things',
        shared: true,
        name_matched: true,
        total_items: 0,
        items: [],
      },
    ],
  };
  const open = async () => {
    openSearchPlace('boards', 'teak');
    render(<UniversalSearchScreen />);
    await wait(SEARCH_DEBOUNCE_MS);
  };

  it('asks for boards only, in the body, and says what matched', async () => {
    mockRequest.mockResolvedValue(found);
    await open();
    expect(mockRequest.mock.calls.map((c) => c[0])).toEqual(['/boards/search']);
    expect(mockRequest.mock.calls[0]![1]).toMatchObject({ method: 'POST', body: { q: 'teak' } });
    expect(screen.getByText('2 boards')).toBeTruthy();
    expect(screen.getByText(/Note: teak shelf above the sink/)).toBeTruthy();
    expect(screen.getByText(/and 3 more on this board/)).toBeTruthy();
    fireEvent.press(screen.getByTestId(`search-hit-boards-${id(1)}`));
    expect(mockPush).toHaveBeenLastCalledWith(`/boards/${id(1)}`);
    fireEvent.press(screen.getByTestId(`search-hit-boards-${id(2)}`));
    expect(mockPush).toHaveBeenLastCalledWith(`/boards/member/${id(2)}`);
    // What a note said is not kept in "Recent".
    expect(JSON.stringify(recentHits.list())).not.toContain('sink');
  });

  it('says when nothing matches', async () => {
    mockRequest.mockResolvedValue({ data: [] });
    await open();
    expect(screen.getByText(C.boardsNone('teak'))).toBeTruthy();
  });

  it('a failure can be tried again', async () => {
    await open();
    expect(screen.getByText(C.failedTitle)).toBeTruthy();
    mockRequest.mockResolvedValue(found);
    fireEvent.press(screen.getByText('Try again'));
    await wait(SEARCH_DEBOUNCE_MS);
    expect(screen.getByText('Kitchen ideas')).toBeTruthy();
  });

  it('is not searched when signed out, and has no tab', () => {
    mockSignedIn = false;
    render(<UniversalSearchScreen />);
    expect(screen.queryByTestId('search-scope-boards')).toBeNull();
    expect(screen.getByTestId('search-scope-professionals')).toBeTruthy();
  });
});

describe('suggestions', () => {
  const rows = [
    { kind: 'room' as const, slug: 'pooja', label: 'Pooja room' },
    { kind: 'trade' as const, slug: 'painters', label: 'Painters' },
    { kind: 'theme' as const, slug: 'pastel', label: 'Pastel' },
  ];
  const picked = jest.fn();
  function Box() {
    const [q, setQ] = useState('');
    const { state } = useSearchSuggestions(q, 'ideas', false);
    return (
      <>
        <TextInput accessibilityLabel="box" value={q} onChangeText={setQ} />
        <SearchSuggestions state={state} onPick={picked} />
      </>
    );
  }
  const asked = () => mockRequest.mock.calls.map((c) => c[0]).filter((p) => p.includes('/suggest'));

  it('group rooms, professionals and cities, from the second letter, for the word being typed', async () => {
    mockRequest.mockImplementation((path) =>
      path.includes('/suggest')
        ? Promise.resolve({ data: rows, cities: [{ slug: 'pune', label: 'Pune' }] })
        : Promise.resolve({ data: [] }),
    );
    render(<Box />);
    fireEvent.changeText(screen.getByLabelText('box'), 'p');
    await wait(SEARCH_SUGGEST_MS);
    expect(asked()).toEqual([]);
    fireEvent.changeText(screen.getByLabelText('box'), 'teak p1');
    await wait(SEARCH_SUGGEST_MS);
    expect(asked()).toEqual([]);
    fireEvent.changeText(screen.getByLabelText('box'), 'teak pa');
    await wait(SEARCH_SUGGEST_MS);
    expect(asked()).toEqual(['/studio/search/suggest?q=pa&scope=ideas']);
    expect(within(screen.getByTestId('suggest-rooms')).getByText('Pooja room')).toBeTruthy();
    expect(within(screen.getByTestId('suggest-professionals')).getByText('Painters')).toBeTruthy();
    fireEvent.press(within(screen.getByTestId('suggest-places')).getByText('Pune'));
    expect(picked).toHaveBeenCalledWith({ kind: 'city', slug: 'pune', label: 'Pune' });
  });

  it('ask nothing while the feature is off, and a failure shows nothing', async () => {
    mockFeatures = {};
    const { unmount } = render(<Box />);
    fireEvent.changeText(screen.getByLabelText('box'), 'poo');
    await wait(SEARCH_SUGGEST_MS);
    expect(mockRequest).not.toHaveBeenCalled();
    unmount();
    mockFeatures = ALL_ON;
    render(<Box />);
    fireEvent.changeText(screen.getByLabelText('box'), 'poo');
    await wait(SEARCH_SUGGEST_MS);
    expect(asked()).toHaveLength(1);
    expect(screen.queryByTestId('suggest-rooms')).toBeNull();
  });

  it('each scope is offered only what it can act on', () => {
    const cities = [{ slug: 'pune', label: 'Pune' }];
    expect(suggestionRows('professionals', rows, cities).map((r) => r.slug)).toEqual(['painters']);
    expect(suggestionRows('ideas', rows, cities).map((r) => r.slug)).toEqual([
      'pooja',
      'painters',
      'pastel',
      'pune',
    ]);
    expect(splitLastWord(' teak  pooja ro')).toEqual({ before: 'teak pooja', word: 'ro' });
  });
});

describe('a search that found nothing', () => {
  const options = [
    { id: 'a', label: 'Pune', search: { q: 'a' } },
    { id: 'b', label: 'Japandi', search: { q: 'b' } },
    { id: 'c', label: 'Teak', search: { q: 'c' } },
  ];
  it('names each filter whose removal finds something, most first', async () => {
    const count = jest.fn(() => Promise.resolve([3, 0, 24]));
    const onPick = jest.fn();
    render(<Relaxed options={options} count={count} onPick={onPick} />);
    await wait(0);
    expect(count).toHaveBeenCalledTimes(1);
    expect(count).toHaveBeenCalledWith([{ q: 'a' }, { q: 'b' }, { q: 'c' }]);
    const offers = screen.getAllByText(/^Remove /).map((t) => t.props.children as unknown);
    expect(offers).toEqual(['Remove Teak to see 24 more', 'Remove Pune to see 3 more']);
    fireEvent.press(screen.getByText('Remove Teak to see 24 more'));
    expect(onPick).toHaveBeenCalledWith(options[2]);
  });

  it('counts nothing while the feature is off', async () => {
    mockFeatures = {};
    const count = jest.fn(() => Promise.resolve([3, 0, 24]));
    render(<Relaxed options={options} count={count} onPick={jest.fn()} />);
    await wait(0);
    expect(count).not.toHaveBeenCalled();
    expect(screen.queryByTestId('search-relax')).toBeNull();
  });
});
