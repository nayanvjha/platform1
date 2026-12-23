import { act, fireEvent, screen } from '@testing-library/react-native';
import type * as ApiModule from '@/lib/api';
import { ToastProvider } from '../Overlays';
import { wrap } from '../canvas/test-utils';
import { BoardInvitationsScreen } from './BoardInvitationsScreen';

type RequestOpts = { method?: string; body?: unknown };
const mockRequest = jest.fn<Promise<unknown>, [string, RequestOpts?]>();
jest.mock('@/lib/api', () => {
  const actual = jest.requireActual<typeof ApiModule>('@/lib/api');
  return {
    ...actual,
    api: { request: (path: string, opts?: RequestOpts) => mockRequest(path, opts) },
  };
});
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => true },
  useNavigation: () => ({ addListener: () => () => undefined, dispatch: jest.fn() }),
  useFocusEffect: jest.fn(),
}));

jest.mock('@/lib/auth', () => ({
  useAuth: () => ({ state: { kind: 'signed_in', me: { id: 'me-1', name: 'Ravi Iyer' } } }),
}));

const BOARD = '00000000-0000-4000-8000-000000000001';
const flush = async () => {
  await act(async () => {
    for (let i = 0; i < 20; i += 1) await Promise.resolve();
  });
};

describe('BoardInvitationsScreen (PT-05)', () => {
  it('lists an invitation with the role in words and accepts it', async () => {
    let accepted = false;
    mockRequest.mockImplementation((path, opts) => {
      if (opts?.method === 'POST') {
        accepted = true;
        return Promise.resolve({ board_id: BOARD, viewer_role: 'editor', members: [] });
      }
      if (path === '/boards/invitations') {
        return Promise.resolve({
          data: accepted
            ? []
            : [
                {
                  board_id: BOARD,
                  board_name: 'Our flat',
                  owner_name: 'Asha Iyer',
                  role: 'editor',
                  invited_at: '2026-12-19T10:00:00.000Z',
                },
              ],
        });
      }
      return Promise.resolve({
        data: accepted
          ? [
              {
                board_id: BOARD,
                name: 'Our flat',
                owner_name: 'Asha Iyer',
                role: 'editor',
                item_count: 3,
              },
            ]
          : [],
      });
    });
    wrap(
      <ToastProvider>
        <BoardInvitationsScreen />
      </ToastProvider>,
    );
    await flush();
    expect(screen.getByText('From Asha Iyer. You can edit.')).toBeTruthy();
    fireEvent.press(screen.getByText('Accept'));
    await flush();
    expect(mockRequest).toHaveBeenCalledWith(
      `/boards/invitations/${BOARD}/accept`,
      expect.objectContaining({ method: 'POST' }),
    );
    expect(screen.getByTestId(`board-shared-${BOARD}`)).toBeTruthy();
  });

  it('declines an invitation without opening the board', async () => {
    let gone = false;
    mockRequest.mockImplementation((path, opts) => {
      if (opts?.method === 'DELETE') {
        gone = true;
        return Promise.resolve(undefined);
      }
      return Promise.resolve({
        data:
          path === '/boards/invitations' && !gone
            ? [
                {
                  board_id: BOARD,
                  board_name: 'Our flat',
                  owner_name: 'Asha Iyer',
                  role: 'viewer',
                  invited_at: '2026-12-19T10:00:00.000Z',
                },
              ]
            : [],
      });
    });
    wrap(
      <ToastProvider>
        <BoardInvitationsScreen />
      </ToastProvider>,
    );
    await flush();
    fireEvent.press(screen.getByLabelText('Decline Our flat'));
    await flush();
    expect(mockRequest).toHaveBeenCalledWith(
      `/boards/${BOARD}/members/me-1`,
      expect.objectContaining({ method: 'DELETE' }),
    );
    expect(screen.getByText('You declined Our flat.')).toBeTruthy();
    expect(screen.queryByText('Decline')).toBeNull();
  });

  it('says what the screen is for when there is nothing yet', async () => {
    mockRequest.mockResolvedValue({ data: [] });
    wrap(
      <ToastProvider>
        <BoardInvitationsScreen />
      </ToastProvider>,
    );
    await flush();
    expect(
      screen.getByText(
        'No invitations or shared boards yet. When family invites you to a board, it shows here.',
      ),
    ).toBeTruthy();
  });
});
