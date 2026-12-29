import { act, fireEvent, screen } from '@testing-library/react-native';
import type { Me } from '@tatva/contracts';
import { router } from 'expo-router';
import type * as ApiModule from '@/lib/api';
import { resetAppFlags } from '@/lib/boards';
import { MyBoards } from '../boards/MyBoards';
import { flush, isDisabled, wrap } from '../project-record/testing';

/** UX-06 part 2: from the member's boards to a home project. TEST FIXTURES only. */
type Opts = { method?: string; body?: unknown; idempotencyKey?: string };
const mockRequest = jest.fn<Promise<unknown>, [string, Opts?]>();
jest.mock('@/lib/api', () => {
  const actual = jest.requireActual<typeof ApiModule>('@/lib/api');
  return { ...actual, api: { request: (path: string, o?: Opts) => mockRequest(path, o) } };
});
const { ApiError } = jest.requireActual<typeof ApiModule>('@/lib/api');
jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual<{ useEffect: (f: () => void, d: unknown[]) => void }>(
    'react',
  );
  return {
    router: { push: jest.fn(), replace: jest.fn(), setParams: jest.fn() },
    useLocalSearchParams: () => ({}),
    useFocusEffect: (cb: () => void) => useEffect(cb, [cb]),
  };
});
jest.mock('expo-file-system', () => ({
  Paths: { cache: {} },
  File: class {
    exists = false;
    create() {}
    write() {}
    delete() {}
    text() {
      return Promise.resolve('');
    }
  },
}));
let mockOn: string[] = [];
jest.mock('@/lib/features', () => ({
  ...jest.requireActual<object>('@/lib/features'),
  useFeatures: () => Object.fromEntries(mockOn.map((id) => [id, { state: 'on', missing: [] }])),
}));
const mockAuth = {
  state: {
    kind: 'signed_in',
    me: { active_role: 'homeowner', status: 'active', suspension: null } as Me,
  },
};
jest.mock('@/lib/auth', () => ({ useAuth: () => mockAuth }));

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const [A, B, P] = [uuid(1), uuid(2), uuid(3)];
const T = '2026-12-22T10:00:00.000Z';
const board = (id: string, name: string, item_count: number) => ({
  id,
  name,
  room_type: null,
  cover: null,
  cover_kind: 'empty',
  cover_swatches: [],
  thumbs: [],
  item_count,
  tag: null,
  last_edited_at: T,
});
const project = (role = 'owner') => ({ id: P, name: 'Our flat', role, invite_id: null });
const linked = (boardId: string) => ({ id: uuid(9), project_id: P, ref_id: boardId });

let boards: object[] = [];
let projects: object[] = [];
let assets: object[] = [];
let convert: (o?: Opts) => unknown;
beforeEach(() => {
  resetAppFlags();
  mockOn = ['boards', 'project_spine', 'smc_journey'];
  boards = [board(A, 'Bedroom', 3), board(B, 'Kitchen', 2)];
  projects = [];
  assets = [];
  convert = () => ({ project_id: P, linked: 2, skipped: 0 });
  jest.mocked(router.push).mockClear();
  mockRequest.mockReset().mockImplementation((path, o) =>
    Promise.resolve().then(() => {
      const key = `${o?.method ?? 'GET'} ${path.split('?')[0]}`;
      if (key === 'GET /boards') return { data: boards, next_cursor: null };
      if (key === 'GET /me/projects') return { data: projects };
      if (key === 'GET /me/library') return { data: assets, next_cursor: null };
      if (key === 'POST /home-projects/from-boards') return convert(o);
      if (key.startsWith('DELETE /home-projects/')) return undefined;
      throw new Error(`unexpected ${key}`);
    }),
  );
});
// eslint-disable-next-line @typescript-eslint/no-require-imports
const netinfo = () => require('@react-native-community/netinfo') as { __emit: (s: object) => void };
const net = (up: boolean) =>
  act(() => netinfo().__emit({ isConnected: up, isInternetReachable: up }));
const open = async () => {
  wrap(<MyBoards />);
  net(true);
  await flush();
};
const press = async (what: Parameters<typeof fireEvent.press>[0]) => {
  fireEvent.press(what);
  await flush();
};
const sent = () =>
  mockRequest.mock.calls.filter(([p]) => p === '/home-projects/from-boards').map(([, o]) => o!);

describe('the header card', () => {
  it('boards the server filed under My designs still count as loose', async () => {
    projects = [{ ...project(), name: 'My designs' }];
    const filed = (n: number, id: string, linked_by: string) => ({
      ...linked(id),
      id: uuid(n),
      provenance: { origin: 'board', linked_by },
    });
    assets = [filed(8, A, 'backfill'), filed(9, B, 'member')];
    await open();
    // Offered as a first project; only the board they put there themselves says where it is.
    expect(screen.getByText('Turn these into a project')).toBeTruthy();
    expect(screen.getAllByText(/In project: My designs/)).toHaveLength(1);
  });

  it('appears at five saves and not before', async () => {
    boards = [board(A, 'Bedroom', 3), board(B, 'Kitchen', 1)];
    await open();
    expect(screen.getByLabelText(/^Kitchen, /)).toBeTruthy();
    expect(screen.queryByTestId('saved-convert')).toBeNull();
    screen.unmount();
    boards = [board(A, 'Bedroom', 3), board(B, 'Kitchen', 2)];
    await open();
    expect(screen.getByText('Turn these into a project')).toBeTruthy();
  });

  it('says "Add to project" for a member with a project, and goes once every board is in one', async () => {
    projects = [project()];
    assets = [linked(A)];
    await open();
    expect(screen.getByText('Add to project')).toBeTruthy();
    expect(screen.getByText('1 board not in a project yet.')).toBeTruthy();
    screen.unmount();
    assets = [linked(A), { ...linked(B), id: uuid(10) }];
    await open();
    expect(screen.queryByTestId('saved-convert')).toBeNull();
  });

  it.each(['smc_journey', 'project_spine'])('draws and reads nothing with %s off', async (flag) => {
    projects = [project()];
    assets = [linked(A)];
    mockOn = mockOn.filter((f) => f !== flag);
    await open();
    expect(screen.getByLabelText(/^Kitchen, /)).toBeTruthy();
    expect(screen.queryByTestId('saved-convert')).toBeNull();
    expect(screen.queryByText(/In project/)).toBeNull();
    expect(mockRequest.mock.calls.some(([p]) => p.startsWith('/me/'))).toBe(false);
    await press(screen.getByLabelText('More actions, Bedroom'));
    expect(screen.queryByText('Add to project')).toBeNull();
    expect(screen.queryByText(/Unlink/)).toBeNull();
  });

  it('is blocked offline with the reason', async () => {
    await open();
    net(false);
    await flush();
    expect(isDisabled(screen.getByTestId('saved-convert'))).toBe(true);
    expect(screen.getByText(/Connect to add boards to a project/)).toBeTruthy();
  });
});

describe('making a project', () => {
  it('links every board under the default name and opens the project', async () => {
    await open();
    await press(screen.getByTestId('saved-convert'));
    expect(screen.getByText('Make a project from your saves')).toBeTruthy();
    await press(screen.getByTestId('convert-create'));
    expect(sent()).toHaveLength(1);
    expect(sent()[0]).toMatchObject({
      method: 'POST',
      body: { board_ids: [A, B], name: 'My home' },
      idempotencyKey: expect.any(String) as string,
    });
    expect(screen.getByText('Project created with 2 boards')).toBeTruthy();
    expect(router.push).toHaveBeenCalledWith(`/home-projects/${P}`);
  });

  it('retries with the same key, and takes a new key when the choice changes', async () => {
    convert = () => {
      throw new Error('network');
    };
    await open();
    await press(screen.getByTestId('saved-convert'));
    await press(screen.getByTestId('convert-create'));
    expect(screen.getByText('That did not work. Try again.')).toBeTruthy();
    await press(screen.getByTestId('convert-create'));
    await press(screen.getByLabelText('Kitchen, 2 items'));
    await press(screen.getByTestId('convert-create'));
    const [one, two, three] = sent();
    expect(two!.idempotencyKey).toBe(one!.idempotencyKey);
    expect(three!.idempotencyKey).not.toBe(one!.idempotencyKey);
    expect(three!.body).toMatchObject({ board_ids: [A] });
    expect(router.push).not.toHaveBeenCalled();
  });

  it('needs a board, and says when no more projects are allowed', async () => {
    convert = () => {
      throw new ApiError('DESIGN_LIMIT_REACHED', 409, 'r', { limit: 20 });
    };
    await open();
    await press(screen.getByTestId('saved-convert'));
    await press(screen.getByTestId('convert-create'));
    expect(screen.getByText(/You have 20 home projects/)).toBeTruthy();
    await press(screen.getByLabelText('Bedroom, 3 items'));
    await press(screen.getByLabelText('Kitchen, 2 items'));
    expect(isDisabled(screen.getByTestId('convert-create'))).toBe(true);
  });

  it('chooses at most twenty boards', async () => {
    boards = Array.from({ length: 21 }, (_, i) => board(uuid(100 + i), `Board ${i}`, 1));
    await open();
    await press(screen.getByTestId('saved-convert'));
    expect(isDisabled(screen.getByLabelText('Board 20, 1 item'))).toBe(true);
    await press(screen.getByTestId('convert-create'));
    expect((sent()[0]!.body as { board_ids: string[] }).board_ids).toHaveLength(20);
  });
});

describe('a board and its project', () => {
  beforeEach(() => {
    projects = [project()];
    assets = [linked(A)];
  });

  it('shows the chip as part of the card name', async () => {
    await open();
    expect(screen.getByText('In project: Our flat')).toBeTruthy();
    expect(screen.getByLabelText(/^Bedroom, 3 items, .*, In project: Our flat$/)).toBeTruthy();
  });

  it('says a board added twice is already there', async () => {
    convert = () => ({ project_id: P, linked: 0, skipped: 1 });
    await open();
    await press(screen.getByLabelText('More actions, Bedroom'));
    await press(screen.getAllByText('Add to project').at(-1)!);
    // Who sees what is said on the sheet, before the tap that links the board.
    expect(screen.getByText(/People on the project see each board’s name and cover/)).toBeTruthy();
    await press(screen.getByTestId(`convert-project-${P}`));
    expect(sent()[0]!.body).toEqual({ board_ids: [A], project_id: P });
    expect(screen.getByText('Already in this project')).toBeTruthy();
    expect(router.push).not.toHaveBeenCalled();
  });

  it('unlinks from the board menu and keeps the board', async () => {
    await open();
    await press(screen.getByLabelText('More actions, Bedroom'));
    assets = [];
    await press(screen.getByText('Unlink from Our flat'));
    expect(mockRequest).toHaveBeenCalledWith(
      `/home-projects/${P}/assets/${uuid(9)}`,
      expect.objectContaining({ method: 'DELETE' }),
    );
    expect(screen.queryByText('In project: Our flat')).toBeNull();
    expect(screen.getByLabelText(/^Bedroom, /)).toBeTruthy();
  });

  it('offers no unlink to someone who may only view the project', async () => {
    projects = [project('viewer')];
    await open();
    expect(screen.getByText('In project: Our flat')).toBeTruthy();
    await press(screen.getByLabelText('More actions, Bedroom'));
    expect(screen.queryByText(/Unlink/)).toBeNull();
  });
});
