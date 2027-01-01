import { act, fireEvent, render, renderHook, screen, within } from '@testing-library/react-native';
import type React from 'react';
import { Image } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { CompareScreen, ShortlistScreen } from '@/components/projects/ShortlistScreens';
import { useShortlistFaces } from '@/components/projects/ShortlistFace';
import { ToastProvider } from '@/components/Overlays';
import type * as ApiModule from '@/lib/api';
import { resetLocale, setLocaleOverride } from '@/lib/i18n';
import { canCompare, compareRows } from '@/lib/shortlist';

// HZ-08: the shortlist and the facts-only compare on the phone. The server decides who is
// available; the screens show it in words, with no score and no winner.
type RequestOpts = { method?: string; body?: unknown };
const mockRequest = jest.fn<Promise<unknown>, [string, RequestOpts?]>();
jest.mock('@/lib/api', () => {
  const actual = jest.requireActual<typeof ApiModule>('@/lib/api');
  return {
    ...actual,
    api: { request: (path: string, opts?: RequestOpts) => mockRequest(path, opts) },
  };
});
const mockPush = jest.fn<void, unknown[]>();
jest.mock('expo-router', () => ({
  router: {
    push: (...a: unknown[]) => {
      mockPush(...a);
    },
    replace: jest.fn(),
    back: jest.fn(),
    canGoBack: () => true,
  },
  useFocusEffect: (cb: () => void) => jest.requireActual<typeof React>('react').useEffect(cb, []),
  useNavigation: () => ({ addListener: () => () => undefined, dispatch: jest.fn() }),
}));
let mockOffline = false;
jest.mock('@/components/States', () => ({
  ...jest.requireActual<object>('@/components/States'),
  useOffline: () => mockOffline,
}));
let mockConsult = false;
jest.mock('@/lib/features', () => ({
  ...jest.requireActual<object>('@/lib/features'),
  useFeatures: () => ({}),
  featureOn: (_f: unknown, id: string) =>
    id === 'mvx_shortlist' || (mockConsult && id === 'mvx_consultation'),
}));

const P1 = '11111111-1111-4111-8111-111111111111';
const P2 = '22222222-2222-4222-8222-222222222222';
const P3 = '33333333-3333-4333-8333-333333333333';
const entry = (id: string, name: string, over: object = {}) => ({
  professional_id: id,
  available: true,
  slug: name.toLowerCase().replace(/ /g, '-'),
  display_name: name,
  business_name: null,
  trade: 'Architects',
  note: null,
  added_at: '2026-12-19T00:00:00.000Z',
  ...over,
});
const column = (id: string, name: string, over: object = {}) => ({
  professional_id: id,
  available: true,
  slug: name.toLowerCase(),
  display_name: name,
  business_name: null,
  trade: 'Architects',
  areas: ['Sector 56'],
  budget_bands: ['5_to_15l'],
  languages: ['hi', 'en'],
  years_experience: 8,
  first_reply_median_s: 3 * 3600,
  verified_claims: ['COA registration checked'],
  published_projects: 4,
  completed_jobs: 0,
  rating_avg: null,
  review_count: null,
  price_from_paise: null,
  price_basis: null,
  note: null,
  ...over,
});
const metrics = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};
const mount = async (ui: React.ReactElement) => {
  render(
    <SafeAreaProvider initialMetrics={metrics}>
      <ToastProvider>{ui}</ToastProvider>
    </SafeAreaProvider>,
  );
  await act(async () => {
    await Promise.resolve();
  });
};
beforeEach(() => {
  mockRequest.mockReset();
  mockPush.mockReset();
  mockConsult = false;
  mockOffline = false;
});

describe('compare in Hindi (draft)', () => {
  afterEach(() => resetLocale());

  it('names every row and fixed value in Hindi, and in English otherwise', async () => {
    const columns = [column(P1, 'Asha') as never, column(P2, 'Ravi') as never];
    expect(compareRows(columns)[0]!.label).toBe('Trade');
    await setLocaleOverride('hi');
    for (const row of compareRows(columns)) expect(row.label).toMatch(/[\u0900-\u097F]/);
  });
});

describe('compareRows', () => {
  it('writes differences in words and folds what is the same', () => {
    const rows = compareRows([
      column(P1, 'Asha') as never,
      column(P2, 'Ravi', { languages: ['en'], years_experience: 1 }) as never,
    ]);
    const by = Object.fromEntries(rows.map((r) => [r.key, r]));
    expect(by.languages).toMatchObject({ values: ['Hindi, English', 'English'], same: false });
    expect(by.experience).toMatchObject({ values: ['8 years', '1 year'], same: false });
    expect(by.trade!.same).toBe(true);
    expect(by.budget!.values[0]).toBe('5 to 15 lakh rupees');
    expect(by.checked!.values[0]).toBe('COA registration checked');
    // The member's own note is never folded away.
    expect(by.note!.same).toBe(false);
  });

  it('shows nothing checked, not stated, and never a score or winner', () => {
    const rows = compareRows([
      column(P1, 'Asha', {
        verified_claims: [],
        first_reply_median_s: null,
        years_experience: null,
      }) as never,
      column(P2, 'Ravi') as never,
    ]);
    const by = Object.fromEntries(rows.map((r) => [r.key, r]));
    expect(by.checked!.values[0]).toBe('Nothing checked yet');
    expect(by.reply!.values[0]).toBe('Not stated');
    expect(JSON.stringify(rows)).not.toMatch(/score|winner|best match|rank/i);
  });

  it('marks a professional who is gone and does not fold the row', () => {
    const rows = compareRows([
      column(P1, 'Asha') as never,
      column(P2, 'Ravi', { available: false, note: 'Ask about timing', trade: null }) as never,
    ]);
    expect(rows.find((r) => r.key === 'trade')).toMatchObject({
      values: ['Architects', 'No longer available'],
      same: false,
    });
    expect(rows.find((r) => r.key === 'note')!.values[1]).toBe('Ask about timing');
  });

  it('shows rating, price and finished jobs, and no rating row while reviews are off', () => {
    const off = compareRows([column(P1, 'Asha') as never, column(P2, 'Ravi') as never]);
    expect(off.map((r) => r.key)).not.toContain('rating');
    const on = compareRows([
      column(P1, 'Asha', {
        rating_avg: 4.25,
        review_count: 4,
        completed_jobs: 2,
        price_from_paise: 15000,
        price_basis: 'per_sqft',
      }) as never,
      column(P2, 'Ravi', { review_count: 0 }) as never,
    ]);
    const by = Object.fromEntries(on.map((r) => [r.key, r.values]));
    expect(by.rating).toEqual(['4.3 from 4 reviews', 'No reviews yet']);
    expect(by.done).toEqual(['2', 'None yet']);
    expect(by.price![0]).toContain('150');
    expect(by.price![1]).toBe('Not stated');
  });

  it('compares two or three only', () => {
    expect([0, 1, 2, 3, 4].map(canCompare)).toEqual([false, false, true, true, false]);
  });
});

describe('ShortlistScreen', () => {
  const list = (entries: object[], can_edit = true) => ({ entries, limit: 10, can_edit });

  it('lists entries, keeps a note on one that is gone, and offers Compare after two ticks', async () => {
    mockRequest.mockImplementation((path: string) =>
      Promise.resolve(
        path.startsWith('/me/saved-professionals')
          ? list([])
          : list([
              entry(P1, 'Asha Rao', { note: 'Good with kitchens' }),
              entry(P2, 'Ravi Kumar'),
              entry(P3, 'Gone', {
                available: false,
                slug: null,
                display_name: null,
                trade: null,
                note: 'Ask later',
              }),
            ]),
      ),
    );
    await mount(<ShortlistScreen projectId="p-1" />);
    expect(screen.getByText('Good with kitchens')).toBeTruthy();
    expect(screen.getByText('No longer available')).toBeTruthy();
    expect(screen.getByText('Ask later')).toBeTruthy();
    expect(screen.queryByTestId('shortlist-compare')).toBeNull();
    const boxes = screen.getAllByRole('checkbox');
    // The professional who is gone has no Compare tick.
    expect(boxes).toHaveLength(2);
    fireEvent.press(boxes[0]!);
    expect(screen.queryByTestId('shortlist-compare')).toBeNull();
    fireEvent.press(boxes[1]!);
    fireEvent.press(screen.getByTestId('shortlist-compare'));
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/home-projects/compare',
      params: { project: 'p-1', ids: `${P1},${P2}` },
    });
  });

  it('shows the photo and rating beside each name, and works without them (section 6)', async () => {
    const photo = {
      file_id: P1,
      url: 'https://img.test/asha/thumb',
      width: 800,
      height: 600,
      alt: 'Work by Asha Rao',
    };
    const faces = {
      faces: [
        { professional_id: P1, photo, rating_avg: 4.25, review_count: 4 },
        { professional_id: P2, photo: null, rating_avg: null, review_count: 2 },
      ],
    };
    const entries = [entry(P1, 'Asha Rao'), entry(P2, 'Ravi Kumar')];
    let ok = true;
    mockRequest.mockImplementation((path: string) =>
      path.endsWith('/faces')
        ? ok
          ? Promise.resolve(faces)
          : Promise.reject(new Error('an older server'))
        : Promise.resolve(list(path.startsWith('/me/') ? [] : entries)),
    );
    await mount(<ShortlistScreen projectId="p-1" />);
    expect(mockRequest.mock.calls.map(([p]) => p)).toContain('/home-projects/p-1/shortlist/faces');
    expect(screen.getByText('Architects, Asha Rao · 4.3 (4 reviews)')).toBeTruthy();
    // Two reviews give no number (HZ-05 AC-3).
    expect(screen.getByText('Architects, Ravi Kumar · New on Tatva')).toBeTruthy();
    expect(
      screen.UNSAFE_getAllByType(Image).map((i) => (i.props.source as { uri?: string }).uri),
    ).toContain(photo.url);
    expect(screen.getByText('RK', { includeHiddenElements: true })).toBeTruthy();
    screen.unmount();
    ok = false;
    await mount(<ShortlistScreen projectId="p-1" />);
    expect(screen.getByText('Architects, Asha Rao')).toBeTruthy();
    expect(screen.getByText('AR', { includeHiddenElements: true })).toBeTruthy();
  });

  it('a sample says Sample and is asked for no consultation', async () => {
    const face = { photo: null, rating_avg: null, review_count: null };
    mockRequest.mockImplementation((path: string) =>
      Promise.resolve(
        path.endsWith('/faces')
          ? {
              faces: [
                { ...face, professional_id: P1, is_sample: true },
                { ...face, professional_id: P2, is_sample: false },
              ],
            }
          : list(path.startsWith('/me/') ? [] : [entry(P1, 'Asha Rao'), entry(P2, 'Ravi Kumar')]),
      ),
    );
    mockConsult = true;
    await mount(<ShortlistScreen projectId="p-1" />);
    expect(screen.getByText('Sample · Architects, Asha Rao')).toBeTruthy();
    expect(screen.getByRole('button', { name: /consultation with Ravi Kumar/ })).toBeTruthy();
    expect(screen.getByText('Architects, Ravi Kumar')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /consultation with Asha Rao/ })).toBeNull();
    mockConsult = false;
  });

  it('someone no longer available loses their photo with their name, before any new answer', async () => {
    const face = { professional_id: P1, photo: null, rating_avg: 4.25, review_count: 4 };
    mockRequest.mockResolvedValue({ faces: [face] });
    const { result, rerender } = renderHook(
      ({ available }: { available: boolean }) =>
        useShortlistFaces('p-1', [entry(P1, 'Asha Rao', { available })] as never),
      { initialProps: { available: true } },
    );
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(result.current.get(P1)).toMatchObject({ rating_avg: 4.25 });
    rerender({ available: false });
    expect(result.current.size).toBe(0);
  });

  it('hides the edit buttons from a viewer', async () => {
    mockRequest.mockResolvedValue(list([entry(P1, 'Asha Rao')], false));
    await mount(<ShortlistScreen projectId="p-1" />);
    expect(screen.queryByText('Add a note')).toBeNull();
    expect(screen.queryByText('Remove')).toBeNull();
    expect(screen.getByText(/Only people who can edit the project change it/)).toBeTruthy();
  });

  it('says what to do when nothing is shortlisted', async () => {
    mockRequest.mockResolvedValue(list([]));
    await mount(<ShortlistScreen projectId="p-1" />);
    expect(screen.getByText(/Nothing shortlisted yet/)).toBeTruthy();
  });
});

describe('with no connection', () => {
  const NOTE = 'You are offline. The shortlist is read only for now.';
  it.each([
    ['the shortlist', <ShortlistScreen key="s" projectId="p-1" />],
    ['compare', <CompareScreen key="c" projectId="p-1" ids={[P1, P2]} />],
  ])('%s that never loaded says so once, with Try again', async (_, ui) => {
    mockOffline = true;
    mockRequest.mockRejectedValue(new Error('offline'));
    await mount(ui);
    expect(screen.queryByText(NOTE)).toBeNull();
    const before = mockRequest.mock.calls.length;
    fireEvent.press(screen.getByText('Try again'));
    await act(async () => {
      await Promise.resolve();
    });
    expect(mockRequest.mock.calls.length).toBeGreaterThan(before);
  });

  it('a comparison already on screen stays, marked read only', async () => {
    mockOffline = true;
    mockRequest.mockResolvedValue({
      columns: [column(P1, 'Asha') as never, column(P2, 'Ravi') as never],
      can_edit: true,
    });
    await mount(<CompareScreen projectId="p-1" ids={[P1, P2]} />);
    expect(screen.getByText(NOTE)).toBeTruthy();
    expect(screen.getByTestId('compare-table')).toBeTruthy();
  });
});

describe('CompareScreen', () => {
  it('renders the facts with the labels, folds the same, and has no winner element', async () => {
    mockRequest.mockResolvedValue({
      columns: [column(P1, 'Asha') as never, column(P2, 'Ravi', { languages: ['en'] }) as never],
      can_edit: true,
    });
    await mount(<CompareScreen projectId="p-1" ids={[P1, P2]} />);
    expect(mockRequest.mock.calls[0]![0]).toBe(
      `/home-projects/p-1/shortlist/compare?ids=${P1},${P2}`,
    );
    expect(screen.getByLabelText('Languages: Hindi, English')).toBeTruthy();
    expect(screen.getByLabelText('Languages: English')).toBeTruthy();
    expect(screen.getByText('Same for all')).toBeTruthy();
    // Only the notice says the word: no highlighted column, no score, no best match.
    expect(screen.queryByText(/best match|score|recommended/i)).toBeNull();
    expect(screen.getAllByText(/winner/i)).toHaveLength(1);
    expect(screen.getByLabelText('Remove Ravi from the shortlist')).toBeTruthy();
  });
});

describe('CompareScreen layout', () => {
  const show = async (n: number) => {
    const ids = [P1, P2, P3].slice(0, n);
    mockRequest.mockResolvedValue({
      columns: ids.map((p, i) => column(p, `Pro ${i}`, { languages: i ? ['en'] : ['hi'] })),
      can_edit: true,
    });
    await mount(<CompareScreen projectId="p-1" ids={ids} />);
  };
  const scrolls = () => screen.UNSAFE_queryAllByProps({ horizontal: true }).length;

  it('fits two people in the width, with each label written once over its values', async () => {
    await show(2);
    expect(scrolls()).toBe(0);
    expect(within(screen.getByTestId('compare-languages')).getAllByText('Languages')).toHaveLength(
      1,
    );
    expect(screen.getAllByLabelText('Your note: No note yet')).toHaveLength(2);
  });

  it('scrolls for three, and every value then carries its own label', async () => {
    await show(3);
    expect(scrolls()).toBeGreaterThan(0);
    expect(within(screen.getByTestId('compare-languages')).getAllByText('Languages')).toHaveLength(
      3,
    );
  });
});

describe('Request a consultation from the shortlist (HZ-09)', () => {
  const to = {
    pathname: '/messages/consultation/[slug]',
    params: { slug: 'asha', project: 'p-1' },
  };
  const gone = { available: false, slug: null, display_name: null, trade: null };

  it('opens the request with the project from an entry, never for one who is gone', async () => {
    const list = {
      entries: [entry(P1, 'Asha'), entry(P3, 'Gone', gone)],
      limit: 10,
      can_edit: true,
    };
    mockRequest.mockImplementation((path) =>
      Promise.resolve(path.startsWith('/me/') ? { ...list, entries: [] } : list),
    );
    await mount(<ShortlistScreen projectId="p-1" />);
    expect(screen.queryByText('Request a consultation')).toBeNull();
    screen.unmount();
    mockConsult = true;
    await mount(<ShortlistScreen projectId="p-1" />);
    expect(screen.getAllByText('Request a consultation')).toHaveLength(1);
    fireEvent.press(screen.getByLabelText('Request a consultation with Asha'));
    expect(mockPush).toHaveBeenCalledWith(to);
  });

  it('does the same from a compare column, which opens the profile while the switch is off', async () => {
    mockRequest.mockResolvedValue({
      columns: [column(P1, 'Asha'), column(P2, 'Ravi')],
      can_edit: true,
    });
    await mount(<CompareScreen projectId="p-1" ids={[P1, P2]} />);
    expect(screen.queryByText('Request a consultation')).toBeNull();
    fireEvent.press(screen.getAllByText('Open profile')[0]!);
    expect(mockPush).toHaveBeenLastCalledWith({
      pathname: '/professionals/[slug]',
      params: { slug: 'asha' },
    });
    screen.unmount();
    mockConsult = true;
    await mount(<CompareScreen projectId="p-1" ids={[P1, P2]} />);
    fireEvent.press(screen.getAllByText('Request a consultation')[0]!);
    expect(mockPush).toHaveBeenLastCalledWith(to);
  });
});
