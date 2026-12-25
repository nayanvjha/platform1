import type * as FeaturesModule from '@/lib/features';
import type * as ReactNative from 'react-native';
import { act, screen } from '@testing-library/react-native';
import { router, Stack } from 'expo-router';
import { renderRouter } from 'expo-router/testing-library';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { Text } from 'react-native';
import DiscoverTab from '@/app/(tabs)/index';
import TabsLayout from '@/app/(tabs)/_layout';
import { resetLaunch } from './launch';

/** A link to a tab, opened while the app was closed, waits for the session check and still lands there. */
const mockOn = { state: 'on' as const, missing: [] };
const mockFeatures: { now: object } = { now: {} };
const mock: { state: unknown; tell: () => void } = { state: { kind: 'loading' }, tell: () => {} };
const useMockState = () =>
  useSyncExternalStore(
    (tell) => {
      mock.tell = tell;
      return () => {};
    },
    () => mock.state,
  );
jest.mock('@/lib/features', () => ({
  ...jest.requireActual<typeof FeaturesModule>('@/lib/features'),
  currentFeatures: () => mockFeatures.now,
  useFeatures: () => mockFeatures.now,
  useFeatureSnapshot: () => mockFeatures.now,
}));
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ state: useMockState() }) }));
jest.mock('@/lib/sign-in-flow', () => ({
  useSignInFlow: () => ({ browsing: true }),
  homeFor: () => '/',
}));
jest.mock('@/lib/boards', () => ({ useAppFlags: () => ({ canvas: true, boards: true }) }));
jest.mock('@/lib/inbox', () => ({ useBadgeRefresh: jest.fn(), useUnreadBadge: () => 0 }));
jest.mock('@/lib/notifications', () => ({ useBellRefresh: jest.fn() }));
jest.mock('@/components/SignInParts', () => {
  const { Text: T } = jest.requireActual<typeof ReactNative>('react-native');
  return { SessionCheck: () => <T>Checking</T> };
});
jest.mock('@/components/TabBar', () => ({
  FloatingTabBar: () => null,
  tabBarOptions: () => ({ headerShown: false }),
  TabIcon: () => null,
}));
jest.mock('@/components/nav/CreateHost', () => ({ CreateHost: () => null }));
jest.mock('@/components/nav/HeaderActions', () => ({ HeaderActions: () => null }));
jest.mock('@/components/AccountAvatar', () => ({ AccountButton: () => null }));
jest.mock('@/components/discovery/DiscoverView', () => {
  const { Text: T } = jest.requireActual<typeof ReactNative>('react-native');
  return { DiscoverView: () => <T>Discover list</T> };
});

const page = (name: string) =>
  function Page() {
    return <Text>{name}</Text>;
  };
const names = [
  'home',
  'canvas',
  'create',
  'projects',
  'community',
  'messages',
  'portfolio',
  'account',
];
const mockGate: { shut: boolean; ai: boolean; tell: () => void } = {
  shut: true,
  ai: false,
  tell: () => {},
};
/** As the real root: the pages wait for the status answer, and Tatva AI's join when it is on. */
function Root() {
  const [, again] = useState(0);
  useEffect(() => {
    mockGate.tell = () => again((n) => n + 1);
  }, []);
  if (mockGate.shut) return null;
  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Protected guard={mockGate.ai}>
        <Stack.Screen name="ai" />
      </Stack.Protected>
    </Stack>
  );
}
const open = async (initialUrl: string, v3 = true, guest = false) => {
  mockFeatures.now = v3 ? { smc_nav_v3: mockOn } : {};
  resetLaunch();
  mockGate.shut = true;
  mockGate.ai = false;
  mock.state = { kind: 'loading' };
  const view = renderRouter(
    {
      _layout: Root,
      ai: page('ai page'),
      '(tabs)/_layout': TabsLayout,
      '(tabs)/index': DiscoverTab,
      ...Object.fromEntries(names.map((n) => [`(tabs)/${n}`, page(`${n} page`)])),
    },
    { initialUrl },
  );
  await act(async () => {
    mockGate.shut = false;
    mockGate.tell();
    await Promise.resolve();
  });
  expect(screen.getByText('Checking')).toBeTruthy();
  await act(async () => {
    mockGate.ai = true;
    mockGate.tell();
    await Promise.resolve();
  });
  await act(async () => {
    mock.state = guest
      ? { kind: 'signed_out' }
      : {
          kind: 'signed_in',
          me: {
            id: 'u1',
            name: 'Asha',
            status: 'active',
            suspension: null,
            active_role: 'homeowner',
            consent: { required: false },
            onboarding: { name_done: true, role_done: true, professional_done: true },
          },
        };
    mock.tell();
    await Promise.resolve();
  });
  return view;
};

it.each(['messages', 'community', 'projects', 'account'])('opens /%s from cold', async (name) => {
  const view = await open(`/${name}`);
  expect(view.getPathname()).toBe(`/${name}`);
  expect(screen.getByText(`${name} page`)).toBeTruthy();
});
it('keeps what the link asked for', async () => {
  const view = await open('/community?segment=professionals');
  expect(view.getPathname()).toBe('/community');
  expect(view.getSearchParams()).toEqual({ segment: 'professionals' });
});
it('opens Home when there was no link', async () => {
  expect((await open('/')).getPathname()).toBe('/home');
});
it('the same with the older tabs: Home without a link, the tab with one', async () => {
  expect((await open('/', false)).getPathname()).toBe('/home');
  screen.unmount();
  expect((await open('/messages', false)).getPathname()).toBe('/messages');
});
it('older tabs: only the first page of a launch goes Home; Discover opens after that', async () => {
  const view = await open('/', false);
  act(() => router.navigate('/'));
  expect(view.getPathname()).toBe('/');
  expect(screen.getByText('Discover list')).toBeTruthy();
});
it('older tabs: a guest who browses starts on Discover', async () => {
  expect((await open('/', false, true)).getPathname()).toBe('/');
});
