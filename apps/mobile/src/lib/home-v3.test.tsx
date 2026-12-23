import { act, fireEvent, render, screen } from '@testing-library/react-native';
import type { Me } from '@tatva/contracts';
import type * as ReactModule from 'react';
import { ScrollView, StyleSheet } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { HomeownerHome } from '@/components/home/HomeownerHome';
import { RootBarContext } from '@/components/nav/RootBarContext';
import { ToastProvider } from '@/components/Overlays';
import type * as ApiModule from '@/lib/api';
import { resetAnalytics } from '@/lib/analytics';
import { resetAppFlags } from '@/lib/boards';
import { resetDiscoveryCache } from '@/lib/discovery';
import type * as FeaturesModule from '@/lib/features';
import { signInFlow } from '@/lib/sign-in-flow';
import { color } from '@/theme';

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
const mockNavigate = jest.fn<void, unknown[]>();
let mockParams: Record<string, string> = {};
jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual<typeof ReactModule>('react');
  return {
    router: {
      push: (...a: unknown[]) => mockPush(...a),
      navigate: (...a: unknown[]) => mockNavigate(...a),
      replace: jest.fn(),
      back: jest.fn(),
      canGoBack: () => true,
    },
    Redirect: () => null,
    useLocalSearchParams: () => mockParams,
    useFocusEffect: (cb: () => void | (() => void)) => useEffect(cb, [cb]),
  };
});

const mockFiles = new Map<string, string>();
jest.mock('expo-file-system', () => ({
  Paths: { cache: {} },
  File: class {
    name: string;
    constructor(_d: unknown, name: string) {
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
    delete() {
      mockFiles.delete(this.name);
    }
  },
}));

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: jest.fn(() => ({ width: 390, height: 844, scale: 3, fontScale: 1 })),
}));

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const ME = {
  id: id(1),
  name: 'Ananya Rao',
  roles: ['homeowner'],
  active_role: 'homeowner',
  status: 'active',
  consent: { required: false, reason: null, notice_ids: [] },
  onboarding: {
    name_done: true,
    role_done: true,
    homeowner_done: true,
    professional_step: null,
    professional_done: null,
  },
  suspension: null,
  professional: null,
} as unknown as Me;
const mockAuth = {
  state: { kind: 'signed_in', me: ME } as { kind: 'signed_in'; me: Me },
  setMe: jest.fn(),
};
jest.mock('@/lib/auth', () => ({ useAuth: () => mockAuth }));

const on = { state: 'on' as const, missing: [] };
const V3 = {
  smc_nav_v3: on,
  room_upload: on,
  inspiration_feed: on,
  plan_generation: on,
  plan_app_viewer: on,
};
let mockFeatures: object = {};
jest.mock('@/lib/features', () => ({
  ...jest.requireActual<typeof FeaturesModule>('@/lib/features'),
  useFeatures: () => mockFeatures,
  currentFeatures: () => mockFeatures,
  useFeatureSnapshot: () => mockFeatures,
}));

const ref = (n: number, name: string) => ({
  id: id(n),
  slug: name.toLowerCase().replace(/ /g, '-'),
  name,
});
const TRADES = ['Interior Designer', 'Contractor', 'Carpenter', 'Architect'].map((n, i) => ({
  ...ref(100 + i, n),
  sort_order: i,
}));
const SECTOR56 = ref(300, 'Sector 56');
const card = (n: number) => ({
  id: id(400 + n),
  slug: `pro-${n}`,
  display_name: `Pro ${n}`,
  business_name: null,
  primary_category: ref(100, 'Interior Designer'),
  categories: [ref(100, 'Interior Designer')],
  localities: [SECTOR56],
  years_experience: 9,
  cover: null,
  verified_at: '2026-08-12T05:30:00.000Z',
  first_reply_median_s: null,
  is_sample: false,
});
const feed = (n: number, locality: typeof SECTOR56 | null = SECTOR56) => ({
  categories: TRADES,
  near_you: { locality, professionals: Array.from({ length: n }, (_, i) => card(i + 1)) },
  conversations: [],
  upcoming_consultations: [],
  updates: [],
  is_first_run: true,
});
let onHome: () => unknown;
let flagsOn: { canvas: boolean; boards: boolean; canvas_prefs: boolean; ai: boolean };

beforeEach(() => {
  mockRequest.mockReset();
  mockPush.mockReset();
  mockNavigate.mockReset();
  mockFiles.clear();
  mockParams = {};
  mockFeatures = V3;
  mockAuth.state = { kind: 'signed_in', me: ME };
  resetDiscoveryCache();
  resetAnalytics();
  signInFlow.reset();
  resetAppFlags();
  flagsOn = { canvas: false, boards: false, canvas_prefs: false, ai: false };
  onHome = () => feed(5);
  mockRequest.mockImplementation((path) => {
    if (path === '/home') {
      const v = onHome();
      return v instanceof Promise ? v : Promise.resolve(v);
    }
    if (path === '/taxonomy/categories?listed=true')
      return Promise.resolve({
        data: TRADES.map((t) => ({
          ...t,
          description: null,
          requires_registration: null,
          version: 1,
        })),
      });
    if (path === '/locations') return Promise.resolve({ data: [] });
    if (path === '/app/flags') return Promise.resolve(flagsOn);
    if (path.startsWith('/notifications')) return Promise.resolve({ unread: 0, data: [] });
    if (path.startsWith('/professionals'))
      return Promise.resolve({ data: [], next_cursor: null, meta: null });
    if (path === '/events') return Promise.resolve({ results: [] });
    return Promise.reject(new Error(`unexpected ${path}`));
  });
});

const netinfo = () =>
  jest.requireMock<{ __emit: (s: object) => void }>('@react-native-community/netinfo');
afterEach(() => {
  act(() => netinfo().__emit({ isConnected: true, isInternetReachable: true }));
});

const metrics = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};
const show = (ui: React.ReactElement) =>
  render(
    <SafeAreaProvider initialMetrics={metrics}>
      <RootBarContext.Provider value={{}}>
        <ToastProvider>{ui}</ToastProvider>
      </RootBarContext.Provider>
    </SafeAreaProvider>,
  );
const flush = async () => {
  await act(async () => {
    for (let i = 0; i < 12; i += 1) await Promise.resolve();
  });
};
const press = async (name: string | RegExp, role: 'button' | 'link' | 'search' = 'button') => {
  await act(async () => {
    fireEvent.press(screen.getAllByRole(role, { name })[0]!);
    await Promise.resolve();
  });
  await flush();
};

/** The filled buttons on the page: the design gate allows one per view (UX blueprint 08). */
const filled = () =>
  screen
    .getAllByRole('button')
    .filter(
      (b) =>
        (StyleSheet.flatten(b.props.style as object) as { backgroundColor?: string } | undefined)
          ?.backgroundColor === color.actionPrimary,
    )
    .map((b) => String(b.props.accessibilityLabel));

/** UX w2-home: Home with navigation V3, the face the approved prototype redesigned. */
describe('Home with the photo lead (navigation V3)', () => {
  it('leads with the room photo and one filled button, with no greeting', async () => {
    show(<HomeownerHome />);
    await flush();
    expect(screen.getByRole('header', { name: 'See your room in a new style' })).toBeTruthy();
    expect(screen.queryByText('Hello, Ananya')).toBeNull();
    expect(screen.getByText('Sample room. After made with Tatva AI.')).toBeTruthy();
    expect(filled()).toEqual(['Redesign my room with Tatva AI']);
    await press('Redesign my room with Tatva AI');
    expect(mockPush).toHaveBeenLastCalledWith('/ai');
  });

  it('a dropped connection keeps the page and the words being typed (UX-03)', async () => {
    mockFeatures = {
      ...V3,
      ai: on,
      ai_workspace: on,
      project_spine: on,
      mvx_ai_designer_entry: on,
      mvx_home_next_step: on,
    };
    show(<HomeownerHome />);
    await flush();
    // The page is the only vertical scroll view; the control round it must never come and go.
    const pageControl = () =>
      screen
        .UNSAFE_getAllByType(ScrollView)
        .map(
          (v) =>
            (v.props as { refreshControl?: ReactModule.ReactElement<{ enabled?: boolean }> })
              .refreshControl,
        )
        .find(Boolean);
    fireEvent.changeText(screen.getByTestId('home-describe-input'), 'A calm bedroom');
    expect(pageControl()?.props.enabled).toBe(true);
    act(() => netinfo().__emit({ isConnected: false, isInternetReachable: false }));
    expect(screen.getByTestId('home-offline')).toBeTruthy();
    expect(pageControl()?.props.enabled).toBe(false);
    expect(screen.getByTestId('home-describe-input').props.value).toBe('A calm bedroom');
    act(() => netinfo().__emit({ isConnected: true, isInternetReachable: true }));
    expect(pageControl()?.props.enabled).toBe(true);
    expect(screen.getByTestId('home-describe-input').props.value).toBe('A calm bedroom');
  });

  it('with the next step on there is still one filled button', async () => {
    mockFeatures = { ...V3, project_spine: on, mvx_home_next_step: on };
    show(<HomeownerHome />);
    await flush();
    expect(filled()).toEqual(['Redesign my room with Tatva AI']);
  });

  it('with the guided designer on, both ways into Tatva AI stay', async () => {
    mockFeatures = { ...V3, ai: on, ai_workspace: on, mvx_ai_designer_entry: on };
    show(<HomeownerHome />);
    await flush();
    await press('Redesign my room with Tatva AI');
    expect(mockPush).toHaveBeenLastCalledWith('/ai/designer');
    await press('More with Tatva AI');
    expect(mockPush).toHaveBeenLastCalledWith('/ai');
    expect(screen.queryByTestId('designer-entry')).toBeNull();
  });

  it('every intent is there once, and no door below repeats one', async () => {
    mockFeatures = { ...V3, collections: on, ai: on };
    show(<HomeownerHome />);
    await flush();
    for (const name of [
      'Redesign my room with Tatva AI',
      'Find inspiration',
      'Find an architect or interior designer',
      'Create a moodboard',
      'Plan my home or upload a plan',
    ])
      expect(screen.getAllByRole('button', { name })).toHaveLength(1);
    expect(screen.queryByLabelText('Explore Tatva')).toBeNull();
    expect(screen.getByText('Verified professionals near Sector 56')).toBeTruthy();
  });

  it('room upload off: no lead, the greeting returns and nothing promises a redesign', async () => {
    mockFeatures = { smc_nav_v3: on };
    show(<HomeownerHome />);
    await flush();
    expect(screen.getByRole('header', { name: 'Hello, Ananya' })).toBeTruthy();
    expect(screen.queryByTestId('home-lead')).toBeNull();
    expect(
      screen.getByRole('button', { name: 'Find an architect or interior designer' }),
    ).toBeTruthy();
  });

  it('first arrival keeps the welcome above the lead', async () => {
    mockParams = { welcome: '1' };
    show(<HomeownerHome />);
    await flush();
    expect(screen.getByRole('header', { name: 'Welcome to Tatva, Ananya.' })).toBeTruthy();
    expect(screen.getByTestId('home-lead')).toBeTruthy();
  });
});
