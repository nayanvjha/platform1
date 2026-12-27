import type * as React from 'react';
import { Dimensions } from 'react-native';
import type * as RN from 'react-native';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import type * as ApiModule from '@/lib/api';
import type * as ConnectionModule from '@/lib/connection';
import type * as FeaturesModule from '@/lib/features';
import { setCacheScope } from '@/lib/offline-cache';
import { productsSearchable, recentHits, SEARCH_DEBOUNCE_MS } from '@/lib/universal-search';
import { UniversalSearchScreen } from './UniversalSearchScreen';

/**
 * dp-search: the universal search screen fans out, client-side, across the existing Ideas,
 * professionals and (now `q`-aware) home-projects/boards reads (`@/lib/universal-search`), and
 * groups them into Projects, Ideas, Professionals and Collections, each with its own loading, empty,
 * failed and offline state, so one group failing never blanks the rest. Mocks follow the existing
 * `@/lib/api` and `expo-router` pattern used by `a2-canvas-search.test.tsx`.
 */

type RequestOpts = { method?: string; body?: unknown };
const mockRequest = jest.fn<Promise<unknown>, [string, RequestOpts?]>();
jest.mock('@/lib/api', () => {
  const actual = jest.requireActual<typeof ApiModule>('@/lib/api');
  return {
    ...actual,
    api: { request: (path: string, opts?: RequestOpts) => mockRequest(path, opts) },
  };
});

let mockFeatures: Record<string, { state: 'on' | 'off' }> = {};
jest.mock('@/lib/features', () => ({
  ...jest.requireActual<typeof FeaturesModule>('@/lib/features'),
  useFeatures: () => mockFeatures,
}));
jest.mock('@/components/ai/PrivateImage', () => {
  const { Text } = jest.requireActual<typeof RN>('react-native');
  return {
    PrivateImage: ({ via, variant }: { via: string; variant: string }) => (
      <Text>{`private:${variant}:${via}`}</Text>
    ),
  };
});

const mockRecheck = jest.fn<void, []>();
let mockConnection: 'online' | 'offline' | 'reconnecting' = 'online';
jest.mock('@/lib/connection', () => ({
  ...jest.requireActual<typeof ConnectionModule>('@/lib/connection'),
  useConnection: () => mockConnection,
  recheckConnection: () => mockRecheck(),
}));

const mockPush = jest.fn<void, unknown[]>();
const mockBack = jest.fn<void, []>();
jest.mock('expo-router', () => ({
  router: {
    push: (...a: unknown[]) => mockPush(...a),
    back: () => mockBack(),
    canGoBack: () => true,
  },
  useFocusEffect: (run: () => void) =>
    jest.requireActual<typeof React>('react').useEffect(run, [run]),
}));

const project = {
  id: 'proj-1',
  name: 'Juhu Flat Renovation',
  archived: false,
  plan_count: 2,
  updated_at: '2026-01-01T00:00:00Z',
  cover: null,
};
const idea = {
  id: 'idea-1',
  project_id: 'p-1',
  project_title: 'Warm kitchen',
  professional: { id: 'pro-1', slug: 'meera-shah', display_name: 'Meera Shah', verified: true },
  image: {
    file_id: 'f1',
    display: 'https://x/d.jpg',
    thumb: null,
    w400: null,
    w800: null,
    width: null,
    height: null,
    placeholder_hash: null,
    alt: '',
  },
  room_type: 'kitchen',
  styles: [],
  caption: null,
  is_main: true,
  pair: null,
  published_at: '2026-01-01T00:00:00Z',
  is_sample: false,
};
const pro = {
  id: 'pro-1',
  slug: 'meera-shah',
  display_name: 'Meera Shah',
  business_name: null,
  primary_category: { id: 'c1', slug: 'interior', name: 'Interior design' },
  categories: [],
  localities: [],
  years_experience: 5,
  cover: null,
  verified_at: '2026-01-01T00:00:00Z',
  first_reply_median_s: null,
  is_sample: false,
};
const board = {
  id: 'board-1',
  name: 'Reading nook',
  room_type: null,
  cover: null,
  cover_kind: 'empty',
  cover_swatches: [],
  thumbs: [],
  item_count: 3,
  tag: null,
  last_edited_at: '2026-01-01T00:00:00Z',
};

function okAll() {
  mockRequest.mockImplementation((path: string) => {
    if (path.startsWith('/home-projects'))
      return Promise.resolve({ items: [project], next_cursor: null });
    if (path === '/ideas/search')
      return Promise.resolve({
        data: [idea],
        next_cursor: null,
        meta: {
          thin_supply: false,
          styles_active: false,
          interpreted: [],
          residual: '',
          result_count: 1,
          truncated: false,
        },
      });
    if (path === '/professionals/search')
      return Promise.resolve({ data: [pro], next_cursor: null });
    if (path.startsWith('/boards')) return Promise.resolve({ data: [board], next_cursor: null });
    return Promise.reject(new Error(`unexpected ${path}`));
  });
}

async function type(q: string) {
  fireEvent.changeText(screen.getByLabelText('Search Tatva'), q);
  await act(() => {
    jest.advanceTimersByTime(SEARCH_DEBOUNCE_MS);
    return Promise.resolve();
  });
}

beforeEach(() => {
  jest.useFakeTimers();
  mockConnection = 'online';
  mockFeatures = {};
  mockRequest.mockReset();
  mockPush.mockReset();
  mockRecheck.mockReset();
  setCacheScope('member-a');
  recentHits.clear();
});
afterEach(() => {
  jest.useRealTimers();
});

describe('universal search (dp-search, C-05)', () => {
  it('shows nothing below the field until a query is typed', () => {
    render(<UniversalSearchScreen />);
    expect(screen.queryByTestId('search-section-projects')).toBeNull();
    expect(
      screen.getByText('Search your projects, saved ideas, professionals and boards.'),
    ).toBeTruthy();
  });

  it('fans out across all four groups and renders each one, tapping each to its own route', async () => {
    okAll();
    render(<UniversalSearchScreen />);
    await type('juhu');

    await waitFor(() => expect(screen.getByText('Juhu Flat Renovation')).toBeTruthy());
    expect(screen.getByText('Warm kitchen')).toBeTruthy();
    expect(
      within(screen.getByTestId('search-section-people')).getByText('Meera Shah'),
    ).toBeTruthy();
    expect(screen.getByText('Reading nook')).toBeTruthy();

    // The q is forwarded to the two list routes this dp-search change added it to.
    const paths = mockRequest.mock.calls.map(([p]) => p);
    expect(paths.some((p) => p.includes('/home-projects?archived=false&limit=8&q=juhu'))).toBe(
      true,
    );
    expect(paths.some((p) => p.includes('/boards?limit=8&q=juhu'))).toBe(true);

    fireEvent.press(screen.getByText('Juhu Flat Renovation'));
    expect(mockPush).toHaveBeenCalledWith('/home-projects/proj-1');
    fireEvent.press(screen.getByText('Warm kitchen'));
    expect(mockPush).toHaveBeenCalledWith('/ideas/idea-1');
    fireEvent.press(screen.getByText('Meera Shah'));
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/professionals/[slug]',
      params: { slug: 'meera-shah' },
    });
    fireEvent.press(screen.getByText('Reading nook'));
    expect(mockPush).toHaveBeenCalledWith('/boards/board-1');
  });

  it('one group failing (People) never blanks the other three', async () => {
    mockRequest.mockImplementation((path: string) => {
      if (path === '/professionals/search') return Promise.reject(new Error('boom'));
      if (path.startsWith('/home-projects'))
        return Promise.resolve({ items: [project], next_cursor: null });
      if (path === '/ideas/search')
        return Promise.resolve({
          data: [idea],
          next_cursor: null,
          meta: {
            thin_supply: false,
            styles_active: false,
            interpreted: [],
            residual: '',
            result_count: 1,
            truncated: false,
          },
        });
      if (path.startsWith('/boards')) return Promise.resolve({ data: [board], next_cursor: null });
      return Promise.reject(new Error(`unexpected ${path}`));
    });
    render(<UniversalSearchScreen />);
    await type('juhu');

    await waitFor(() => expect(screen.getByText('Juhu Flat Renovation')).toBeTruthy());
    expect(screen.getByText('Reading nook')).toBeTruthy();
    expect(screen.getByText("That didn't load")).toBeTruthy();
  });

  it('when nothing matches it says so once, with the words searched, and no empty groups', async () => {
    mockRequest.mockImplementation((path: string) => {
      if (path === '/professionals/search') return Promise.resolve({ data: [], next_cursor: null });
      if (path.startsWith('/home-projects'))
        return Promise.resolve({ items: [], next_cursor: null });
      if (path === '/ideas/search')
        return Promise.resolve({
          data: [],
          next_cursor: null,
          meta: {
            thin_supply: false,
            styles_active: false,
            interpreted: [],
            residual: '',
            result_count: 0,
            truncated: false,
          },
        });
      if (path.startsWith('/boards')) return Promise.resolve({ data: [], next_cursor: null });
      return Promise.reject(new Error(`unexpected ${path}`));
    });
    render(<UniversalSearchScreen />);
    await type('zz');

    await waitFor(() => expect(screen.getByText('Nothing matched “zz”')).toBeTruthy());
    expect(screen.getByText('Check the spelling, or try fewer words.')).toBeTruthy();
    expect(screen.queryByTestId(/^search-section-/)).toBeNull();
  });

  it('groups with no match are named in one line, only after every group has answered', async () => {
    okAll();
    const real = mockRequest.getMockImplementation()!;
    let answer: (v: unknown) => void = () => {};
    mockRequest.mockImplementation((path, opts) => {
      if (path.startsWith('/home-projects'))
        return Promise.resolve({ items: [], next_cursor: null });
      if (path.startsWith('/boards')) return Promise.resolve({ data: [], next_cursor: null });
      if (path === '/professionals/search') return new Promise((done) => (answer = done));
      return real(path, opts);
    });
    render(<UniversalSearchScreen />);
    await type('juhu');
    await waitFor(() => expect(screen.getByText('Idea by Meera Shah')).toBeTruthy());
    expect(screen.queryByTestId('search-section-projects')).toBeNull();
    expect(screen.queryByTestId('search-no-matches')).toBeNull();

    await act(() => {
      answer({ data: [pro], next_cursor: null });
      return Promise.resolve();
    });
    expect(screen.getByText('No matches in your projects or boards.')).toBeTruthy();
    expect(screen.queryByText(/^Nothing matched/)).toBeNull();
  });

  it('typing on keeps what was found, with one placeholder; other words start clean', async () => {
    okAll();
    render(<UniversalSearchScreen />);
    fireEvent.changeText(screen.getByLabelText('Search Tatva'), 'ju');
    expect(screen.getAllByTestId('search-loading')).toHaveLength(1);
    expect(screen.queryByTestId(/^search-section-/)).toBeNull();
    await type('juhu');
    await waitFor(() => expect(screen.getByText('Idea by Meera Shah')).toBeTruthy());
    expect(screen.queryByTestId('search-loading')).toBeNull();

    // Keyboards put in a capital by themselves.
    fireEvent.changeText(screen.getByLabelText('Search Tatva'), 'Juhu f');
    expect(screen.getByText('Idea by Meera Shah')).toBeTruthy();
    expect(screen.getByTestId('search-loading')).toBeTruthy();
    fireEvent.changeText(screen.getByLabelText('Search Tatva'), 'kitchen');
    expect(screen.queryByText('Idea by Meera Shah')).toBeNull();
  });

  it('offline (040): says why, asks nothing, and Try again checks the connection', () => {
    mockConnection = 'offline';
    render(<UniversalSearchScreen />);
    expect(screen.getByText("You're offline.")).toBeTruthy();
    expect(screen.getByText('Search needs a connection. Try again when connected.')).toBeTruthy();
    expect(screen.queryByTestId(/^search-section-/)).toBeNull();
    fireEvent.press(screen.getByText('Try again'));
    expect(mockRecheck).toHaveBeenCalledTimes(1);
    expect(mockRequest).not.toHaveBeenCalled();
  });

  it('losing the connection keeps the words, drops every group, and searches again by itself', async () => {
    okAll();
    const view = render(<UniversalSearchScreen />);
    await type('juhu');
    await waitFor(() => expect(screen.getByText('Juhu Flat Renovation')).toBeTruthy());

    mockConnection = 'offline';
    view.rerender(<UniversalSearchScreen />);
    expect(screen.getByLabelText('Search Tatva').props.value).toBe('juhu');
    expect(screen.queryByText('Juhu Flat Renovation')).toBeNull();
    expect(screen.queryByTestId(/^search-section-/)).toBeNull();

    mockRequest.mockClear();
    mockConnection = 'online';
    view.rerender(<UniversalSearchScreen />);
    await act(() => {
      jest.advanceTimersByTime(SEARCH_DEBOUNCE_MS);
      return Promise.resolve();
    });
    expect(mockRequest).toHaveBeenCalledTimes(4);
    await waitFor(() => expect(screen.getByText('Juhu Flat Renovation')).toBeTruthy());
  });

  it('each row says what it is and shows its picture (039)', async () => {
    okAll();
    render(<UniversalSearchScreen />);
    await type('juhu');
    await waitFor(() => expect(screen.getByText('Idea by Meera Shah')).toBeTruthy());
    expect(screen.getByText('Your projects')).toBeTruthy();
    expect(screen.getByText('2 plans')).toBeTruthy();
    expect(screen.getByTestId('search-hit-ideas-idea-1-image').props.source).toEqual({
      uri: 'https://x/d.jpg',
    });
    // A board with no picture keeps its icon rather than an empty square.
    expect(screen.queryByTestId('search-hit-collections-board-1-image')).toBeNull();
    // QA-04 FR-6: the mark carries the month Tatva verified them.
    expect(screen.getByLabelText('Meera Shah, Interior design, Verified Jan 2026')).toBeTruthy();
    expect(screen.getByText('Verified, Jan 2026')).toBeTruthy();
  });

  it('a sample person shows by name with Sample, never as verified', async () => {
    okAll();
    const real = mockRequest.getMockImplementation()!;
    mockRequest.mockImplementation((path, opts) =>
      path.startsWith('/professionals/search')
        ? Promise.resolve({
            data: [{ ...pro, business_name: 'Shah Interiors', is_sample: true }],
            next_cursor: null,
          })
        : real(path, opts),
    );
    render(<UniversalSearchScreen />);
    await type('meera');
    await waitFor(() =>
      expect(screen.getByLabelText('Meera Shah, Interior design, Sample')).toBeTruthy(),
    );
    expect(screen.getByText('Sample · Interior design')).toBeTruthy();
    expect(screen.queryByText(/^Verified/)).toBeNull();
  });

  it('Recent (038) lists what was opened, newest first, once each, and opens it again', async () => {
    okAll();
    const first = render(<UniversalSearchScreen />);
    await type('juhu');
    await waitFor(() => expect(screen.getByText('Reading nook')).toBeTruthy());
    fireEvent.press(screen.getByText('Reading nook'));
    fireEvent.press(screen.getByText('Juhu Flat Renovation'));
    fireEvent.press(screen.getByText('Reading nook'));
    first.unmount();

    render(<UniversalSearchScreen />);
    const recent = within(screen.getByTestId('search-recent'));
    expect(recent.getAllByRole('button').map((n) => n.props.accessibilityLabel as string)).toEqual([
      'Reading nook, Board',
      'Juhu Flat Renovation, Project',
    ]);
    mockPush.mockClear();
    fireEvent.press(recent.getByText('Juhu Flat Renovation'));
    expect(mockPush).toHaveBeenCalledWith('/home-projects/proj-1');
  });

  it('Recent never crosses accounts on one phone', async () => {
    okAll();
    const a = render(<UniversalSearchScreen />);
    await type('juhu');
    await waitFor(() => expect(screen.getByText('Juhu Flat Renovation')).toBeTruthy());
    fireEvent.press(screen.getByText('Juhu Flat Renovation'));
    a.unmount();

    setCacheScope(null);
    const guest = render(<UniversalSearchScreen />);
    expect(screen.queryByText('Juhu Flat Renovation')).toBeNull();
    guest.unmount();
    setCacheScope('member-b');
    render(<UniversalSearchScreen />);
    expect(screen.queryByTestId('search-recent')).toBeNull();
  });

  it('a group already failed can be retried once back online', async () => {
    mockRequest.mockImplementation((path: string) => {
      if (path === '/professionals/search') return Promise.reject(new Error('boom'));
      if (path.startsWith('/home-projects'))
        return Promise.resolve({ items: [project], next_cursor: null });
      if (path === '/ideas/search')
        return Promise.resolve({
          data: [idea],
          next_cursor: null,
          meta: {
            thin_supply: false,
            styles_active: false,
            interpreted: [],
            residual: '',
            result_count: 1,
            truncated: false,
          },
        });
      if (path.startsWith('/boards')) return Promise.resolve({ data: [board], next_cursor: null });
      return Promise.reject(new Error(`unexpected ${path}`));
    });
    render(<UniversalSearchScreen />);
    await type('juhu');
    await waitFor(() => expect(screen.getByText("That didn't load")).toBeTruthy());

    mockRequest.mockImplementation((path: string) => {
      if (path === '/professionals/search')
        return Promise.resolve({ data: [pro], next_cursor: null });
      if (path.startsWith('/home-projects'))
        return Promise.resolve({ items: [project], next_cursor: null });
      if (path === '/ideas/search')
        return Promise.resolve({
          data: [idea],
          next_cursor: null,
          meta: {
            thin_supply: false,
            styles_active: false,
            interpreted: [],
            residual: '',
            result_count: 1,
            truncated: false,
          },
        });
      if (path.startsWith('/boards')) return Promise.resolve({ data: [board], next_cursor: null });
      return Promise.reject(new Error(`unexpected ${path}`));
    });
    fireEvent.press(screen.getByText('Try again'));
    await act(() => {
      jest.advanceTimersByTime(SEARCH_DEBOUNCE_MS);
      return Promise.resolve();
    });
    await waitFor(() =>
      expect(
        within(screen.getByTestId('search-section-people')).getByText('Meera Shah'),
      ).toBeTruthy(),
    );
    expect(screen.queryByText("That didn't load")).toBeNull();
  });

  // 039 V3, V4 and V8: the groups behind the project spine and the product search.
  const on = { state: 'on' as const };
  const asset = (over: Record<string, unknown>) => ({
    id: 'a-1',
    project_id: 'proj-1',
    kind: 'plan_version',
    ref_id: 'plan-1',
    plan_version: 7,
    title: 'Ground floor plan',
    file_id: null,
    source_kind: 'plan',
    made_with_ai: false,
    credit: null,
    available: true,
    provenance: { origin: 'plan' },
    added_by_first_name: 'Asha',
    created_at: '2026-01-01T00:00:00Z',
    ...over,
  });
  function okEverything() {
    mockFeatures = { project_spine: on, catalogue: on, product_search: on };
    okAll();
    const real = mockRequest.getMockImplementation()!;
    const row = {
      id: 'proj-1',
      name: 'Juhu Flat Renovation',
      role: 'owner',
      invite_id: null,
      cover_file_id: null,
      asset_count: 24,
      last_activity_at: new Date().toISOString(),
      owner_first_name: 'Asha',
    };
    mockRequest.mockImplementation((path, opts) => {
      if (path === '/me/projects')
        return Promise.resolve({
          data: [
            row,
            {
              ...row,
              id: 'proj-2',
              name: "Parents' flat, Juhu",
              role: 'editor',
              asset_count: 1,
              last_activity_at: '2026-01-02T06:00:00Z',
            },
            { ...row, id: 'proj-3', name: 'Juhu invitation', invite_id: 'inv-1' },
            { ...row, id: 'proj-4', name: 'Somewhere else' },
          ],
        });
      if (path.startsWith('/me/library/search'))
        return Promise.resolve({
          items: [
            { asset: asset({}), project_name: 'Rao residence' },
            {
              asset: asset({
                id: 'a-2',
                kind: 'ai_output',
                ref_id: 'out-1',
                file_id: 'file-2',
                title: 'Living room, warm minimal',
                made_with_ai: true,
              }),
              project_name: 'Rao residence',
            },
            {
              asset: asset({ id: 'a-3', kind: 'design_version', title: 'Bedroom design' }),
              project_name: 'Rao residence',
            },
          ],
          total: 3,
        });
      if (path.startsWith('/catalogue/browse'))
        return Promise.resolve({
          data: [{ id: 'prod-1', name: 'Quartz slab, 20 mm', brand: 'Test Surfaces', cover: null }],
        });
      return real(path, opts);
    });
  }

  it('asks for neither project items nor products while their switches are off', async () => {
    okAll();
    render(<UniversalSearchScreen />);
    await type('juhu');
    await waitFor(() => expect(screen.getByText('Reading nook')).toBeTruthy());
    expect(screen.queryByTestId('search-section-items')).toBeNull();
    expect(screen.queryByTestId('search-section-products')).toBeNull();
    expect(mockRequest).toHaveBeenCalledTimes(4);
    // Products need the catalogue as well as its search.
    expect(productsSearchable({ product_search: on } as never)).toBe(false);
  });

  it('large text: the hint is short enough to be read whole', () => {
    const before = Dimensions.get('window');
    okEverything();
    Dimensions.set({ window: { ...before, fontScale: 1.3 } });
    render(<UniversalSearchScreen />);
    expect(screen.getByPlaceholderText('Search')).toBeTruthy();
    Dimensions.set({ window: before });
  });

  it('groups in the order of the design, and the box names products', async () => {
    okEverything();
    // The test setup's own text size is 2.
    const before = Dimensions.get('window');
    Dimensions.set({ window: { ...before, fontScale: 1 } });
    render(<UniversalSearchScreen />);
    expect(screen.getByPlaceholderText('Search projects, ideas, people, products')).toBeTruthy();
    Dimensions.set({ window: before });
    await type('juhu');
    await waitFor(() => expect(screen.getByText('Ground floor plan')).toBeTruthy());
    expect(screen.getAllByTestId(/^search-section-/).map((n) => n.props.testID as string)).toEqual(
      ['projects', 'items', 'ideas', 'collections', 'people', 'products'].map(
        (k) => `search-section-${k}`,
      ),
    );
  });

  it('Your projects: the role, the items and when, shared projects too, never an open invitation', async () => {
    okEverything();
    render(<UniversalSearchScreen />);
    await type('JUHU');
    await waitFor(() => expect(screen.getByText('Owner, 24 items, active today')).toBeTruthy());
    expect(screen.getByText('Can edit, 1 item, active 2 Jan 2026')).toBeTruthy();
    expect(screen.queryByText('Juhu invitation')).toBeNull();
    expect(screen.queryByText('Somewhere else')).toBeNull();
  });

  it('In your projects: says what each item is and where, and opens it', async () => {
    okEverything();
    render(<UniversalSearchScreen />);
    await type('juhu');
    await waitFor(() => expect(screen.getByText('Plan, Rao residence')).toBeTruthy());
    fireEvent.press(screen.getByText('Ground floor plan'));
    expect(mockPush).toHaveBeenLastCalledWith('/plans/plan-1');

    // A Tatva AI picture says so, with its level, and draws through the project's own link.
    expect(
      screen.getByLabelText(
        'Living room, warm minimal, Tatva AI concept, Rao residence, Level 1: Visual idea only',
      ),
    ).toBeTruthy();
    expect(screen.getByText('private:thumb:/home-projects/proj-1/assets/a-2/link')).toBeTruthy();
    fireEvent.press(screen.getByText('Living room, warm minimal'));
    expect(mockPush).toHaveBeenLastCalledWith('/home-projects/item/a-2?project=proj-1');

    // An item with no page of its own opens its project.
    fireEvent.press(screen.getByText('Bedroom design'));
    expect(mockPush).toHaveBeenLastCalledWith('/home-projects/proj-1');

    fireEvent.press(screen.getByRole('button', { name: 'See all items in your projects' }));
    expect(mockPush).toHaveBeenLastCalledWith('/library');
  });

  it('Products: the maker and the honest price line', async () => {
    okEverything();
    render(<UniversalSearchScreen />);
    await type('juhu');
    await waitFor(() => expect(screen.getByText('Quartz slab, 20 mm')).toBeTruthy());
    expect(
      screen.getByLabelText('Quartz slab, 20 mm, Test Surfaces, Price not shown on Tatva yet'),
    ).toBeTruthy();
    fireEvent.press(screen.getByText('Quartz slab, 20 mm'));
    expect(mockPush).toHaveBeenLastCalledWith('/products/prod-1');
  });

  it('no item matches: no "See all" to an unrelated list', async () => {
    okEverything();
    const real = mockRequest.getMockImplementation()!;
    mockRequest.mockImplementation((path, opts) =>
      path.startsWith('/me/library/search')
        ? Promise.resolve({ items: [], total: 0 })
        : real(path, opts),
    );
    render(<UniversalSearchScreen />);
    await type('juhu');
    await waitFor(() => expect(screen.getByText('No matches in project items.')).toBeTruthy());
    expect(screen.queryByText('See all')).toBeNull();
  });

  it('the arrow goes back', () => {
    render(<UniversalSearchScreen />);
    fireEvent.press(screen.getByLabelText('Back'));
    expect(mockBack).toHaveBeenCalled();
  });
});
