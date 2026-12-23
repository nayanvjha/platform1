import { act, fireEvent, screen } from '@testing-library/react-native';
import type * as ApiModule from '@/lib/api';
import { ApiError } from '@/lib/api';
import { ToastProvider } from '../Overlays';
import { wrap } from '../canvas/test-utils';
import { BoardPrivacyControl } from './BoardPrivacyControl';
import { MemberBoardScreen } from './MemberBoardScreen';
import { activityLine } from './member-board-copy';

type RequestOpts = { method?: string; body?: unknown };
const mockRequest = jest.fn<Promise<unknown>, [string, RequestOpts?]>();
jest.mock('@/lib/api', () => {
  const actual = jest.requireActual<typeof ApiModule>('@/lib/api');
  return {
    ...actual,
    api: { request: (path: string, opts?: RequestOpts) => mockRequest(path, opts) },
  };
});
const mockReplace = jest.fn();
jest.mock('expo-router', () => ({
  router: {
    push: jest.fn(),
    replace: (...a: unknown[]): void => {
      mockReplace(...a);
    },
    back: jest.fn(),
    canGoBack: () => true,
  },
  useNavigation: () => ({ addListener: () => () => undefined, dispatch: jest.fn() }),
  useFocusEffect: jest.fn(),
}));
jest.mock('@/lib/auth', () => ({
  useAuth: () => ({
    state: {
      kind: 'signed_in',
      me: { id: '00000000-0000-4000-8000-0000000000aa', name: 'Ravi Iyer' },
    },
  }),
}));

const uuid = (n: number) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;
const BOARD = uuid(1);
const flush = async () => {
  await act(async () => {
    for (let i = 0; i < 30; i += 1) await Promise.resolve();
  });
};
const note = (n: number, text: string) => ({
  id: uuid(100 + n),
  board_id: BOARD,
  kind: 'note',
  state: 'ok',
  sort_order: n,
  idea: null,
  note_text: text,
  swatch: null,
  snapshot: { placeholder_hash: null },
  created_at: '2026-12-19T10:00:00.000Z',
  is_sample: false,
});
const detail = {
  id: BOARD,
  name: 'Our flat',
  room_type: null,
  cover: null,
  cover_kind: 'empty',
  cover_swatches: [],
  thumbs: [],
  item_count: 2,
  tag: 'shared',
  last_edited_at: '2026-12-19T10:00:00.000Z',
  items: [note(1, 'Warm lamp'), note(2, 'Brass taps')],
  palette: [],
  shares: { count: 0 },
};
const members = (role: string) => ({
  board_id: BOARD,
  viewer_role: role,
  members: [
    {
      user_id: uuid(2),
      name: 'Asha Iyer',
      role: 'owner',
      status: 'active',
      is_professional: false,
    },
    { user_id: uuid(0xaa), name: 'Ravi Iyer', role, status: 'active', is_professional: false },
  ],
});
const route = (role: string, extra?: (p: string, o?: RequestOpts) => unknown) =>
  mockRequest.mockImplementation((path, opts) => {
    const custom = extra?.(path, opts);
    if (custom !== undefined) return Promise.resolve(custom);
    if (path.endsWith('/as-member')) return Promise.resolve(detail);
    if (path.endsWith('/added-by'))
      return Promise.resolve({
        board_id: BOARD,
        items: [{ item_id: uuid(101), name: 'Ravi Iyer', mine: true }],
      });
    if (path.endsWith('/members')) return Promise.resolve(members(role));
    if (path.endsWith('/activity'))
      return Promise.resolve({
        board_id: BOARD,
        data: [
          {
            id: uuid(300),
            kind: 'items_added',
            actor_name: 'Ravi Iyer',
            subject_name: null,
            role: null,
            count: 3,
            created_at: '2026-12-19T10:00:00.000Z',
          },
        ],
      });
    return Promise.resolve(undefined);
  });
const show = async () => {
  wrap(
    <ToastProvider>
      <MemberBoardScreen boardId={BOARD} />
    </ToastProvider>,
  );
  await flush();
};

beforeEach(() => {
  mockRequest.mockReset();
  mockReplace.mockReset();
});

describe('MemberBoardScreen (PT-05)', () => {
  it('an editor sees the items, the role in words and adds a note to the board', async () => {
    route('editor');
    await show();
    expect(screen.getAllByText('Our flat').length).toBeGreaterThan(0);
    expect(screen.getByText('Added by Ravi Iyer')).toBeTruthy();
    expect(screen.getByTestId('member-board-role').props.children).toContain(
      'You can add ideas and notes.',
    );
    expect(screen.getByTestId('member-board-add-note')).toBeTruthy();
    fireEvent.changeText(screen.getByTestId('member-board-note'), 'Matte black taps');
    fireEvent.press(screen.getByTestId('member-board-add-note'));
    await flush();
    expect(mockRequest).toHaveBeenCalledWith(
      `/boards/${BOARD}/member-items`,
      expect.objectContaining({
        method: 'POST',
        body: { kind: 'note', note_text: 'Matte black taps' },
      }),
    );
  });

  it('a viewer reads only: no way to add, and the page says so', async () => {
    route('viewer');
    await show();
    expect(screen.queryByTestId('member-board-add-note')).toBeNull();
    expect(screen.getByText('You can view this board')).toBeTruthy();
  });

  it('a commenter is told the truth: they can view; the owner has no Leave button', async () => {
    route('commenter');
    await show();
    expect(screen.getByTestId('member-board-role').props.children).toBe(
      "Asha Iyer's board. You can view this board.",
    );
    expect(screen.getByTestId('member-board-leave')).toBeTruthy();
    screen.unmount();
    route('owner');
    await show();
    expect(screen.queryByTestId('member-board-leave')).toBeNull();
    expect(screen.getByText('This is your board.')).toBeTruthy();
  });

  it('a removed member reads a neutral line with no board name', async () => {
    mockRequest.mockRejectedValue(new ApiError('BOARD_NOT_FOUND', 404, 'req-1'));
    await show();
    expect(screen.getByText('This board is no longer shared with you')).toBeTruthy();
    expect(screen.queryByText('Our flat')).toBeNull();
  });

  it('Recent lists what happened in words', async () => {
    route('viewer');
    await show();
    fireEvent.press(screen.getByTestId('member-board-tab-recent'));
    await flush();
    expect(screen.getByText('Ravi Iyer added 3 items')).toBeTruthy();
  });
});

describe('activityLine', () => {
  const base = {
    id: uuid(1),
    actor_name: 'Asha',
    subject_name: 'Ravi',
    role: null,
    count: null,
    created_at: '2026-12-19T10:00:00.000Z',
  } as const;
  it('names people only as members already see them', () => {
    expect(activityLine({ ...base, kind: 'member_invited' })).toBe('Asha invited Ravi');
    expect(activityLine({ ...base, kind: 'member_role_changed', role: 'viewer' })).toBe(
      'Asha changed Ravi to can view',
    );
    expect(activityLine({ ...base, kind: 'items_added', count: 1 })).toBe('Asha added an item');
    expect(activityLine({ ...base, kind: 'member_left', actor_name: null })).toBe('Someone left');
  });
});

describe('BoardPrivacyControl (PT-05)', () => {
  it('shows the board as private and answers "Publishing opens soon" for public', async () => {
    mockRequest.mockImplementation((path, opts) =>
      opts?.method === 'PUT' && (opts.body as { privacy: string }).privacy === 'public'
        ? Promise.reject(new ApiError('CANNOT_PUBLISH', 422, 'req-2'))
        : Promise.resolve({ board_id: BOARD, privacy: 'private', link_expires_at: null }),
    );
    wrap(
      <ToastProvider>
        <BoardPrivacyControl
          boardId={BOARD}
          offline={false}
          onShareLink={() => Promise.resolve()}
        />
      </ToastProvider>,
    );
    await flush();
    expect(screen.getByText('Only you.')).toBeTruthy();
    fireEvent.press(screen.getByTestId('board-privacy-public'));
    await flush();
    expect(screen.getByText('Publishing opens soon.', { exact: false })).toBeTruthy();
  });

  it('Invite only is saved with the words it means', async () => {
    mockRequest.mockImplementation((_p, opts) =>
      Promise.resolve({
        board_id: BOARD,
        privacy: opts?.method === 'PUT' ? 'collaborative' : 'private',
        link_expires_at: null,
      }),
    );
    wrap(
      <ToastProvider>
        <BoardPrivacyControl
          boardId={BOARD}
          offline={false}
          onShareLink={() => Promise.resolve()}
        />
      </ToastProvider>,
    );
    await flush();
    fireEvent.press(screen.getByTestId('board-privacy-collaborative'));
    await flush();
    expect(mockRequest).toHaveBeenCalledWith(
      `/boards/${BOARD}/privacy`,
      expect.objectContaining({ method: 'PUT', body: { privacy: 'collaborative' } }),
    );
  });
});
