import { act, fireEvent, screen } from '@testing-library/react-native';
import type * as ApiModule from '@/lib/api';
import { forgetBoardPeople } from '@/lib/board-people';
import { ToastProvider } from '../Overlays';
import { wrap } from '../canvas/test-utils';
import { BoardPeople, PEOPLE } from './BoardPeople';

type RequestOpts = { method?: string; body?: unknown };
const mockRequest = jest.fn<Promise<unknown>, [string, RequestOpts?]>();
jest.mock('@/lib/api', () => {
  const actual = jest.requireActual<typeof ApiModule>('@/lib/api');
  return {
    ...actual,
    api: { request: (path: string, opts?: RequestOpts) => mockRequest(path, opts) },
  };
});

const mockShare = jest.fn((_title: string, _url: string) => Promise.resolve(true));
const mockPublicUrl = jest.fn<string | null, [string]>();
jest.mock('@/lib/share', () => ({
  shareLink: (title: string, url: string) => mockShare(title, url),
  publicUrl: (path: string) => mockPublicUrl(path),
}));

jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));

const uuid = (n: number) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;
const BOARD = uuid(1);
const OWNER = { user_id: uuid(2), name: 'Asha Iyer', role: 'owner', status: 'active' };
const RAVI = { user_id: uuid(3), name: 'Ravi Iyer', role: 'editor', status: 'active' };
const members = (viewer: string, list: object[]) => ({
  board_id: BOARD,
  viewer_role: viewer,
  members: list.map((m) => ({ is_professional: false, ...m })),
});
const flush = async () => {
  await act(async () => {
    for (let i = 0; i < 20; i += 1) await Promise.resolve();
  });
};
const show = async () => {
  wrap(
    <ToastProvider>
      <BoardPeople boardId={BOARD} offline={false} />
    </ToastProvider>,
  );
  await flush();
};

beforeEach(() => {
  mockRequest.mockReset();
  forgetBoardPeople();
});

describe('BoardPeople (PT-05)', () => {
  it('the owner sees each person with the role in words and invites family by phone', async () => {
    mockRequest.mockImplementation((path, opts) =>
      Promise.resolve(
        opts?.method === 'POST' ? { status: 'sent' } : members('owner', [OWNER, RAVI]),
      ),
    );
    await show();
    expect(screen.getByLabelText('Asha Iyer, Owner')).toBeTruthy();
    expect(screen.getByLabelText('Ravi Iyer, Can edit')).toBeTruthy();
    fireEvent.changeText(screen.getByTestId('board-people-phone'), '98765 43210');
    fireEvent.press(screen.getByTestId('board-people-role-viewer'));
    fireEvent.press(screen.getByTestId('board-people-invite'));
    await flush();
    expect(mockRequest).toHaveBeenCalledWith(
      `/boards/${BOARD}/members`,
      expect.objectContaining({ method: 'POST', body: { phone: '98765 43210', role: 'viewer' } }),
    );
    expect(
      screen.getByText('Invitation sent. They will see it when they open Tatva.'),
    ).toBeTruthy();
  });

  it('offers Can comment to family and to a designer, and says who has it', async () => {
    mockRequest.mockImplementation((_path, opts) =>
      Promise.resolve(
        opts?.method === 'POST'
          ? { status: 'sent' }
          : members('owner', [OWNER, { ...RAVI, role: 'commenter', is_professional: true }]),
      ),
    );
    await show();
    expect(screen.getByLabelText('Ravi Iyer, Can comment, Professional')).toBeTruthy();
    fireEvent.changeText(screen.getByTestId('board-people-phone'), '98765 43210');
    fireEvent.press(screen.getByTestId('board-people-role-commenter'));
    fireEvent.press(screen.getByTestId('board-people-invite'));
    await flush();
    expect(mockRequest).toHaveBeenCalledWith(
      `/boards/${BOARD}/members`,
      expect.objectContaining({
        method: 'POST',
        body: { phone: '98765 43210', role: 'commenter' },
      }),
    );
  });

  it('people and who can see it arrive together, asked for at once; opened from its board, at once', async () => {
    let privacy!: (v: unknown) => void;
    mockRequest.mockImplementation((path) =>
      path.endsWith('/privacy')
        ? new Promise((r) => (privacy = r))
        : Promise.resolve(members('owner', [OWNER, RAVI])),
    );
    await show();
    expect(mockRequest.mock.calls.map(([p]) => p).sort()).toEqual([
      `/boards/${BOARD}/members`,
      `/boards/${BOARD}/privacy`,
    ]);
    expect(screen.getByTestId('board-people-loading')).toBeTruthy();
    privacy({ board_id: BOARD, privacy: 'private', link_expires_at: null });
    await flush();
    expect(screen.getByTestId('board-people-phone')).toBeTruthy();
    expect(screen.queryByTestId('board-privacy-loading')).toBeNull();
    screen.unmount();
    // Again, as from the board page that has just read both: whole before any answer.
    mockRequest.mockReturnValue(new Promise(() => undefined));
    wrap(
      <ToastProvider>
        <BoardPeople boardId={BOARD} offline={false} />
      </ToastProvider>,
    );
    expect(screen.getByLabelText('Ravi Iyer, Can edit')).toBeTruthy();
    expect(screen.getByTestId('board-privacy-private')).toBeTruthy();
  });

  it('a collaborator sees the people but cannot invite, change or remove', async () => {
    mockRequest.mockResolvedValue(members('viewer', [OWNER, RAVI]));
    await show();
    expect(screen.getByLabelText('Ravi Iyer, Can edit')).toBeTruthy();
    expect(screen.queryByTestId('board-people-invite')).toBeNull();
    expect(screen.queryByText('Remove Ravi Iyer')).toBeNull();
  });

  it('the owner is asked before a person is removed', async () => {
    mockRequest.mockImplementation((_path, opts) =>
      Promise.resolve(opts?.method === 'DELETE' ? undefined : members('owner', [OWNER, RAVI])),
    );
    await show();
    const deletes = () => mockRequest.mock.calls.filter(([, o]) => o?.method === 'DELETE');
    fireEvent.press(screen.getByText('Remove Ravi Iyer'));
    expect(screen.getByText(PEOPLE.removeTitle('Ravi Iyer'))).toBeOnTheScreen();
    fireEvent.press(screen.getByText('Cancel'));
    await flush();
    expect(deletes()).toHaveLength(0);
    fireEvent.press(screen.getByText('Remove Ravi Iyer'));
    fireEvent.press(screen.getAllByText('Remove Ravi Iyer').at(-1)!);
    await flush();
    expect(deletes()).toHaveLength(1);
    expect(mockRequest).toHaveBeenCalledWith(
      `/boards/${BOARD}/members/${RAVI.user_id}`,
      expect.objectContaining({ method: 'DELETE' }),
    );
  });
});

describe('BoardPeople part 2 (PT-05)', () => {
  it('adds a designer from the conversations as a commenter or editor', async () => {
    mockRequest.mockImplementation((_path, opts) =>
      Promise.resolve(opts?.method === 'POST' ? { status: 'sent' } : members('owner', [OWNER])),
    );
    wrap(
      <ToastProvider>
        <BoardPeople
          boardId={BOARD}
          offline={false}
          designers={[{ professionalId: uuid(9), name: 'Studio Kiran' }]}
        />
      </ToastProvider>,
    );
    await flush();
    fireEvent.press(screen.getByTestId(`board-people-designer-${uuid(9)}`));
    fireEvent.press(screen.getByTestId('board-people-designer-role-editor'));
    fireEvent.press(screen.getByTestId('board-people-add-designer'));
    await flush();
    expect(mockRequest).toHaveBeenCalledWith(
      `/boards/${BOARD}/members`,
      expect.objectContaining({ body: { professional_id: uuid(9), role: 'editor' } }),
    );
  });

  it('with no conversations it says how to add a designer', async () => {
    mockRequest.mockResolvedValue(members('owner', [OWNER]));
    await show();
    expect(
      screen.getByText('Start a conversation with a professional first, then add them here.'),
    ).toBeTruthy();
    expect(screen.queryByTestId('board-people-add-designer')).toBeNull();
  });

  it.each([
    ['https://web.test/shared/board/tok-1', 'https://web.test/shared/board/tok-1'],
    [null, 'tatva://boards/join/tok-1'],
  ])('shares the link as a web address, or the app one without it (%s)', async (web, sent) => {
    mockShare.mockClear();
    mockPublicUrl.mockReturnValue(web);
    mockRequest.mockImplementation((path, opts) =>
      Promise.resolve(
        opts?.method === 'POST' && path.endsWith('invite-link')
          ? { token: 'tok-1', expires_at: '2027-01-01T00:00:00Z' }
          : members('owner', [OWNER]),
      ),
    );
    await show();
    fireEvent.press(screen.getByTestId('board-people-link'));
    await flush();
    expect(mockPublicUrl).toHaveBeenCalledWith('/shared/board/tok-1');
    expect(mockShare).toHaveBeenCalledWith(expect.any(String), sent);
  });
});

describe('BoardPeople while it loads and offline (PT-05)', () => {
  const draw = async (offline: boolean) => {
    wrap(
      <ToastProvider>
        <BoardPeople
          boardId={BOARD}
          offline={offline}
          designers={[{ professionalId: uuid(9), name: 'Studio Kiran' }]}
        />
      </ToastProvider>,
    );
    await flush();
  };

  it('holds its place under its own heading', async () => {
    mockRequest.mockImplementation(() => new Promise(() => undefined));
    await draw(false);
    expect(screen.getByText(PEOPLE.title)).toBeTruthy();
    expect(screen.getByTestId('board-people-loading')).toBeTruthy();
  });

  it('offline, every choice of role, person and privacy is off, with the reason', async () => {
    mockRequest.mockImplementation((path) =>
      Promise.resolve(
        path.endsWith('/privacy')
          ? { board_id: BOARD, privacy: 'private', link_expires_at: null }
          : members('owner', [OWNER, RAVI]),
      ),
    );
    await draw(true);
    for (const id of [
      'board-people-role-viewer',
      `board-people-designer-${uuid(9)}`,
      'board-people-designer-role-editor',
      'board-privacy-link',
    ])
      expect(screen.getByTestId(id)).toBeDisabled();
    for (const chip of screen.getAllByRole('button', { name: PEOPLE.role.editor }))
      expect(chip).toBeDisabled();
    expect(screen.getAllByText(PEOPLE.offline).length).toBeGreaterThan(0);
  });
});
