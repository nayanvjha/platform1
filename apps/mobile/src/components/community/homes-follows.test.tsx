import { act, fireEvent, screen } from '@testing-library/react-native';
import { reportTarget } from '@/lib/safety';
import type React from 'react';
import type * as ReactNative from 'react-native';
import * as SecureStore from 'expo-secure-store';
import type { ReactNode } from 'react';
import type * as ApiModule from '@/lib/api';
import { ApiError } from '@/lib/api';
import type * as FeaturesModule from '@/lib/features';
import { resetDiscoveryCache } from '@/lib/discovery';
import { tabSegment } from '@/lib/community-follows';
import { baseMe, emitConnection, show as renderUi } from '@/lib/testing/fixtures';
import { CommunityScreen } from './CommunityScreen';
import { id, mine, page, PRO, story } from './pt09-fixtures';

/** PT-09 phone: Homes, Following and My questions in the Community tab, and the switches off. */
type Opts = { method?: string; body?: unknown; idempotencyKey?: string };
const mockRequest = jest.fn<Promise<unknown>, [string, Opts?]>();
jest.mock('@/lib/api', () => {
  const real = jest.requireActual<typeof ApiModule>('@/lib/api');
  return { ...real, api: { request: (p: string, o?: Opts) => mockRequest(p, o) } };
});
const mockMe = () => baseMe;
const mock = {
  segment: undefined as string | undefined,
  on: [] as string[],
  signedIn: true,
};
const mockPush = jest.fn<void, unknown[]>();
const mockSetParams = jest.fn<void, unknown[]>();
jest.mock('expo-router', () => ({
  router: {
    push: (...a: unknown[]) => mockPush(...a),
    setParams: (...a: unknown[]) => mockSetParams(...a),
    back: jest.fn(),
  },
  useLocalSearchParams: () => ({ segment: mock.segment }),
  useFocusEffect: (cb: () => void) => jest.requireActual<typeof React>('react').useEffect(cb, [cb]),
}));
jest.mock('@/lib/auth', () => ({
  useAuth: () => ({
    state: mock.signedIn ? { kind: 'signed_in', me: mockMe() } : { kind: 'signed_out' },
  }),
}));
jest.mock('@/components/AccountAvatar', () => ({ useRootBar: () => ({ variant: 'root' }) }));
jest.mock('@/lib/features', () => ({
  ...jest.requireActual<typeof FeaturesModule>('@/lib/features'),
  useFeatures: () => Object.fromEntries(mock.on.map((k) => [k, { state: 'on', missing: [] }])),
  useFeatureSnapshot: () => ({}),
}));
jest.mock('@/lib/offline-cache', () => ({
  readLaunch: () => Promise.resolve(null),
  writeLaunch: () => undefined,
  readCache: () => Promise.resolve(null),
  writeCache: jest.fn(),
  dropCache: jest.fn(),
  cacheFileName: (k: string) => k,
}));
const { Text: mockText, View: mockView } = jest.requireActual<typeof ReactNative>('react-native');
jest.mock('@/components/discovery/DiscoverView', () => ({
  DiscoverView: ({ header }: { header: ReactNode }) => {
    const T = mockText;
    const V = mockView;
    return (
      <V>
        <T>Discover list</T>
        {header}
      </V>
    );
  },
}));

const FOLLOWS = 'mvx_community_follows';
const QUESTIONS = 'mvx_photo_questions';
const PUBLIC = 'mvx_photo_answers_public';
/** Answers by the start of the path, first match; anything else is an empty list. */
const serve = (routes: Record<string, unknown>) =>
  mockRequest.mockImplementation((path) => {
    const hit = Object.entries(routes).find(([k]) => path.startsWith(k))?.[1];
    if (hit instanceof Error) return Promise.reject(hit);
    return Promise.resolve(hit ?? { data: [], next_cursor: null });
  });
const show = async () => {
  renderUi(<CommunityScreen />);
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
};
const press = async (label: string | RegExp) => {
  await act(async () => {
    fireEvent.press(screen.getAllByLabelText(label)[0]!);
    await new Promise((r) => setTimeout(r, 0));
  });
};
const paths = () => mockRequest.mock.calls.map(([p]) => p);
const following = (over: object = {}) => ({
  data: [],
  next_cursor: null,
  professionals: [],
  boards: [],
  ...over,
});

beforeEach(async () => {
  jest.clearAllMocks();
  resetDiscoveryCache();
  await SecureStore.deleteItemAsync(`tatva.community.following.${baseMe.id}`);
  mock.segment = undefined;
  mock.on = [FOLLOWS, QUESTIONS];
  mock.signedIn = true;
  serve({});
});

describe('the segments', () => {
  it('off: exactly today, whatever the link asks for, and no new route is read', async () => {
    mock.on = [QUESTIONS, PUBLIC];
    mock.segment = 'questions';
    await show();
    expect(screen.getAllByRole('tab').map((t) => t.props.accessibilityLabel as string)).toEqual([
      'Professionals, 1 of 2',
      'Projects, 2 of 2',
    ]);
    expect(screen.getByText('Discover list')).toBeTruthy();
    expect(paths().filter((p) => /community|questions|follows/.test(p))).toEqual([]);
  });

  it('on: Homes first; My questions only with its own switch', async () => {
    await show();
    expect(screen.getAllByRole('tab').map((t) => t.props.accessibilityLabel as string)).toEqual([
      'Homes, 1 of 3',
      'Following, 2 of 3',
      'My questions, 3 of 3',
    ]);
    screen.unmount();
    mock.on = [FOLLOWS];
    await show();
    expect(screen.getAllByRole('tab')).toHaveLength(2);
    expect(tabSegment('questions', {})).toBe('professionals');
  });

  it("the app's own links to professional discovery still open the Discover list", async () => {
    mock.segment = 'professionals';
    await show();
    expect(screen.getByText('Discover list')).toBeTruthy();
    expect(screen.getAllByRole('tab')).toHaveLength(3);
  });
});

describe('Homes', () => {
  it('lists stories, opens one, and filters by room on the server', async () => {
    serve({ '/community/homes': page([story(9), story(8)]) });
    await show();
    const cards = screen.getAllByTestId('home-story');
    expect(cards).toHaveLength(2);
    expect(cards[0]!.props.accessibilityLabel).toBe(
      'Home 9, Kitchen · Sector 56, Gurugram · 3 photos, by Oakline Test',
    );
    fireEvent.press(cards[0]!);
    expect(mockPush).toHaveBeenCalledWith(`/professionals/oakline-test/work/${id(9)}`);
    await press('Room');
    await press('Kitchen');
    expect(paths()).toContain('/community/homes?room=kitchen');
    expect(screen.getByLabelText('Room: Kitchen')).toBeTruthy();
  });

  it('says so when no home matches, and clears the filters', async () => {
    serve({ '/community/homes?room': page([]), '/community/homes': page([story(9)]) });
    await show();
    await press('Room');
    await press('Pooja room');
    expect(screen.getByText('No homes match')).toBeTruthy();
    await press('Clear filters');
    expect(screen.getAllByTestId('home-story')).toHaveLength(1);
  });

  it('shows more pages without repeating a home', async () => {
    serve({
      '/community/homes?cursor=next': page([story(8), story(7)]),
      '/community/homes': page([story(9), story(8)], 'next'),
    });
    await show();
    await press('Show more');
    expect(screen.getAllByTestId('home-story')).toHaveLength(3);
    expect(screen.queryByLabelText('Show more')).toBeNull();
  });

  it('offers a retry when it fails', async () => {
    serve({ '/community/homes': new Error('down') });
    await show();
    expect(screen.getByText("Homes didn't load")).toBeTruthy();
    serve({ '/community/homes': page([story(9)]) });
    await press('Try again');
    expect(screen.getAllByTestId('home-story')).toHaveLength(1);
  });

  it('offline: read only, the filters wait', async () => {
    serve({ '/community/homes': page([story(9)], 'next') });
    await show();
    act(() => emitConnection(false, false));
    expect(screen.getAllByTestId('home-story')).toHaveLength(1);
    expect(screen.getByLabelText('Room').props.accessibilityState).toMatchObject({
      disabled: true,
    });
    expect(screen.getByLabelText('Show more').props.accessibilityState).toMatchObject({
      disabled: true,
    });
    act(() => emitConnection(true, true));
  });
});

describe('Following', () => {
  beforeEach(() => {
    mock.segment = 'following';
  });

  it('a guest is asked to sign in, and nothing private is read', async () => {
    mock.signedIn = false;
    await show();
    expect(screen.getByText('Sign in to follow professionals')).toBeTruthy();
    expect(paths()).not.toContain('/community/following');
  });

  it('nothing is New on the first visit; the next visit marks only what came since', async () => {
    serve({ '/community/following': following({ data: [story(8)], professionals: [PRO] }) });
    await show();
    expect(screen.queryByTestId('home-story-new')).toBeNull();
    screen.unmount();
    resetDiscoveryCache();
    serve({
      '/community/following': following({ data: [story(9), story(8)], professionals: [PRO] }),
    });
    await show();
    expect(screen.getAllByTestId('home-story-new')).toHaveLength(1);
    expect(screen.getAllByTestId('home-story')[0]!.props.accessibilityLabel).toMatch(
      /^New, Home 9/,
    );
  });

  it('reads the list again after a report, so a reported home leaves (PT-10 FR-3)', async () => {
    mock.segment = 'following';
    mock.signedIn = true;
    mock.on = [FOLLOWS];
    serve({ '/community/following': following({ data: [story(8)], professionals: [PRO] }) });
    await show();
    const reads = () => paths().filter((p) => p === '/community/following').length;
    const before = reads();
    await act(async () => {
      await reportTarget(
        { target_type: 'portfolio_project', target_id: id(51), reason: 'spam' },
        's',
      );
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(reads()).toBe(before + 1);
  });

  it('empty: suggests professionals to follow, and no boards row', async () => {
    const card = (n: number) => ({
      ...PRO,
      id: id(n),
      slug: `pro-${n}`,
      display_name: `Pro ${n}`,
      primary_category: { id: id(80), slug: 'interior', name: 'Interior designer' },
    });
    serve({
      '/community/following': following(),
      '/professionals': { data: [51, 52, 53, 54].map(card), next_cursor: null },
      '/follows/professional/': { kind: 'professional', id: id(51), following: true },
    });
    await show();
    expect(screen.getByText('Follow a professional to see their new projects here.')).toBeTruthy();
    expect(screen.getAllByTestId('follow-button')).toHaveLength(3);
    expect(screen.queryByText('Boards you follow')).toBeNull();
    const before = paths().filter((p) => p === '/community/following').length;
    await press('Follow Pro 51');
    expect(mockRequest).toHaveBeenCalledWith(
      `/follows/professional/${id(51)}`,
      expect.objectContaining({ method: 'PUT' }),
    );
    // A new follow reads the list again.
    expect(paths().filter((p) => p === '/community/following').length).toBe(before + 1);
  });

  it('shows followed boards only when the server returns any, and never a count', async () => {
    serve({
      '/community/following': following({
        professionals: [PRO],
        boards: [
          {
            id: id(60),
            title: 'Warm kitchens',
            display_name: 'Asha',
            published_at: '2026-12-01T00:00:00.000Z',
          },
        ],
      }),
    });
    await show();
    expect(screen.getByText('Boards you follow')).toBeTruthy();
    expect(screen.getByText('Warm kitchens')).toBeTruthy();
    expect(screen.queryByText(/follower/i)).toBeNull();
  });

  it('someone who follows only a board sees it, not "Nothing here yet", and stops in one tap', async () => {
    const board = {
      id: id(60),
      title: 'Warm kitchens',
      display_name: 'Asha',
      published_at: '2026-12-01T00:00:00.000Z',
    };
    serve({
      '/community/following': following({ boards: [board] }),
      '/professionals': { data: [], next_cursor: null },
      '/follows/board/': undefined,
    });
    await show();
    expect(screen.queryByText('Nothing here yet')).toBeNull();
    await press('Following Warm kitchens. Tap to stop');
    expect(mockRequest).toHaveBeenCalledWith(
      `/follows/board/${id(60)}`,
      expect.objectContaining({ method: 'DELETE' }),
    );
  });
});

describe('My questions', () => {
  beforeEach(() => {
    mock.segment = 'questions';
    mock.on = [FOLLOWS, QUESTIONS, 'mvx_consultation'];
  });

  it('says where each question stands, and offers a consultation where the server does', async () => {
    serve({
      '/me/questions': page([
        mine(1),
        mine(2, { status: 'answered', answer: 'Merino, matt finish.' }),
        mine(3, { status: 'declined', decline_reason: 'cannot_share', offer_consultation: true }),
        mine(4, { status: 'expired', offer_consultation: false }),
        mine(5, { status: 'answered', answer_held: true }),
        mine(6, { question_held: true }),
      ]),
    });
    await show();
    for (const s of ['Waiting', 'Answered', 'Declined', 'Expired'])
      expect(screen.getAllByText(s).length).toBeGreaterThan(0);
    expect(screen.getByText('Merino, matt finish.')).toBeTruthy();
    expect(
      screen.getByText('They did not answer. This is a detail they cannot share.'),
    ).toBeTruthy();
    expect(
      screen.getByText('The answer is hidden while our team reviews a report about it.'),
    ).toBeTruthy();
    expect(
      screen.getByText('Your question is hidden while our team reviews a report about it.'),
    ).toBeTruthy();
    expect(screen.queryByText(/to everyone/)).toBeNull();
    expect(screen.getAllByLabelText('Request a consultation')).toHaveLength(1);
    await press('Request a consultation');
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/messages/consultation/[slug]',
      params: { slug: 'oakline-test' },
    });
  });

  it('an empty list leads back to Homes', async () => {
    await show();
    await press('See homes');
    expect(mockSetParams).toHaveBeenCalledWith({ segment: 'homes' });
  });

  it('a failed read offers a retry', async () => {
    serve({ '/me/questions': new ApiError('INTERNAL_ERROR', 500, 'r') });
    await show();
    expect(screen.getByText("Your questions didn't load")).toBeTruthy();
    serve({ '/me/questions': page([mine(1)]) });
    await press('Try again');
    expect(screen.getAllByTestId('question-card')).toHaveLength(1);
  });
});
