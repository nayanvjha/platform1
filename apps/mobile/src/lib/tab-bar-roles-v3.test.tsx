import type * as FeaturesModule from '@/lib/features';
import { act, render } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import { Dimensions } from 'react-native';
import TabsLayout from '@/app/(tabs)/_layout';

/**
 * SMC-16 (doc 19 sections 3a.4 to 3a.6): the bars with `smc_nav_v3` on. The bars with it off are
 * pinned, unchanged, by `tab-bar-roles.test.tsx`.
 */
interface Captured {
  name: string;
  title: string;
  hidden: boolean;
  listeners?: { tabPress?: (e: { preventDefault: () => void }) => void };
}
const mockScreens: Captured[] = [];
let mockScreenOptions: { tabBarPosition?: string } = {};
const mockSheet: { visible: boolean }[] = [];

jest.mock('expo-router', () => {
  function Tabs({ children, screenOptions }: { children: ReactNode; screenOptions: object }) {
    mockScreenOptions = screenOptions;
    return <>{children}</>;
  }
  Tabs.Screen = function Screen({
    name,
    options,
    listeners,
  }: {
    name: string;
    options: { title: string; href?: null };
    listeners?: Captured['listeners'];
  }) {
    mockScreens.push({ name, title: options.title, hidden: options.href === null, listeners });
    return null;
  };
  return {
    Tabs,
    Redirect: () => null,
    router: { push: jest.fn() },
    usePathname: () => '/home',
  };
});
jest.mock('expo-haptics', () => ({
  impactAsync: jest.fn(() => Promise.resolve()),
  ImpactFeedbackStyle: { Light: 'light' },
}));

const on = { state: 'on', missing: [] };
const mock: { state: unknown; flags: Record<string, boolean>; features: object } = {
  state: { kind: 'signed_out' },
  flags: {},
  features: {},
};
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ state: mock.state }) }));
jest.mock('@/lib/sign-in-flow', () => ({
  useSignInFlow: () => ({ browsing: true }),
  homeFor: () => '/',
}));
jest.mock('@/lib/features', () => ({
  ...jest.requireActual<typeof FeaturesModule>('@/lib/features'),
  useFeatures: () => mock.features,
}));
jest.mock('@/lib/boards', () => ({ useAppFlags: () => mock.flags }));
jest.mock('@/lib/inbox', () => ({ useBadgeRefresh: jest.fn(), useUnreadBadge: () => 3 }));
jest.mock('@/lib/notifications', () => ({ useBellRefresh: jest.fn() }));
jest.mock('@/components/SignInParts', () => ({ SessionCheck: () => null }));
jest.mock('@/components/nav/CreateSheet', () => ({
  CreateSheet: ({ visible }: { visible: boolean }) => {
    mockSheet.push({ visible });
    return null;
  },
}));

const member = (active_role: 'homeowner' | 'professional') => ({
  kind: 'signed_in',
  me: {
    id: 'u1',
    name: 'Anil Kapoor',
    status: 'active',
    suspension: null,
    active_role,
    consent: { required: false },
    onboarding: { name_done: true, role_done: true, professional_done: true },
  },
});

function titles(
  state: unknown,
  flags: Record<string, boolean> = { canvas: true, boards: true },
  features: object = { smc_nav_v3: on, project_spine: on },
) {
  mockScreens.length = 0;
  mockSheet.length = 0;
  mock.state = state;
  mock.flags = flags;
  mock.features = features;
  render(<TabsLayout />);
  return mockScreens.filter((s) => !s.hidden).map((s) => s.title);
}

describe('navigation V3 bars per role (3a.4)', () => {
  it('homeowner: Home, Ideas, Create, Projects, Community', () => {
    expect(titles(member('homeowner'))).toEqual([
      'Home',
      'Ideas',
      'Create',
      'Projects',
      'Community',
    ]);
  });

  it('professional: Home, Ideas, Create, Community, Portfolio (125 stays professional only)', () => {
    expect(titles(member('professional'))).toEqual([
      'Home',
      'Ideas',
      'Create',
      'Community',
      'Portfolio',
    ]);
  });

  it('guest: Ideas, Community, Sign in, and no Create', () => {
    expect(titles({ kind: 'signed_out' })).toEqual(['Ideas', 'Community', 'Sign in']);
  });

  it('never shows a dead tab: no Ideas or Projects with nothing switched on behind them', () => {
    expect(titles(member('homeowner'), {}, { smc_nav_v3: on })).toEqual([
      'Home',
      'Create',
      'Community',
    ]);
    // Boards alone live in Projects, so they bring Projects and not Ideas.
    expect(titles(member('homeowner'), { boards: true }, { smc_nav_v3: on })).toEqual([
      'Home',
      'Create',
      'Projects',
      'Community',
    ]);
  });

  it('keeps the routes of the tabs that left the bar, for links', () => {
    titles(member('homeowner'));
    expect(mockScreens.filter((s) => s.hidden).map((s) => s.name)).toEqual([
      'index',
      'messages',
      'portfolio',
      'account',
    ]);
  });

  it('Create opens the sheet and never becomes the focused route', () => {
    titles(member('homeowner'));
    expect(mockSheet.at(-1)).toEqual({ visible: false });
    const preventDefault = jest.fn();
    act(() =>
      mockScreens.find((s) => s.name === 'create')!.listeners!.tabPress!({ preventDefault }),
    );
    expect(preventDefault).toHaveBeenCalledTimes(1);
    expect(mockSheet.at(-1)).toEqual({ visible: true });
  });

  it('with the switch off there is no Create, Projects or Community', () => {
    expect(titles(member('homeowner'), { boards: true }, { project_spine: on })).toEqual([
      'Home',
      'Discover',
      'Ideas',
      'Messages',
      'Account',
    ]);
    expect(mockSheet).toEqual([]);
  });
});

describe('tablet rail (3a.6)', () => {
  const original = Dimensions.get('window');
  afterEach(() => act(() => Dimensions.set({ window: original })));

  it('from 768 wide the tabs are a left rail with Messages in it', () => {
    Dimensions.set({ window: { ...original, width: 834, height: 1112 } });
    expect(titles(member('homeowner'))).toEqual([
      'Home',
      'Ideas',
      'Create',
      'Projects',
      'Community',
      'Messages',
    ]);
    expect(mockScreenOptions.tabBarPosition).toBe('left');
  });

  it('with the switch off a tablet keeps the bottom bar', () => {
    Dimensions.set({ window: { ...original, width: 834, height: 1112 } });
    titles(member('homeowner'), { boards: true }, {});
    expect(mockScreenOptions.tabBarPosition).toBeUndefined();
  });
});
