import type * as FeaturesModule from '@/lib/features';
import type * as ReactNative from 'react-native';
import { act, render, screen } from '@testing-library/react-native';
import { router, Tabs } from 'expo-router';
import { renderRouter } from 'expo-router/testing-library';
import { Text } from 'react-native';
import DiscoverTab from '@/app/(tabs)/index';
import OldDiscoverRoute from '@/app/discover/index';
import { AppBar } from '@/components/AppBar';
import { RootBarContext } from '@/components/nav/RootBarContext';
import { messagesLabel } from '@/components/nav/HeaderActions';
import { startedElsewhere } from './launch';
import { boardsHref, createChoices, discoverHref, discoverTarget } from './nav-v3';

/** SMC-16 (doc 19 sections 3a.5, 3a.7, 3a.9): links, Create choices and back with V3 on and off. */
const on = { state: 'on' as const, missing: [] };
const mock: { features: object; state: unknown } = { features: {}, state: { kind: 'signed_out' } };
jest.mock('@/lib/features', () => ({
  ...jest.requireActual<typeof FeaturesModule>('@/lib/features'),
  currentFeatures: () => mock.features,
  useFeatureSnapshot: () => mock.features,
}));
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ state: mock.state }) }));
jest.mock('@/components/discovery/DiscoverView', () => {
  const { Text: T } = jest.requireActual<typeof ReactNative>('react-native');
  return { DiscoverView: () => <T>Discover list</T> };
});

const V3 = { smc_nav_v3: on };
const member = { kind: 'signed_in', me: { active_role: 'homeowner' } };
beforeEach(() => {
  mock.features = V3;
  mock.state = member;
});

describe('where links go', () => {
  it('off: exactly the old targets', () => {
    mock.features = {};
    expect(discoverHref()).toBe('/');
    expect(discoverTarget({ area: 'all' })).toEqual({ pathname: '/', params: { area: 'all' } });
    expect(boardsHref('homeowner')).toBe('/canvas');
  });
  it('on: professionals in Community, boards beside the work they belong to', () => {
    expect(discoverHref()).toBe('/community?segment=professionals');
    expect(discoverTarget({ area: 'all' })).toEqual({
      pathname: '/community',
      params: { segment: 'professionals', area: 'all' },
    });
    expect(boardsHref('homeowner')).toBe('/projects?segment=boards');
    expect(boardsHref('professional')).toBe('/portfolio?segment=boards');
  });
});

describe('Create choices (3a.5, UX-02 FR-3)', () => {
  const ids = (
    f: object,
    boards: boolean,
    role: 'homeowner' | 'professional',
    ctx: Parameters<typeof createChoices>[3] = {},
  ) => createChoices(f, boards, role, ctx).map((c) => c.id);
  const ALL = {
    ...V3,
    room_upload: on,
    inspiration_feed: on,
    plan_generation: on,
    plan_app_viewer: on,
  };
  const latest = { id: '11111111-1111-4111-8111-111111111111', name: 'Flat 4B' };

  it('gives a homeowner the six intents in order', () => {
    const rows = createChoices(ALL, true, 'homeowner', { latestProject: latest });
    expect(rows.map((c) => c.title)).toEqual([
      'Redesign my room with Tatva AI',
      'Find inspiration',
      'Create a moodboard',
      'Find an architect or interior designer',
      'Plan my home or upload a plan',
      'Continue my project',
    ]);
  });
  it('shows only what works today: a flow that is off is absent, never greyed', () => {
    expect(ids(V3, false, 'homeowner')).toEqual(['professional']);
    expect(ids({ ...V3, room_upload: on }, true, 'homeowner')).toEqual([
      'redesign',
      'moodboard',
      'professional',
    ]);
  });
  it('"Continue my project" opens the latest hub; with none, "Start a project" takes its place', () => {
    const cont = createChoices(ALL, true, 'homeowner', { latestProject: latest }).find(
      (c) => c.id === 'continue',
    );
    expect(cont?.route).toEqual(`/home-projects/${latest.id}`);
    expect(ids(ALL, true, 'homeowner', { latestProject: null, projectsOn: true }).at(-1)).toBe(
      'start_project',
    );
    expect(ids(ALL, true, 'homeowner', { latestProject: null })).not.toContain('continue');
    expect(ids(ALL, true, 'homeowner', { latestProject: null })).not.toContain('start_project');
  });
  it('gives a professional their own rows', () => {
    expect(ids(ALL, true, 'professional')).toEqual(['portfolio', 'board', 'plan']);
    expect(ids(V3, false, 'professional')).toEqual(['portfolio']);
  });
  it('gives a professional one moodboard row, never a board row beside it', () => {
    const f = { ...ALL, mvx_moodboard_entry: on, canvas_phone: on };
    expect(ids(f, true, 'professional')).toEqual(['portfolio', 'moodboard', 'plan']);
    // The entry without the phone editor opens nothing, so the board row stays.
    expect(ids({ ...f, canvas_phone: undefined }, true, 'professional')).toContain('board');
  });
  it('"Find an architect or interior designer" opens Community', () => {
    expect(createChoices(V3, false, 'homeowner').find((c) => c.id === 'professional')!.route).toBe(
      '/community?segment=professionals',
    );
  });
});

describe('the old Discover root (real router)', () => {
  const page = (name: string) =>
    function Page() {
      return <Text>{name}</Text>;
    };
  const app = (initialUrl: string) =>
    renderRouter(
      {
        _layout: () => <Tabs backBehavior="history" />,
        index: DiscoverTab,
        home: page('Home page'),
        community: page('Community page'),
        canvas: page('Ideas page'),
      },
      { initialUrl },
    );

  it('off: stays the Discover list', () => {
    mock.features = {};
    startedElsewhere(); // The first page of a launch is Home: cold-tab-links.test.tsx.
    app('/');
    expect(screen.getByText('Discover list')).toBeTruthy();
  });
  it('a member lands on Home, and back leaves the app instead of bouncing', () => {
    app('/');
    expect(screen.getByText('Home page')).toBeTruthy();
    expect(router.canGoBack()).toBe(false);
  });
  it('back walks the visited tabs and never returns to the old root', () => {
    const view = app('/');
    act(() => router.navigate('/canvas'));
    expect(view.getPathname()).toBe('/canvas');
    act(() => router.back());
    expect(view.getPathname()).toBe('/home');
    expect(router.canGoBack()).toBe(false);
  });
  it('an old "/" link opened mid-session: back returns to where the person was', () => {
    const view = app('/canvas');
    act(() => router.navigate('/'));
    expect(view.getPathname()).toBe('/home');
    act(() => router.back());
    expect(view.getPathname()).toBe('/canvas');
    expect(router.canGoBack()).toBe(false);
  });
  it('a guest lands on Community, Professionals', () => {
    mock.state = { kind: 'signed_out' };
    const view = app('/');
    expect(view.getPathname()).toBe('/community');
    expect(view.getSearchParams()).toEqual({ segment: 'professionals' });
  });
  it('an old link keeps its trade and area', () => {
    const view = app('/?category=abc&area=all');
    expect(view.getPathname()).toBe('/community');
    expect(view.getSearchParams()).toEqual({
      segment: 'professionals',
      category: 'abc',
      area: 'all',
    });
  });
});

describe('root header (3a.4)', () => {
  const extras = { avatar: <Text>Avatar</Text>, trailing: <Text>Search and Messages</Text> };
  it('adds the avatar and header actions to root bars only, and only with V3', () => {
    const bar = (value: typeof extras | null, variant: 'root' | 'back') =>
      render(
        <RootBarContext.Provider value={value}>
          <AppBar variant={variant} />
        </RootBarContext.Provider>,
      );
    bar(extras, 'root');
    expect(screen.getByText('Avatar')).toBeTruthy();
    expect(screen.getByText('Search and Messages')).toBeTruthy();
    bar(null, 'root');
    expect(screen.queryByText('Avatar')).toBeNull();
    bar(extras, 'back');
    expect(screen.queryByText('Search and Messages')).toBeNull();
  });
  it('says the unread count in words', () => {
    expect(messagesLabel(0)).toBe('Messages');
    expect(messagesLabel(3)).toBe('Messages, 3 unread');
  });
});

function CommunityPage() {
  return <Text>Community page</Text>;
}
it('UX-02 FR-9: an old /discover link opens Community', async () => {
  renderRouter(
    { 'discover/index': OldDiscoverRoute, community: CommunityPage },
    { initialUrl: '/discover' },
  );
  expect(await screen.findByText('Community page')).toBeTruthy();
});
