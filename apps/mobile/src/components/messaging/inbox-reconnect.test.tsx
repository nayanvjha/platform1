import { act, render, screen } from '@testing-library/react-native';
import { InboxScreen } from './InboxScreen';

const net = jest.requireMock<{ __emit: (s: object) => void }>('@react-native-community/netinfo');
jest.mock('expo-router', () => ({
  router: { push: jest.fn() },
  useLocalSearchParams: () => ({}),
}));
jest.mock('@/lib/auth', () => ({
  useAuth: () => ({
    state: { kind: 'signed_in', me: { id: 'u-1', active_role: 'homeowner' } },
  }),
}));
jest.mock('@/lib/nav-v3', () => ({ discoverHref: () => '/', useNavV3: () => false }));
jest.mock('@/lib/professional', () => ({ useProfessional: () => ({ pro: null }) }));
jest.mock('../AccountAvatar', () => ({ useRootBar: () => ({}) }));
jest.mock('../nav/InboxSegments', () => ({ InboxSegments: () => null }));

const mockRefresh = jest.fn();
let mockStatus: 'failed' | 'ready' = 'failed';
jest.mock('@/lib/inbox', () => ({
  markConversationRead: jest.fn(),
  useInbox: () => ({
    rows: [],
    status: mockStatus,
    refreshFailed: false,
    offline: mockStatus === 'failed',
    loadedAt: null,
    newTotal: null,
    hasMore: false,
    loadingMore: false,
    refreshing: false,
    refresh: mockRefresh,
    loadMore: jest.fn(),
  }),
}));

const connection = (on: boolean) =>
  act(() => net.__emit({ isConnected: on, isInternetReachable: on }));

describe('the inbox when the connection returns (QA-06 AC-6)', () => {
  beforeEach(() => mockRefresh.mockClear());

  it('reads the messages by itself after it was opened offline', () => {
    mockStatus = 'failed';
    render(<InboxScreen />);
    connection(false);
    expect(screen.getByText("You're offline")).toBeTruthy();
    expect(mockRefresh).not.toHaveBeenCalled();
    connection(true);
    expect(mockRefresh).toHaveBeenCalledTimes(1);
  });

  it('leaves an inbox that did load alone', () => {
    mockStatus = 'ready';
    render(<InboxScreen />);
    connection(false);
    connection(true);
    expect(mockRefresh).not.toHaveBeenCalled();
  });
});
