import type * as ReactModule from 'react';
import { act, fireEvent, screen } from '@testing-library/react-native';
import { Alert } from 'react-native';
import type * as ApiModule from '@/lib/api';
import { ApiError } from '@/lib/api';
import { ToastProvider } from '../Overlays';
import { styleOf, wrap } from '../canvas/test-utils';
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
  useFocusEffect: (cb: () => void | (() => void)) =>
    jest.requireActual<typeof ReactModule>('react').useEffect(cb, [cb]),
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
      'You can add ideas, notes and comments.',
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

  it('a commenter is told they can view and comment; the owner has no Leave button', async () => {
    route('commenter');
    await show();
    expect(screen.getByTestId('member-board-role').props.children).toBe(
      "Asha Iyer's board. You can view and comment.",
    );
    expect(screen.queryByText('You can view this board')).toBeNull();
    expect(screen.queryByTestId('member-board-add-note')).toBeNull();
    expect(screen.getByTestId('member-board-leave')).toBeTruthy();
    screen.unmount();
    route('owner');
    await show();
    expect(screen.queryByTestId('member-board-leave')).toBeNull();
    expect(screen.getByText('This is your board.')).toBeTruthy();
  });

  const gone = (state: 'on' | 'off') =>
    mockRequest.mockImplementation((path) =>
      path.startsWith('/app/features')
        ? Promise.resolve({ flags: { mvx_board_collab: { state, missing: [] } } })
        : Promise.reject(new ApiError('BOARD_NOT_FOUND', 404, 'req-1')),
    );

  it('with shared boards switched off, says so and does not blame the owner', async () => {
    gone('off');
    await show();
    expect(screen.getByText('Shared boards are not available right now')).toBeTruthy();
    expect(screen.queryByText('This board is no longer shared with you')).toBeNull();
    fireEvent.press(screen.getByText('Back to boards'));
    expect(mockReplace).toHaveBeenCalledWith('/boards');
  });

  it('with shared boards on, a board that is gone is no longer shared', async () => {
    gone('on');
    await show();
    expect(screen.getByText('This board is no longer shared with you')).toBeTruthy();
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

describe('comments on a shared board (PT-05, "Can comment")', () => {
  const comment = (n: number, over: object = {}) => ({
    id: uuid(400 + n),
    item_id: null,
    on_item: false,
    author_name: 'Asha Iyer',
    mine: false,
    can_delete: false,
    body: `Words ${n}`,
    created_at: '2026-12-22T10:00:00.000Z',
    ...over,
  });
  const list = (can_comment: boolean, data: object[]) => ({
    board_id: BOARD,
    can_comment,
    data,
    next_before: null,
  });
  const open = async () => {
    fireEvent.press(screen.getByTestId('member-board-tab-comments'));
    await flush();
  };

  it('a viewer reads them and never sees a box, nor Comment on an item', async () => {
    route('viewer', (p) => (p.endsWith('/comments') ? list(false, [comment(1)]) : undefined));
    await show();
    expect(screen.queryByTestId(`member-board-comment-${uuid(101)}`)).toBeNull();
    await open();
    expect(screen.getByText('Words 1')).toBeTruthy();
    expect(screen.queryByTestId('board-comment-box')).toBeNull();
    expect(screen.queryByText('Delete comment')).toBeNull();
  });

  it('a commenter comments on one item; it shows at the top and the box is empty again', async () => {
    route('commenter', (p, o) => {
      if (!p.endsWith('/comments')) return undefined;
      return o?.method === 'POST'
        ? comment(2, {
            mine: true,
            can_delete: true,
            body: 'यह अच्छा है',
            item_id: uuid(101),
            on_item: true,
          })
        : list(true, []);
    });
    await show();
    // The wide side padding split "Comment" over two lines in half a screen at large text.
    expect(styleOf(screen.getByLabelText('Comment on Warm lamp')).paddingHorizontal).toBe(12);
    fireEvent.press(screen.getByLabelText('Comment on Warm lamp'));
    await flush();
    expect(screen.getByText('No comments yet. Yours can be the first.')).toBeTruthy();
    fireEvent.changeText(screen.getByLabelText('Your comment on Warm lamp'), ' यह अच्छा है ');
    fireEvent.press(screen.getByTestId('board-comment-send'));
    await flush();
    expect(mockRequest).toHaveBeenCalledWith(
      `/boards/${BOARD}/comments`,
      expect.objectContaining({
        method: 'POST',
        body: { body: 'यह अच्छा है', item_id: uuid(101) },
      }),
    );
    expect(screen.getByText('यह अच्छा है')).toBeTruthy();
    expect(screen.getByText('On Warm lamp')).toBeTruthy();
    expect(screen.getByLabelText('Say something about this board').props.value).toBe('');
  });

  it('refused words stay in the box with the reason; a failed list can be tried again', async () => {
    let up = false;
    mockRequest.mockImplementation((path, opts) => {
      if (path.endsWith('/comments')) {
        if (opts?.method === 'POST')
          return Promise.reject(new ApiError('BLOCKED_TEXT', 422, 'req-3'));
        return up ? Promise.resolve(list(true, [])) : Promise.reject(new Error('down'));
      }
      if (path.endsWith('/as-member')) return Promise.resolve(detail);
      if (path.endsWith('/members')) return Promise.resolve(members('commenter'));
      return Promise.resolve({ board_id: BOARD, items: [] });
    });
    await show();
    await open();
    up = true;
    fireEvent.press(screen.getByText('Try again'));
    await flush();
    fireEvent.changeText(screen.getByTestId('board-comment-box'), 'Some words');
    fireEvent.press(screen.getByTestId('board-comment-send'));
    await flush();
    expect(screen.getByText(/Take out the phone number or link/)).toBeTruthy();
    expect(screen.getByTestId('board-comment-box').props.value).toBe('Some words');
  });

  it('deleting asks first, then the comment goes', async () => {
    const asked = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    route('owner', (p) =>
      p.endsWith('/comments') ? list(true, [comment(1, { can_delete: true })]) : undefined,
    );
    await show();
    await open();
    fireEvent.press(screen.getByLabelText('Delete the comment by Asha Iyer'));
    expect(mockRequest).not.toHaveBeenCalledWith(
      `/boards/${BOARD}/comments/${uuid(401)}`,
      expect.anything(),
    );
    act(() => asked.mock.calls[0]![2]![1]!.onPress!());
    await flush();
    expect(mockRequest).toHaveBeenCalledWith(
      `/boards/${BOARD}/comments/${uuid(401)}`,
      expect.objectContaining({ method: 'DELETE' }),
    );
    expect(screen.queryByText('Words 1')).toBeNull();
    asked.mockRestore();
  });

  it("someone else's comment can be reported, with its writer blocked too; never one's own", async () => {
    route('commenter', (p) =>
      p.endsWith('/comments') ? list(true, [comment(1), comment(2, { mine: true })]) : undefined,
    );
    await show();
    await open();
    expect(screen.getAllByText('Report comment')).toHaveLength(1);
    fireEvent.press(screen.getByLabelText('Report the comment by Asha Iyer'));
    expect(screen.getByText('Report this comment')).toBeTruthy();
    fireEvent.press(screen.getByText('Spam'));
    fireEvent.press(screen.getByText('Also block Asha Iyer'));
    fireEvent.press(screen.getByText('Send report'));
    await flush();
    const sent = (path: string) =>
      mockRequest.mock.calls.find(([p]) => p === path)?.[1]?.body as Record<string, unknown>;
    expect(sent('/reports')).toMatchObject({
      target_type: 'board_comment',
      target_id: uuid(401),
      reason: 'spam',
    });
    expect(sent('/blocks')).toMatchObject({ board_comment_id: uuid(401) });
  });

  it('taken off the board meanwhile: the neutral line, no board name', async () => {
    mockRequest.mockImplementation((path) => {
      if (path.endsWith('/comments'))
        return Promise.reject(new ApiError('BOARD_NOT_FOUND', 404, 'req-4'));
      if (path.endsWith('/as-member')) return Promise.resolve(detail);
      if (path.endsWith('/members')) return Promise.resolve(members('commenter'));
      return Promise.resolve({ board_id: BOARD, items: [] });
    });
    await show();
    await open();
    expect(screen.getByText('This board is no longer shared with you')).toBeTruthy();
    expect(screen.queryByText('Our flat')).toBeNull();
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

  it('a note is "Your note" only to the person who wrote it', async () => {
    route('viewer');
    await show();
    // One is Ravi's; the other has no "added by", so it is the owner's.
    expect(screen.getByText('Added by Ravi Iyer')).toBeTruthy();
    expect(screen.getByText("Asha Iyer's note")).toBeTruthy();
    expect(screen.queryByText('Your note')).toBeNull();
    screen.unmount();
    route('owner');
    await show();
    expect(screen.getByText('Your note')).toBeTruthy();
    expect(screen.queryByText("Asha Iyer's note")).toBeNull();
  });
});

describe('while the shared board stays open', () => {
  const pass = (ms: number) => act(() => jest.advanceTimersByTimeAsync(ms));
  beforeEach(() => void jest.useFakeTimers());
  afterEach(() => void jest.useRealTimers());
  const open = async () => {
    wrap(
      <ToastProvider>
        <MemberBoardScreen boardId={BOARD} />
      </ToastProvider>,
    );
    await pass(0);
  };

  it('shows what someone else added, and keeps the page when a read fails', async () => {
    let more = false;
    let down = false;
    route('editor', (path) => {
      if (!path.endsWith('/as-member')) return undefined;
      if (down) return Promise.reject(new ApiError('UNEXPECTED_RESPONSE', 500, 'req-5'));
      return more ? { ...detail, items: [...detail.items, note(3, 'Oak shelf')] } : undefined;
    });
    await open();
    expect(screen.queryByText('Oak shelf')).toBeNull();
    more = true;
    await pass(21_000);
    expect(screen.getByText('Oak shelf')).toBeTruthy();
    down = true;
    await pass(21_000);
    expect(screen.getByText('Oak shelf')).toBeTruthy();
  });

  it('says so when the person is taken off the board', async () => {
    let off = false;
    route('editor', (path) =>
      off && path.endsWith('/as-member')
        ? Promise.reject(new ApiError('BOARD_NOT_FOUND', 404, 'req-6'))
        : undefined,
    );
    await open();
    off = true;
    await pass(21_000);
    expect(screen.queryByText('Our flat')).toBeNull();
    expect(screen.queryByText('Warm lamp')).toBeNull();
  });

  it('Comments: a deleted one goes and a new one shows, older ones already opened stay', async () => {
    const c = (n: number) => ({
      id: uuid(400 + n),
      item_id: null,
      on_item: false,
      author_name: 'Asha Iyer',
      mine: false,
      can_delete: false,
      body: `Words ${n}`,
      created_at: '2026-12-22T10:00:00.000Z',
    });
    const page = (data: object[], next_before: string | null) => ({
      board_id: BOARD,
      can_comment: true,
      data,
      next_before,
    });
    let newest = page([c(4), c(3), c(2)], '2026-12-22T10:00:00.000Z');
    route('commenter', (path) => {
      if (!path.includes('/comments')) return undefined;
      return path.includes('before=') ? page([c(1)], null) : newest;
    });
    await open();
    fireEvent.press(screen.getByTestId('member-board-tab-comments'));
    await pass(0);
    fireEvent.press(screen.getByLabelText('Show older comments'));
    await pass(0);
    expect(screen.getByText('Words 1')).toBeTruthy();
    newest = page([c(5), c(4), c(2)], '2026-12-22T10:00:00.000Z');
    await pass(21_000);
    expect(screen.getByText('Words 5')).toBeTruthy();
    expect(screen.queryByText('Words 3')).toBeNull();
    expect(screen.getByText('Words 1')).toBeTruthy();
    newest = page([], null);
    await pass(21_000);
    expect(screen.queryByText(/^Words /)).toBeNull();
  });
});
