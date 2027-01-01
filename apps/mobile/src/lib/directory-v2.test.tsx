import { nobodyInCity } from '@tatva/core';
import type { TrustBadge } from '@tatva/contracts';
import { act, fireEvent, render, renderHook, screen } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import ResultsScreen from '@/app/discover/results';
import { FilterSheet } from '@/components/discovery/FilterSheet';
import { ProfessionalCard } from '@/components/discovery/ProfessionalCard';
import { ToastProvider } from '@/components/Overlays';
import { NetworkError } from '@/lib/api';
import type * as ApiModule from '@/lib/api';
import {
  directoryBody,
  discoveryApi,
  directoryExtras,
  filterGroups,
  fromSavedQuery,
  handOffFilters,
  NO_FILTERS,
  sameFilters,
  useResults,
  withoutFilter,
  type Filters,
} from '@/lib/discovery';
import { openSearchPlace } from '@/lib/search-scope';

// HZ-06 directory v2 on the phone: while `mvx_directory_v2` is on, reads go to the directory
// route with the new filters, cards say why they are shown, and the sheet offers the new groups.
type RequestOpts = { method?: string; body?: unknown };
const mockRequest = jest.fn<Promise<unknown>, [string, RequestOpts?]>();
jest.mock('@/lib/api', () => {
  const actual = jest.requireActual<typeof ApiModule>('@/lib/api');
  return {
    ...actual,
    api: { request: (path: string, opts?: RequestOpts) => mockRequest(path, opts) },
  };
});
let mockOn = true;
/** PT-06, `mvx_search_v2`. */
let mockScoped = false;
/** PT-06 FR-4, `smc_nl_search`. */
let mockReads = false;
let mockParams: Record<string, string> = { run: '1' };
let mockConnection = 'online';
jest.mock('@/lib/connection', () => ({
  ...jest.requireActual<object>('@/lib/connection'),
  useConnection: () => mockConnection,
}));
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn(), canGoBack: () => true, replace: jest.fn() },
  useLocalSearchParams: () => mockParams,
  useFocusEffect: () => undefined,
  usePathname: () => '/discover/results',
}));
const mockFiles = new Map<string, string>();
jest.mock('expo-file-system', () => ({
  Paths: { cache: { uri: 'file:///cache/' } },
  File: class {
    name: string;
    constructor(_dir: unknown, name: string) {
      this.name = name;
    }
    get exists() {
      return mockFiles.has(this.name);
    }
    create() {
      mockFiles.set(this.name, '');
    }
    write(s: string) {
      mockFiles.set(this.name, s);
    }
    text() {
      return Promise.resolve(mockFiles.get(this.name) ?? '');
    }
  },
}));
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ state: { kind: 'signed_out' } }) }));
jest.mock('@/lib/features', () => ({
  useFeatures: () => ({}),
  currentFeatures: () => ({}),
  featureOn: (_f: unknown, id: string) =>
    (mockOn && id === 'mvx_directory_v2') ||
    (mockScoped && id === 'mvx_search_v2') ||
    (mockReads && id === 'smc_nl_search'),
}));

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const card = (over: Record<string, unknown> = {}) => ({
  id: id(1),
  slug: 'test-pro',
  display_name: 'TEST Pro',
  business_name: null,
  primary_category: { id: id(2), slug: 'carpenters', name: 'Carpenter' },
  categories: [{ id: id(2), slug: 'carpenters', name: 'Carpenter' }],
  localities: [],
  years_experience: null,
  cover: null,
  verified_at: '2026-12-01T00:00:00Z',
  first_reply_median_s: null,
  is_sample: false,
  ...over,
});
const metrics = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};
/** What a sheet needs around it. */
const Frame = ({ children }: { children: ReactNode }) => (
  <SafeAreaProvider initialMetrics={metrics}>{children}</SafeAreaProvider>
);
const BADGE: TrustBadge = {
  code: 'coa_checked',
  label: 'COA checked',
  meaning: 'TEST meaning',
  basis: [{ label: 'COA registration', value: 'Checked' }],
  granted_at: '2026-12-23T03:30:00.000Z',
};

beforeEach(() => {
  mockRequest.mockReset();
  mockOn = true;
  mockScoped = false;
  mockReads = false;
  mockParams = { run: '1' };
  mockConnection = 'online';
  mockFiles.clear();
});

describe('directory v2 reads', () => {
  const f: Filters = {
    ...NO_FILTERS,
    categoryId: id(2),
    budgetBand: '5_to_15l',
    languages: ['hi'],
    respondsWithin: 24,
    pincode: '560034',
  };

  it('sends the new filters in the body and counts them as groups', () => {
    expect(directoryBody('modular kitchen', f, { limit: 20 })).toEqual({
      q: 'modular kitchen',
      category: id(2),
      budget_band: '5_to_15l',
      languages: ['hi'],
      responds_within: 24,
      pincode: '560034',
      limit: 20,
    });
    expect(filterGroups(f)).toBe(5);
  });

  it('reads the directory while the switch is on, keeping reasons and adding the filter lines', async () => {
    mockRequest.mockResolvedValue({
      data: [
        {
          ...card(),
          why: ['Serves 560034'],
          price_from_paise: 150000,
          price_basis: 'per_sqft',
          reply_hours: 5,
        },
      ],
      next_cursor: null,
      meta: {
        ordering_explained: 'No one pays to appear higher.',
        filter_lines: ['Budget: 5 to 15 lakh rupees'],
        result_count: 1,
        relax: [{ filter: 'pincode', count: 2 }],
        rating_filter: true,
        match_saved: false,
        capabilities: ['directory_v2'],
      },
    });
    const list = await discoveryApi.list(f);
    expect(directoryExtras(list.meta)!.relax).toEqual([{ filter: 'pincode', count: 2 }]);
    expect(mockRequest.mock.calls[0]![0]).toBe('/professionals/directory');
    expect(mockRequest.mock.calls[0]![1]).toMatchObject({ method: 'POST' });
    expect(list.meta!.ordering_explained).toBe(
      'Budget: 5 to 15 lakh rupees\nNo one pays to appear higher.',
    );
    expect((list.data[0] as unknown as { why: string[] }).why).toEqual(['Serves 560034']);
  });

  it('the results list itself sends the new filters, not only the live count', async () => {
    mockRequest.mockResolvedValue({ data: [], next_cursor: null, meta: null });
    renderHook(() => useResults({ text: null, filters: f }, { screenId: 'H-31' }));
    await act(async () => {
      await Promise.resolve();
    });
    expect(mockRequest.mock.calls[0]![1]!.body).toMatchObject({
      budget_band: '5_to_15l',
      languages: ['hi'],
      responds_within: 24,
      pincode: '560034',
    });
  });

  it('sends rating and saved matching, removes one filter, and reads a saved search back', () => {
    const rated: Filters = {
      ...NO_FILTERS,
      styleIds: [id(7)],
      minRating: 4,
      includeNew: true,
      matchSaved: true,
    };
    expect(directoryBody(null, rated)).toEqual({
      style_ids: [id(7)],
      min_rating: 4,
      include_new: true,
      match_saved: true,
    });
    expect(withoutFilter(rated, 'min_rating')).toMatchObject({
      minRating: null,
      includeNew: false,
    });
    expect(directoryBody(null, fromSavedQuery(directoryBody(null, f) as never))).toEqual(
      directoryBody(null, f),
    );
  });

  it('INT-01: a city is a filter of its own, sent only when there is one', () => {
    const there: Filters = { ...NO_FILTERS, city: 'indore' };
    expect(directoryBody(null, there)).toEqual({ city: 'indore' });
    expect(directoryBody(null, NO_FILTERS)).toEqual({});
    expect(filterGroups(there)).toBe(1);
    expect(sameFilters(there, NO_FILTERS)).toBe(false);
    expect(withoutFilter(there, 'city').city).toBeNull();
  });

  it('keeps the old list route while the switch is off', async () => {
    mockOn = false;
    mockRequest.mockResolvedValue({ data: [], next_cursor: null, meta: null });
    await discoveryApi.list(NO_FILTERS);
    expect(mockRequest.mock.calls[0]![0]).toBe('/professionals');
  });
});

describe('directory v2 screens', () => {
  it('PT-06: opens on its own scope and runs the words another scope brought', async () => {
    mockScoped = true;
    mockParams = { focus: '1' };
    mockRequest.mockImplementation((path) =>
      Promise.resolve(
        path === '/professionals/directory'
          ? { data: [card()], next_cursor: null, meta: null }
          : { data: [] },
      ),
    );
    openSearchPlace('professionals', 'modular kitchen');
    render(
      <SafeAreaProvider initialMetrics={metrics}>
        <ToastProvider>
          <ResultsScreen />
        </ToastProvider>
      </SafeAreaProvider>,
    );
    await act(async () => {
      for (let i = 0; i < 20; i += 1) await Promise.resolve();
    });
    expect(screen.getByTestId('search-scope-professionals').props.accessibilityState).toMatchObject(
      { selected: true },
    );
    const asked = mockRequest.mock.calls.filter((c) => c[0] === '/professionals/directory');
    expect(asked[0]![1]!.body).toMatchObject({ q: 'modular kitchen' });
  });

  /** The staging answers to these sentences, 27 Dec 2026. */
  const PARSED: Record<string, unknown> = {
    'carpenter in delhi who speaks hindi under 8 lakh for my kitchen': {
      chips: [
        { kind: 'trade', slug: 'carpenters', label: 'Carpenter', source: 'exact' },
        { kind: 'room', slug: 'kitchen', label: 'Kitchen', source: 'exact' },
      ],
      not_understood: ['delhi', 'who', 'speaks', 'hindi'].map((text) => ({
        text,
        reason: 'unknown',
      })),
      mode: 'words_only',
      scope_chips: [
        { key: 'trade', value: 'carpenters', label: 'Carpenter' },
        { key: 'budget_band', value: '5_to_15l', label: '5 to 15 lakh', words: 'under 8 lakh' },
        { key: 'language', value: 'hi', label: 'Hindi' },
      ],
      scope_not_used: ['Kitchen'],
    },
    'kavya malhotra': {
      chips: [],
      not_understood: ['kavya', 'malhotra'].map((text) => ({ text, reason: 'unknown' })),
      mode: 'words_only',
      scope_chips: [],
      scope_not_used: [],
    },
  };
  const answerSentences = () =>
    mockRequest.mockImplementation((path, opts) =>
      Promise.resolve(
        path === '/professionals/directory'
          ? { data: [card()], next_cursor: null, meta: null }
          : path === '/search/parse'
            ? PARSED[(opts!.body as { q: string }).q.toLowerCase()]
            : path.startsWith('/taxonomy/categories')
              ? { data: [{ id: id(2), slug: 'carpenters', name: 'Carpenter' }] }
              : { data: [] },
      ),
    );
  const asks = () =>
    mockRequest.mock.calls
      .filter((c) => c[0] === '/professionals/directory')
      .map((c) => c[1]!.body);
  const settle = () =>
    act(async () => {
      await new Promise((r) => setTimeout(r, 30));
    });
  const SENTENCE = 'Carpenter in Delhi who speaks Hindi under 8 lakh for my kitchen';
  const screenOf = () => (
    <Frame>
      <ToastProvider>
        <ResultsScreen />
      </ToastProvider>
    </Frame>
  );

  it('PT-06 FR-4: a sentence becomes the trade, budget and language filters, and an unknown place stays typed', async () => {
    mockScoped = mockReads = true;
    mockParams = {};
    answerSentences();
    render(screenOf());
    await settle();
    fireEvent.changeText(screen.getByLabelText('Search professionals'), SENTENCE);
    fireEvent(screen.getByLabelText('Search professionals'), 'submitEditing');
    await settle();
    expect(asks()).toEqual([
      expect.objectContaining({
        q: 'delhi',
        category: id(2),
        budget_band: '5_to_15l',
        languages: ['hi'],
      }),
    ]);
    expect(screen.getByText('5 to 15 lakh rupees, from "under 8 lakh"')).toBeTruthy();
    expect(screen.getByText('Not used here: Kitchen')).toBeTruthy();
    expect(screen.getByLabelText('Search professionals').props.value).toBe('delhi');
  });

  it.each([
    ['as a sentence', SENTENCE, true, true],
    ['as plain words', 'rawat delhi', false, true],
    ['with no city in it', 'rawat', false, false],
  ])('a city typed %s takes the place of the area chosen before', async (_n, words, reads, off) => {
    mockScoped = true;
    mockReads = reads;
    mockParams = { run: '1' };
    answerSentences();
    handOffFilters({ ...NO_FILTERS, localityIds: [id(7)] });
    render(screenOf());
    await settle();
    fireEvent.changeText(screen.getByLabelText('Search professionals'), words);
    fireEvent(screen.getByLabelText('Search professionals'), 'submitEditing');
    await settle();
    const last = asks().at(-1) as Record<string, unknown>;
    expect('locality' in last).toBe(!off);
  });

  it('PT-06 FR-7: the budget chip comes before the city, in sight before the row is scrolled', async () => {
    mockScoped = true;
    answerSentences();
    handOffFilters({ ...NO_FILTERS, budgetBand: '5_to_15l', city: 'gurugram' });
    render(screenOf());
    await settle();
    const names = screen.getAllByRole('button', { name: /lakh rupees|Gurugram/ });
    expect(names.map((n) => String(n.props.accessibilityLabel))).toEqual([
      expect.stringContaining('5 to 15 lakh rupees'),
      expect.stringContaining('Gurugram'),
    ]);
  });

  it('PT-06 FR-5: a place nobody serves can be taken off in one tap, with how many are there without it', async () => {
    mockScoped = mockReads = true;
    mockParams = {};
    mockRequest.mockImplementation((path, opts) => {
      const body = (opts?.body ?? {}) as { q?: string; count_only?: boolean };
      return Promise.resolve(
        path === '/professionals/directory'
          ? body.count_only
            ? { count: body.q ? 0 : 2 }
            : { data: body.q ? [] : [card()], next_cursor: null, meta: page([], []).meta }
          : path === '/search/parse'
            ? {
                chips: [{ kind: 'trade', slug: 'carpenters', label: 'Carpenter', source: 'exact' }],
                not_understood: [{ text: 'noida', reason: 'unknown' }],
                mode: 'words_only',
                scope_chips: [{ key: 'trade', value: 'carpenters', label: 'Carpenter' }],
                scope_not_used: [],
              }
            : path.startsWith('/taxonomy/categories')
              ? { data: [{ id: id(2), slug: 'carpenters', name: 'Carpenter' }] }
              : { data: [] },
      );
    });
    render(screenOf());
    await settle();
    fireEvent.changeText(screen.getByLabelText('Search professionals'), 'Carpenter Noida');
    fireEvent(screen.getByLabelText('Search professionals'), 'submitEditing');
    const drop = await screen.findByRole('button', { name: 'Remove "noida" to see 2 more' });
    fireEvent.press(drop);
    await settle();
    expect(screen.getByText('TEST Pro')).toBeTruthy();
    expect(screen.getByLabelText('Search professionals').props.value).toBe('');
    const last = asks().at(-1) as { q?: string; category?: string };
    expect(last).toMatchObject({ category: id(2) });
    expect(last.q).toBeUndefined();
  });

  it('PT-06 FR-4: a sentence brought from another scope is read too, once', async () => {
    mockScoped = mockReads = true;
    mockParams = { focus: '1' };
    answerSentences();
    openSearchPlace('professionals', SENTENCE);
    render(screenOf());
    await settle();
    await settle();
    expect(asks()).toHaveLength(1);
    expect(asks()[0]).toMatchObject({ category: id(2), languages: ['hi'] });
  });

  it('PT-06 FR-4: a name, or a sentence nobody can read, is searched for as typed', async () => {
    mockScoped = mockReads = true;
    mockParams = {};
    answerSentences();
    render(screenOf());
    await settle();
    const field = screen.getByLabelText('Search professionals');
    fireEvent.changeText(field, 'Kavya Malhotra');
    fireEvent(field, 'submitEditing');
    await settle();
    expect(asks().at(-1)).toMatchObject({
      q: expect.stringMatching(/^kavya malhotra$/i) as string,
    });
    fireEvent.changeText(field, 'something unreadable');
    fireEvent(field, 'submitEditing');
    await settle();
    expect(asks().at(-1)).toMatchObject({
      q: expect.stringMatching(/^something unreadable$/i) as string,
    });
  });

  it('PT-06: a suggested style past the third replaces the oldest, so the search is still allowed', async () => {
    mockScoped = true;
    const fourth = id(94);
    mockRequest.mockImplementation((path) =>
      Promise.resolve(
        path === '/professionals/directory'
          ? { data: [card()], next_cursor: null, meta: null }
          : path.startsWith('/studio/search/suggest')
            ? { data: [{ kind: 'style', slug: 'japandi', label: 'Japandi' }] }
            : path === '/taxonomy/styles'
              ? { data: [{ id: fourth, slug: 'japandi', name: 'Japandi' }] }
              : { data: [] },
      ),
    );
    handOffFilters({ ...NO_FILTERS, styleIds: [id(91), id(92), id(93)] });
    render(
      <SafeAreaProvider initialMetrics={metrics}>
        <ToastProvider>
          <ResultsScreen />
        </ToastProvider>
      </SafeAreaProvider>,
    );
    fireEvent.changeText(screen.getByLabelText('Search professionals'), 'ja');
    const suggested = await screen.findByLabelText(/^Japandi, /);
    // The words as typed can still be searched for without the keyboard's own key.
    expect(screen.getByText('Search for "ja"', { includeHiddenElements: false })).toBeTruthy();
    fireEvent.press(suggested);
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
    const asked = mockRequest.mock.calls.filter((c) => c[0] === '/professionals/directory');
    expect(asked.at(-1)![1]!.body).toMatchObject({ style_ids: [id(92), id(93), fourth] });
  });

  it('the remove-filter button asks again without that filter', async () => {
    mockRequest.mockImplementation((path, opts) =>
      Promise.resolve(
        path === '/professionals/directory'
          ? {
              data: [],
              next_cursor: null,
              meta: {
                ordering_explained: 'No one pays to appear higher.',
                filter_lines: [],
                result_count: 0,
                relax: (opts!.body as { pincode?: string }).pincode
                  ? [{ filter: 'pincode', count: 2 }]
                  : [],
                rating_filter: false,
                match_saved: false,
                capabilities: ['directory_v2'],
              },
            }
          : { data: [] },
      ),
    );
    handOffFilters({ ...NO_FILTERS, pincode: '560034' });
    render(
      <SafeAreaProvider initialMetrics={metrics}>
        <ToastProvider>
          <ResultsScreen />
        </ToastProvider>
      </SafeAreaProvider>,
    );
    const settle = () =>
      act(async () => {
        await new Promise((r) => setTimeout(r, 20));
      });
    await settle();
    fireEvent.press(screen.getByRole('button', { name: /remove pincode to see 2 more/i }));
    await settle();
    const bodies = mockRequest.mock.calls
      .filter(([p]) => p === '/professionals/directory')
      .map(([, o]) => o!.body as { pincode?: string });
    expect(bodies.at(-1)).not.toHaveProperty('pincode');
    expect(screen.queryByRole('button', { name: /remove pincode/i })).toBeNull();
  });

  const page = (data: unknown[], relax: unknown[]) => ({
    data,
    next_cursor: null,
    meta: {
      ordering_explained: 'No one pays to appear higher.',
      filter_lines: [],
      result_count: data.length,
      relax,
      rating_filter: false,
      match_saved: false,
      capabilities: ['directory_v2'],
    },
  });
  const openResults = async () => {
    const view = render(
      <SafeAreaProvider initialMetrics={metrics}>
        <ToastProvider>
          <ResultsScreen />
        </ToastProvider>
      </SafeAreaProvider>,
    );
    await act(async () => {
      await new Promise((r) => setTimeout(r, 30));
    });
    return view;
  };

  it('offers what a filter hides while some still match, counting only the ones not shown', async () => {
    mockRequest.mockImplementation((path) =>
      Promise.resolve(
        path === '/professionals/directory'
          ? page([card()], [{ filter: 'pincode', count: 4 }])
          : { data: [] },
      ),
    );
    handOffFilters({ ...NO_FILTERS, pincode: '560034' });
    await openResults();
    expect(screen.getByText('TEST Pro')).toBeTruthy();
    fireEvent.press(screen.getByRole('button', { name: 'Remove Pincode to see 3 more' }));
    await act(async () => {
      await new Promise((r) => setTimeout(r, 30));
    });
    const last = mockRequest.mock.calls.filter(([p]) => p === '/professionals/directory').at(-1)!;
    expect(last[1]!.body).not.toHaveProperty('pincode');
  });

  it('says when the city that was typed was left out, over the results', async () => {
    const line = nobodyInCity('Noida');
    const list = page([card()], []);
    mockRequest.mockImplementation((path) =>
      Promise.resolve(
        path === '/professionals/directory'
          ? { ...list, meta: { ...list.meta, filter_lines: [line] } }
          : { data: [] },
      ),
    );
    handOffFilters({ ...NO_FILTERS, languages: ['hi'] });
    await openResults();
    expect(screen.getByTestId('results-elsewhere')).toHaveTextContent(line);
  });

  it('opened with no connection, shows the last results as saved, without verification marks', async () => {
    mockRequest.mockImplementation((path) =>
      Promise.resolve(
        path === '/professionals/directory' ? page([card()], []) : { data: [], items: [] },
      ),
    );
    handOffFilters({ ...NO_FILTERS, languages: ['hi'] });
    const first = await openResults();
    expect(screen.getByLabelText(/verified/i)).toBeTruthy();
    first.unmount();

    mockParams = {};
    mockConnection = 'offline';
    mockRequest.mockReset();
    mockRequest.mockRejectedValue(new NetworkError('test', false));
    await openResults();
    expect(screen.getByText('TEST Pro')).toBeTruthy();
    expect(screen.getByText('Saved results')).toBeTruthy();
    expect(screen.queryByText(/verified/i)).toBeNull();
    expect(screen.queryByLabelText(/verified/i)).toBeNull();
    // The filters of those results came back with them.
    const asked = mockRequest.mock.calls.find(([p]) => p === '/professionals/directory')!;
    expect(asked[1]!.body).toMatchObject({ languages: ['hi'] });
    expect(mockRequest.mock.calls.some(([p]) => p.startsWith('/professionals/badges'))).toBe(false);
  });

  it('a card says why it is shown and its starting price', () => {
    render(
      <ProfessionalCard
        card={
          {
            ...card(),
            why: ['Serves 560034', 'Speaks Hindi'],
            price_from_paise: 150000,
            price_basis: 'per_sqft',
          } as never
        }
        badges={[BADGE]}
      />,
      { wrapper: Frame },
    );
    expect(screen.getByText('Why you see this: Serves 560034, Speaks Hindi')).toBeTruthy();
    expect(screen.getByText('From Rs 1,500 per sq ft')).toBeTruthy();
    // HZ-11's badges, shown once.
    expect(screen.getAllByText('COA checked')).toHaveLength(1);
    // QA-04 FR-6: the mark carries its month, as on the profile.
    expect(screen.getByText('Verified, Dec 2026')).toBeTruthy();
  });

  it('a badge on a card opens what it means; the card itself opens the profile (HZ-11 FR-3)', () => {
    const open = jest.fn();
    render(<ProfessionalCard card={card()} badges={[BADGE]} onPress={open} />, { wrapper: Frame });
    fireEvent.press(screen.getByRole('button', { name: 'COA checked, badge for TEST Pro' }));
    expect(open).not.toHaveBeenCalled();
    expect(screen.getByText('TEST meaning')).toBeTruthy();
    expect(screen.getByText('COA registration: Checked')).toBeTruthy();
    expect(screen.getByText(/^Given by Tatva on .* Badges cannot be bought\.$/)).toBeTruthy();
    fireEvent.press(screen.getByRole('link', { name: /^TEST Pro, / }));
    expect(open).toHaveBeenCalledTimes(1);
  });

  it('a card says "New on Tatva" below 3 reviews and "4.6 (12 reviews)" from 3 (HZ-05 FR-6)', () => {
    const shown = (rating_avg: number | null, review_count: number | null) =>
      render(<ProfessionalCard card={{ ...card(), rating_avg, review_count } as never} />);
    const few = shown(null, 2);
    expect(screen.getByText('New on Tatva')).toBeTruthy();
    few.unmount();
    const many = shown(4.6, 12);
    expect(screen.getByText('4.6 (12 reviews)')).toBeTruthy();
    expect(screen.queryByText('New on Tatva')).toBeNull();
    many.unmount();
    // Reviews are off: no count, so nothing about them.
    shown(null, null);
    expect(screen.queryByText(/New on Tatva|reviews/)).toBeNull();
  });

  it('the filter sheet offers budget, language, replies and pincode while the switch is on', async () => {
    const onChange = jest.fn<void, [Filters]>();
    render(
      <SafeAreaProvider initialMetrics={metrics}>
        <ToastProvider>
          <FilterSheet
            visible
            onClose={() => undefined}
            trades={[]}
            areas={[]}
            draft={NO_FILTERS}
            onChange={onChange}
            count={{ state: 'ready', total: 14 }}
            onApply={() => undefined}
          />
        </ToastProvider>
      </SafeAreaProvider>,
    );
    await act(async () => {
      await Promise.resolve();
    });
    expect(screen.getByText('Budget')).toBeTruthy();
    expect(screen.getByText('Usually replies within 24 hours')).toBeTruthy();
    fireEvent.press(screen.getByText('5 to 15 lakh rupees'));
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ budgetBand: '5_to_15l' }));
    fireEvent.changeText(screen.getByLabelText('Pincode'), '560034');
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ pincode: '560034' }));
  });
});
