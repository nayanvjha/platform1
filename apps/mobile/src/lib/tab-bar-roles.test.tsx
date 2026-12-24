import { render } from '@testing-library/react-native';
import type { ReactElement, ReactNode } from 'react';
import TabsLayout from '@/app/(tabs)/_layout';

/**
 * The bars per role (prompt 70.4, A1-PLAN T06, T10): which tabs each person sees, in order, with
 * the Amendment A switches off and on. The layout's Tabs.Screen options are captured, so this proves
 * the routes and their `href` without running the app.
 */

interface Captured {
  name: string;
  title: string;
  hidden: boolean;
  icon: unknown;
}
const mockScreens: Captured[] = [];

jest.mock('expo-router', () => {
  function Tabs({ children }: { children: ReactNode }) {
    return <>{children}</>;
  }
  Tabs.Screen = function Screen({
    name,
    options,
  }: {
    name: string;
    options: { title: string; href?: null; tabBarIcon: (p: { focused: boolean }) => unknown };
  }) {
    mockScreens.push({
      name,
      title: options.title,
      hidden: options.href === null,
      icon: options.tabBarIcon({ focused: false }),
    });
    return null;
  };
  return { Tabs, Redirect: () => null, usePathname: () => '/home' };
});

const mock: { state: unknown; flags: Record<string, boolean> } = {
  state: { kind: 'signed_out' },
  flags: { canvas: false, boards: false, canvas_prefs: false, ai: false },
};
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ state: mock.state }) }));
jest.mock('@/lib/sign-in-flow', () => ({
  useSignInFlow: () => ({ browsing: true }),
  homeFor: () => '/',
}));
jest.mock('@/lib/boards', () => ({ useAppFlags: () => mock.flags }));
jest.mock('@/lib/inbox', () => ({ useBadgeRefresh: jest.fn(), useUnreadBadge: () => 3 }));
jest.mock('@/lib/notifications', () => ({ useBellRefresh: jest.fn() }));
jest.mock('@/components/SignInParts', () => ({ SessionCheck: () => null }));
jest.mock('@/components/TabBar', () => ({
  FloatingTabBar: () => null,
  tabBarOptions: () => ({}),
  TabIcon: () => null,
}));

const member = (active_role: 'homeowner' | 'professional') => ({
  kind: 'signed_in',
  me: {
    id: 'u1',
    status: 'active',
    suspension: null,
    active_role,
    consent: { required: false },
    onboarding: { name_done: true, role_done: true, professional_done: true },
  },
});

function visible(flags: Partial<typeof mock.flags> = {}) {
  mockScreens.length = 0;
  mock.flags = { canvas: false, boards: false, canvas_prefs: false, ai: false, ...flags };
  render(<TabsLayout />);
  return mockScreens.filter((s) => !s.hidden);
}
/** tabBarIcon returns a TabIcon element; its props carry the icon and the badge. */
const propsOf = (s: Captured) => (s.icon as ReactElement<{ icon: unknown; badge?: number }>).props;
const titles = (flags?: Partial<typeof mock.flags>) => visible(flags).map((s) => s.title);

describe('bottom bars per role (70.4)', () => {
  it('guest: Discover, Sign in; with Canvas on, Discover, Canvas, Sign in', () => {
    mock.state = { kind: 'signed_out' };
    expect(titles()).toEqual(['Discover', 'Sign in']);
    // EC-019 (D-EC-11): the tab is called Ideas.
    expect(titles({ canvas: true })).toEqual(['Discover', 'Ideas', 'Sign in']);
  });

  it('guest Sign in uses log-in, a signed-in Account uses user-round', () => {
    mock.state = { kind: 'signed_out' };
    const guest = visible().find((s) => s.name === 'account')!;
    mock.state = member('homeowner');
    const homeowner = visible().find((s) => s.name === 'account')!;
    expect(propsOf(guest).icon).toBe('sign-in');
    expect(propsOf(homeowner).icon).toBe('account');
  });

  it('homeowner: Home, Discover, Messages, Account; Canvas joins after Discover', () => {
    mock.state = member('homeowner');
    expect(titles()).toEqual(['Home', 'Discover', 'Messages', 'Account']);
    expect(titles({ boards: true })).toEqual(['Home', 'Discover', 'Ideas', 'Messages', 'Account']);
  });

  it('professional: Home, Discover, Messages, Portfolio; Account only from the header', () => {
    mock.state = member('professional');
    expect(titles()).toEqual(['Home', 'Discover', 'Messages', 'Portfolio']);
    expect(titles({ canvas: true, boards: true })).toEqual([
      'Home',
      'Discover',
      'Ideas',
      'Messages',
      'Portfolio',
    ]);
    // The route stays for the avatar and links.
    expect(mockScreens.some((s) => s.name === 'account' && s.hidden)).toBe(true);
  });

  it('badges only Messages, never Canvas', () => {
    mock.state = member('homeowner');
    const shown = visible({ canvas: true });
    const badged = shown.filter((s) => propsOf(s).badge);
    expect(badged.map((s) => s.title)).toEqual(['Messages']);
  });

  it('never shows more than five tabs, whatever is switched on (no sixth item, 70.4)', () => {
    for (const role of ['homeowner', 'professional'] as const) {
      mock.state = member(role);
      expect(
        titles({ canvas: true, boards: true, canvas_prefs: true, ai: true }).length,
      ).toBeLessThanOrEqual(5);
    }
  });
});

/**
 * Design parity P1.8, screen 125 ("new portfolio tab"). The audit read the reference as a universal
 * fifth tab. The reference itself is the professional root (header avatar per D-70-2 and D-A1-08,
 * "Add project", Published cards), and its bar is exactly the built professional bar with Ideas on.
 * Portfolio stays professional only (prompt 70.4, PART-8 A0.5-1): a homeowner has no portfolio, so
 * the slot is not filled with a dead tab. These cases pin that for every role and every switch.
 */
describe('Portfolio tab is professional only (screen 125, 70.4)', () => {
  const allOn = { canvas: true, boards: true, canvas_prefs: true, ai: true };

  it('the professional bar matches reference 125: Home, Discover, Ideas, Messages, Portfolio', () => {
    mock.state = member('professional');
    const shown = visible({ boards: true });
    expect(shown.map((s) => s.title)).toEqual([
      'Home',
      'Discover',
      'Ideas',
      'Messages',
      'Portfolio',
    ]);
    expect(propsOf(shown.find((s) => s.name === 'portfolio')!).icon).toBe('gallery');
  });

  it('a homeowner never sees Portfolio, with every switch off or on', () => {
    mock.state = member('homeowner');
    for (const flags of [{}, allOn]) {
      expect(visible(flags).some((s) => s.name === 'portfolio')).toBe(false);
      // The route stays registered (hidden) so a link never breaks the router.
      expect(mockScreens.some((s) => s.name === 'portfolio' && s.hidden)).toBe(true);
    }
  });

  it('a guest never sees Portfolio, with every switch off or on', () => {
    mock.state = { kind: 'signed_out' };
    for (const flags of [{}, allOn]) {
      expect(visible(flags).some((s) => s.name === 'portfolio')).toBe(false);
    }
  });

  it('the fifth homeowner slot is Account, not an empty Portfolio', () => {
    mock.state = member('homeowner');
    expect(titles({ boards: true })).toEqual(['Home', 'Discover', 'Ideas', 'Messages', 'Account']);
  });
});

/** UX-02 AC-7: with `smc_nav_v3` off, every registered tab id and its visibility is as before. */
describe('tab ids with smc_nav_v3 off equal the pre-change snapshot', () => {
  // The order the bar registered before UX-02 and SMC-16; "-" marks a route kept off the bar.
  const SNAPSHOT = {
    guest: '-home index -canvas -create -projects -community -messages -portfolio account',
    homeowner: 'home index -canvas -create -projects -community messages -portfolio account',
    professional: 'home index -canvas -create -projects -community messages portfolio -account',
  };
  const ids = () => mockScreens.map((s) => (s.hidden ? `-${s.name}` : s.name)).join(' ');

  it.each(['guest', 'homeowner', 'professional'] as const)('%s: 0 differences', (who) => {
    mock.state = who === 'guest' ? { kind: 'signed_out' } : member(who);
    visible();
    expect(ids()).toBe(SNAPSHOT[who]);
  });
});
