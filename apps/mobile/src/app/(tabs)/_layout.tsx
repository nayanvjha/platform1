import * as Haptics from 'expo-haptics';
import { Redirect, router, Tabs, usePathname } from 'expo-router';
import { useEffect, useState } from 'react';
import { useWindowDimensions } from 'react-native';
import { AccountButton } from '@/components/AccountAvatar';
import { CreateSheet } from '@/components/nav/CreateSheet';
import { HeaderActions } from '@/components/nav/HeaderActions';
import { NavRail } from '@/components/nav/NavRail';
import { RootBarContext } from '@/components/nav/RootBarContext';
import { TABS } from '@/components/nav/tab-words';
import { SessionCheck } from '@/components/SignInParts';
import { CreateTabIcon, FloatingTabBar, TabIcon, tabBarOptions } from '@/components/TabBar';
import { useAuth } from '@/lib/auth';
import { useAppFlags } from '@/lib/boards';
import { useBadgeRefresh, useUnreadBadge } from '@/lib/inbox';
import { featureOn, useFeatures } from '@/lib/features';
import { startsOnHome } from '@/lib/launch';
import { useLocale } from '@/lib/i18n';
import { navV3On } from '@/lib/nav-v3';
import { useBellRefresh } from '@/lib/notifications';
import { collectionsAppOn } from '@/lib/collections';
import { spineOn } from '@/lib/project-spine';
import { homeFor, useSignInFlow } from '@/lib/sign-in-flow';
import { size } from '@/theme';

/**
 * Bottom navigation per role (prompt 70.4):
 * guest: Discover, Canvas, Sign in; homeowner: Home, Discover, Canvas, Messages, Account;
 * professional: Home, Discover, Canvas, Messages, Portfolio, with Account in the leading header
 * avatar (D-70-2, D-A1-08: `useAccountAvatar`).
 * Canvas shows only while `features.canvas` or `features.boards` is on (MB-3, D-A1-16), so with
 * every switch off the bars are the core MVP's.
 * Portfolio stays professional only: a homeowner has no portfolio, and design-parity screen 125
 * shows the professional bar, not a universal tab (P1.8, pinned in `lib/tab-bar-roles.test.tsx`).
 * SMC-16, only with `smc_nav_v3` on (doc 19 section 3a.4): homeowner Home, Ideas, Create, Projects,
 * Community; professional Home, Ideas, Create, Community, Portfolio; guest Ideas, Community, Sign in.
 * Create opens a sheet and is never the focused route; Messages and Account move to the header; from
 * 768 wide the same tabs are a left rail.
 * Hidden tabs keep their routes for deep links. The bar is the floating pill (D-TB-01).
 */
export default function TabsLayout() {
  const { state } = useAuth();
  const { browsing } = useSignInFlow();
  const role = state.kind === 'signed_in' ? state.me.active_role : null;
  // The Messages badge counts conversations with unread messages for the active role (D-P9-19).
  const badgeKey = state.kind === 'signed_in' && role ? `${state.me.id}|${role}` : null;
  useBadgeRefresh(badgeKey);
  // The bell (D-P11-11): the same refresh moments as the Messages badge.
  useBellRefresh(badgeKey);
  const unread = useUnreadBadge();
  // The Canvas tab shows while `features.canvas` or `features.boards` is on (MB-3, MB-4).
  const flags = useAppFlags();
  // EC-019 (EC-S-07): the Ideas tab also shows for products while `catalogue` is on.
  const features = useFeatures();
  const products = featureOn(features, 'catalogue');
  const pathname = usePathname();
  useEffect(() => {
    if (state.kind !== 'loading' && startsOnHome(pathname, role !== null)) router.replace('/home');
  }, [state.kind, role, pathname]);
  const v3 = navV3On(features);
  // The bar's names follow the language as soon as it is chosen.
  useLocale();
  const rail = useWindowDimensions().width >= size.tabletMin && v3;
  const [creating, setCreating] = useState(false);
  // A-02: the session check shows the wordmark only; signed out starts on Welcome until the guest
  // chooses "Browse without signing in".
  if (state.kind === 'loading') return <SessionCheck />;
  if (state.kind === 'signed_out' && !browsing) return <Redirect href="/welcome" />;
  // A restricted account has its own screen (A-17, A-20); the tabs never show behind it. A
  // suspended account with a deletion pending stays on A-17, which shows the deletion banner.
  const suspended =
    state.kind === 'signed_in' && (state.me.status === 'suspended' || state.me.suspension !== null);
  // A-18 (first consent and re-consent), A-05 and A-06 hold the app until they are answered.
  if (state.kind === 'signed_in' && !suspended) {
    const o = state.me.onboarding;
    if (state.me.consent.required || !o.name_done || !o.role_done)
      return <Redirect href={homeFor(state.me)} />;
  }
  if (suspended) return <Redirect href="/suspended" />;
  if (state.kind === 'signed_in' && state.me.status === 'deletion_pending')
    return <Redirect href="/account/delete" />;
  const show = (visible: boolean) => (visible ? {} : { href: null });
  const account = state.kind === 'signed_in' ? state.me.name?.trim() || 'Account' : null;
  // V3: every root header carries the avatar, Search and Messages; the rail already has two of them.
  const rootBar = !v3
    ? null
    : account === null
      ? {}
      : {
          avatar: rail ? undefined : <AccountButton name={account} />,
          trailing: <HeaderActions messages={!rail} />,
          inbox: !rail,
        };
  return (
    <RootBarContext.Provider value={rootBar}>
      {/* history: back from Account (opened from the header avatar, D4) returns to the tab it came from. */}
      <Tabs
        screenOptions={rail ? { ...tabBarOptions(), tabBarPosition: 'left' } : tabBarOptions()}
        tabBar={(props) =>
          rail ? <NavRail {...props} account={account} /> : <FloatingTabBar {...props} />
        }
        backBehavior="history"
      >
        <Tabs.Screen
          name="home"
          options={{
            title: TABS.home,
            ...show(role !== null),
            tabBarIcon: ({ focused }) => <TabIcon icon="home" focused={focused} />,
          }}
        />
        <Tabs.Screen
          name="index"
          options={{
            title: TABS.discover,
            ...show(!v3),
            tabBarIcon: ({ focused }) => <TabIcon icon="discover" focused={focused} />,
          }}
        />
        <Tabs.Screen
          name="canvas"
          options={{
            // EC-019 (D-EC-11): "Canvas" is called "Ideas" in the bar.
            title: TABS.ideas,
            // V3: boards live in Projects or Portfolio, so boards alone do not make an Ideas tab.
            ...show(flags.canvas || products || (v3 ? collectionsAppOn(features) : flags.boards)),
            tabBarIcon: ({ focused }) => <TabIcon icon="dashboard" focused={focused} />,
          }}
        />
        <Tabs.Screen
          name="create"
          options={{
            title: TABS.create,
            ...show(v3 && role !== null),
            tabBarIcon: () => <CreateTabIcon />,
          }}
          listeners={{
            tabPress: (e) => {
              e.preventDefault();
              void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
              setCreating(true);
            },
          }}
        />
        <Tabs.Screen
          name="projects"
          options={{
            title: TABS.projects,
            ...show(v3 && role === 'homeowner' && (spineOn(features) || flags.boards)),
            tabBarIcon: ({ focused }) => <TabIcon icon="project" focused={focused} />,
          }}
        />
        <Tabs.Screen
          name="community"
          options={{
            title: TABS.community,
            ...show(v3),
            tabBarIcon: ({ focused }) => <TabIcon icon="people" focused={focused} />,
          }}
        />
        <Tabs.Screen
          name="messages"
          options={{
            title: TABS.messages,
            ...show(role !== null && (!v3 || rail)),
            tabBarIcon: ({ focused }) => (
              <TabIcon icon="messages" focused={focused} badge={unread} />
            ),
          }}
        />
        <Tabs.Screen
          name="portfolio"
          options={{
            title: TABS.portfolio,
            ...show(role === 'professional'),
            tabBarIcon: ({ focused }) => <TabIcon icon="gallery" focused={focused} />,
          }}
        />
        <Tabs.Screen
          name="account"
          options={{
            title: state.kind === 'signed_in' ? TABS.account : TABS.signIn,
            ...show(v3 ? role === null : role !== 'professional'),
            // Guests see "Sign in" with log-in, never a lock (70.4).
            tabBarIcon: ({ focused }) => (
              <TabIcon
                icon={state.kind === 'signed_in' ? 'account' : 'sign-in'}
                focused={focused}
              />
            ),
          }}
        />
      </Tabs>
      {v3 && role ? (
        <CreateSheet
          visible={creating}
          onClose={() => setCreating(false)}
          features={features}
          boards={flags.boards}
          role={role}
        />
      ) : null}
    </RootBarContext.Provider>
  );
}
