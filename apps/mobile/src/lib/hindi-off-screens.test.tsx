import { render, screen } from '@testing-library/react-native';
import type { ReactElement, ReactNode } from 'react';
import type * as NativeModule from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import TabsLayout from '@/app/(tabs)/_layout';
import { IntentTiles } from '@/components/home/IntentTiles';
import { StartChooser } from '@/components/home/StartChooser';
import { CreateSheet } from '@/components/nav/CreateSheet';
import { IntentStep } from '@/components/onboarding/IntentStep';
import type * as ApiModule from '@/lib/api';
import type * as FeaturesModule from '@/lib/features';
import { activeLocale, resetLocale, setLocaleOverride } from '@/lib/i18n';

/**
 * UX-09 AC-6: Hindi has no native review yet, so it is off (`REVIEWED_LOCALES`). A phone set to
 * Hindi shows no Hindi on five screens. The control case shows the same screens do carry it.
 */
const on = { state: 'on' as const, missing: [] };
const mockFeatures = {
  room_upload: on,
  inspiration_feed: on,
  plan_generation: on,
  plan_app_viewer: on,
  project_spine: on,
  mvx_onboarding_intent: on,
};
jest.mock('@/lib/features', () => ({
  ...jest.requireActual<typeof FeaturesModule>('@/lib/features'),
  useFeatures: () => mockFeatures,
  useFeatureSnapshot: () => mockFeatures,
  currentFeatures: () => mockFeatures,
}));
jest.mock('@/lib/api', () => ({
  ...jest.requireActual<typeof ApiModule>('@/lib/api'),
  api: { request: () => new Promise(() => undefined) },
}));
jest.mock('@/lib/latest-project', () => ({
  useLatestProject: () => null,
  useLatestProjectLoad: () => ({ latest: null, loaded: true }),
}));
const mockMe = {
  id: 'u1',
  status: 'active',
  suspension: null,
  active_role: 'homeowner',
  consent: { required: false },
  onboarding: { name_done: true, role_done: true },
};
jest.mock('@/lib/auth', () => ({
  useAuth: () => ({ state: { kind: 'signed_in', me: mockMe }, setMe: jest.fn() }),
}));
jest.mock('expo-router', () => {
  const { Text } = jest.requireActual<typeof NativeModule>('react-native');
  function Tabs({ children }: { children: ReactNode }) {
    return <>{children}</>;
  }
  Tabs.Screen = function TabName({ options }: { options: { title: string; href?: null } }) {
    return options.href === null ? null : <Text>{options.title}</Text>;
  };
  return {
    Tabs,
    Redirect: () => null,
    usePathname: () => '/home',
    useFocusEffect: () => undefined,
    router: { push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => true },
  };
});
jest.mock('@/lib/sign-in-flow', () => ({
  useSignInFlow: () => ({ browsing: true }),
  homeFor: () => '/home',
}));
jest.mock('@/lib/boards', () => ({ useAppFlags: () => ({ canvas: true, boards: true }) }));
jest.mock('@/lib/inbox', () => ({ useBadgeRefresh: jest.fn(), useUnreadBadge: () => 0 }));
jest.mock('@/lib/notifications', () => ({ useBellRefresh: jest.fn() }));
jest.mock('@/components/SignInParts', () => ({ SessionCheck: () => null }));
jest.mock('@/components/TabBar', () => ({
  FloatingTabBar: () => null,
  tabBarOptions: () => ({}),
  TabIcon: () => null,
  CreateTabIcon: () => null,
}));

const DEVANAGARI = /[\u0900-\u097F]/;
const SCREENS: [string, () => ReactElement][] = [
  ['the tab bar', () => <TabsLayout />],
  ['the Home tiles', () => <IntentTiles boards role="homeowner" />],
  [
    'the Create sheet',
    () => (
      <CreateSheet visible onClose={jest.fn()} features={mockFeatures} boards role="homeowner" />
    ),
  ],
  ['the start chooser', () => <StartChooser visible onClose={jest.fn()} />],
  ['the intent step', () => <IntentStep changing={false} />],
];

const shown = (el: ReactElement) => {
  render(
    <SafeAreaProvider
      initialMetrics={{
        frame: { x: 0, y: 0, width: 360, height: 800 },
        insets: { top: 0, left: 0, right: 0, bottom: 0 },
      }}
    >
      {el}
    </SafeAreaProvider>,
  );
  return JSON.stringify(screen.toJSON());
};

const phone = new Intl.DateTimeFormat().resolvedOptions();
beforeEach(() => {
  resetLocale();
  jest
    .spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions')
    .mockReturnValue({ ...phone, locale: 'hi-IN' });
});
afterEach(() => {
  jest.restoreAllMocks();
  resetLocale();
});

describe('UX-09 AC-6: Hindi off, on a phone set to Hindi', () => {
  it.each(SCREENS)('shows no Hindi on %s', (_name, el) => {
    expect(activeLocale()).toBe('en');
    const text = shown(el());
    expect(text.length).toBeGreaterThan(100);
    expect(text).not.toMatch(DEVANAGARI);
  });

  it.each(SCREENS)('control: %s does carry Hindi once it is chosen', async (_name, el) => {
    await setLocaleOverride('hi');
    expect(shown(el())).toMatch(DEVANAGARI);
  });
});
