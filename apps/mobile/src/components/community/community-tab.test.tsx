import type * as FeaturesModule from '@/lib/features';
import type * as ReactNative from 'react-native';
import type * as DiscoveryModule from '@/lib/discovery';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import { CommunityScreen } from './CommunityScreen';
import { ProjectsTabScreen } from '../projects/ProjectsTabScreen';

/** SMC-16 (doc 19 section 3a.4): the Community and Projects tabs and their segments. */
const mock = {
  segment: undefined as string | undefined,
  features: {} as object,
  flags: {} as Record<string, boolean>,
  signedIn: true,
};
const mockSetParams = jest.fn<void, unknown[]>();
const mockPush = jest.fn<void, unknown[]>();
const mockRedirect = jest.fn();
const mockNew = jest.fn();
jest.mock('expo-router', () => ({
  router: {
    setParams: (...a: unknown[]) => mockSetParams(...a),
    push: (...a: unknown[]) => mockPush(...a),
    navigate: jest.fn(),
  },
  useLocalSearchParams: () => ({ segment: mock.segment }),
  useFocusEffect: jest.fn(),
  Redirect: ({ href }: { href: string }) => {
    mockRedirect(href);
    return null;
  },
}));
jest.mock('@/lib/auth', () => ({
  useAuth: () => ({ state: { kind: mock.signedIn ? 'signed_in' : 'signed_out' } }),
}));
jest.mock('@/components/AccountAvatar', () => ({ useRootBar: () => ({ variant: 'root' }) }));
jest.mock('@/lib/features', () => ({
  ...jest.requireActual<typeof FeaturesModule>('@/lib/features'),
  useFeatures: () => mock.features,
}));
jest.mock('@/lib/boards', () => ({ useAppFlags: () => mock.flags }));
jest.mock('@/lib/analytics', () => ({ track: jest.fn(), useScreenViewed: jest.fn() }));
jest.mock('@/lib/offline-cache', () => ({
  readLaunch: () => Promise.resolve(null),
  writeLaunch: () => undefined,
  readCache: jest.fn(() => Promise.resolve(null)),
  writeCache: jest.fn(),
}));
const mockList = jest.fn<Promise<unknown>, []>();
const mockProfile = jest.fn<Promise<unknown>, [string]>();
jest.mock('@/lib/discovery', () => {
  const real = jest.requireActual<typeof DiscoveryModule>('@/lib/discovery');
  return {
    ...real,
    discoveryApi: {
      ...real.discoveryApi,
      list: () => mockList(),
      profile: (slug: string) => mockProfile(slug),
    },
  };
});
const { Text: mockText, View: mockView } = jest.requireActual<typeof ReactNative>('react-native');
jest.mock('@/components/discovery/DiscoverView', () => ({
  DiscoverView: ({ title, header }: { title: string; header: ReactNode }) => {
    const T = mockText;
    const V = mockView;
    return (
      <V>
        <T>{`Discover list in ${title}`}</T>
        {header}
      </V>
    );
  },
}));
jest.mock('@/components/boards/MyBoards', () => ({
  MyBoards: () => {
    const T = mockText;
    return <T>My boards list</T>;
  },
}));
jest.mock('@/components/projects/SavedProfessionals', () => ({
  SavedProfessionals: ({ showEmpty }: { showEmpty?: boolean }) => {
    const T = mockText;
    return <T>{`Saved list, ${showEmpty ? 'empty shown' : 'empty hidden'}`}</T>;
  },
}));
jest.mock('@/components/studio/StudioEntry', () => ({ StudioEntry: () => null }));
jest.mock('@/components/projects/SpineScreens', () => ({
  SpineProjectsScreen: ({
    frame,
  }: {
    frame: (p: { body: ReactNode; onNew?: () => void }) => ReactNode;
  }) => {
    const T = mockText;
    return frame({ body: <T>Homes list</T>, onNew: mockNew });
  },
}));

const project = (id: string, title: string, day: string) => ({
  id,
  title,
  cover: null,
  room_type: null,
  image_count: 4,
  ai_edited: false,
  first_published_at: `2026-12-${day}T00:00:00.000Z`,
});
const on = { state: 'on', missing: [] };
const show = async (ui: ReactNode) => {
  render(<>{ui}</>);
  await act(async () => {});
};

const bones = () =>
  screen.queryAllByTestId('community-project-bone', { includeHiddenElements: true });

beforeEach(() => {
  jest.clearAllMocks();
  mock.segment = undefined;
  mock.features = { smc_nav_v3: on, project_spine: on };
  mock.flags = { boards: true };
  mock.signedIn = true;
  mockList.mockResolvedValue({ data: [{ slug: 'studio-aangan' }, { slug: 'gone' }] });
  mockProfile.mockImplementation((slug: string) =>
    slug === 'gone'
      ? Promise.reject(new Error('404'))
      : Promise.resolve({
          slug,
          display_name: 'Rohit Bansal',
          business_name: 'Studio Aangan',
          projects: [
            project('p1', 'Older kitchen', '01'),
            project('p2', 'Newest bedroom', '09'),
            project('p3', 'Third project', '05'),
          ],
        }),
  );
});

describe('Community', () => {
  it('opens on Professionals, the Discover list unchanged; an unknown segment falls back', async () => {
    await show(<CommunityScreen />);
    expect(screen.getByText('Discover list in Community')).toBeTruthy();
    mock.segment = 'questions';
    await show(<CommunityScreen />);
    expect(screen.getByText('Discover list in Community')).toBeTruthy();
  });

  it('changing the segment updates the link, so it is not a back step', async () => {
    await show(<CommunityScreen />);
    fireEvent.press(screen.getByLabelText('Projects, 2 of 2'));
    expect(mockSetParams).toHaveBeenCalledWith({ segment: 'projects' });
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('Projects: newest first, two per firm, credited, and one lost profile is left out', async () => {
    mock.segment = 'projects';
    await show(<CommunityScreen />);
    expect(mockList).toHaveBeenCalledTimes(1); // one load, never a loop
    const titles = screen.getAllByRole('link').map((n) => n.props.accessibilityLabel as string);
    expect(titles).toHaveLength(2);
    expect(titles[0]).toMatch(/^Newest bedroom, .*by Studio Aangan/);
    expect(titles[1]).toMatch(/^Third project/);
    fireEvent.press(screen.getAllByRole('link')[0]!);
    expect(mockPush).toHaveBeenCalledWith('/professionals/studio-aangan/work/p2');
  });

  it('Projects: while loading, photo shapes with their words, held back so they never flash', () => {
    jest.useFakeTimers();
    try {
      mock.segment = 'projects';
      mockList.mockReturnValue(new Promise(() => undefined));
      render(<CommunityScreen />);
      expect(bones()).toHaveLength(0);
      act(() => jest.advanceTimersByTime(300));
      expect(bones()).toHaveLength(2);
      expect(screen.getByLabelText('Loading projects')).toBeTruthy();
    } finally {
      jest.useRealTimers();
    }
  });

  it('Projects: says when nothing is published, and offers a retry when it fails', async () => {
    mock.segment = 'projects';
    mockList.mockResolvedValue({ data: [] });
    await show(<CommunityScreen />);
    expect(screen.getByText('No projects published yet')).toBeTruthy();
    mockList.mockRejectedValue(new Error('down'));
    await show(<CommunityScreen />);
    expect(screen.getByText("Projects didn't load")).toBeTruthy();
  });
});

describe('Projects tab', () => {
  it('Homes first, Boards from the link', async () => {
    await show(<ProjectsTabScreen />);
    expect(screen.getByText('Homes list')).toBeTruthy();
    mock.segment = 'boards';
    await show(<ProjectsTabScreen />);
    expect(screen.getByText('My boards list')).toBeTruthy();
  });
  it('HZ-08: Professionals only while the shortlist is on', async () => {
    mock.segment = 'professionals';
    await show(<ProjectsTabScreen />);
    expect(screen.queryByLabelText(/^Professionals/)).toBeNull();
    mock.features = { smc_nav_v3: on, project_spine: on, mvx_shortlist: on };
    await show(<ProjectsTabScreen />);
    expect(screen.getByLabelText('Professionals, 4 of 4')).toBeTruthy();
    expect(screen.getByText('Saved list, empty shown')).toBeTruthy();
  });
  it('without Homes: the boards, and the ideas on them (UX-06 FR-1)', async () => {
    mock.features = { smc_nav_v3: on };
    mock.segment = 'homes';
    await show(<ProjectsTabScreen />);
    expect(screen.getByText('My boards list')).toBeTruthy();
    expect(screen.getAllByRole('tab').map((n) => n.props.accessibilityLabel as string)).toEqual([
      'Boards, 1 of 2',
      'Ideas, 2 of 2',
    ]);
  });
  it('offline, New project is off with the reason beside it (UX-03, never silently)', async () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const netinfo = require('@react-native-community/netinfo') as { __emit: (s: object) => void };
    await show(<ProjectsTabScreen />);
    act(() => netinfo.__emit({ isConnected: false, isInternetReachable: false }));
    const button = screen.getByRole('button', { name: 'New project' });
    expect(button.props.accessibilityState).toMatchObject({ disabled: true });
    expect(screen.getByText("You're offline. Connect to start a project.")).toBeTruthy();
    fireEvent.press(button);
    expect(mockNew).not.toHaveBeenCalled();
    act(() => netinfo.__emit({ isConnected: true, isInternetReachable: true }));
    expect(screen.queryByText("You're offline. Connect to start a project.")).toBeNull();
  });
  it('a guest, or nothing switched on, goes back to the first tab', async () => {
    mock.signedIn = false;
    await show(<ProjectsTabScreen />);
    mock.signedIn = true;
    mock.flags = {};
    mock.features = { smc_nav_v3: on };
    await show(<ProjectsTabScreen />);
    expect(mockRedirect.mock.calls).toEqual([['/'], ['/']]);
  });
});
