import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import type { BoardCard, BoardDetail, BoardItem, IdeaDetail, Me } from '@tatva/contracts';
import type * as ReactModule from 'react';
import { Text as RNText } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { SaveSheet, type BoardOption } from '@/components/canvas/SaveSheet';
import { useSaveToBoard } from '@/components/canvas/SaveToBoard';
import { IdeaScreen } from '@/components/ideas/IdeaScreen';
import { ToastProvider } from '@/components/Overlays';
import type * as ApiModule from '@/lib/api';
import type * as SignInFlowModule from '@/lib/sign-in-flow';
import { nextFrame } from '@/lib/testing/frame';
import { resetAppFlags } from './boards';
import { resetDiscoveryCache } from './discovery';
import { refreshFeatures, resetFeatures } from './features';
import * as fromBoards from './from-boards';
import * as offlineCache from './offline-cache';
import { pendingSave } from './pending-save';

// Phase 9.2 (A2 plan section 11, T-F01 to T-F11 and T-G02): the C-04 save sheet as the
// tatva-canvas frames draw it, and the guest's Save on C-02. Each test is named after its frame.
// Tests live outside src/app so expo-router never treats them as routes.

type RequestOpts = { method?: string; body?: unknown; idempotencyKey?: string };
const mockRequest = jest.fn<Promise<unknown>, [string, RequestOpts?]>();
jest.mock('@/lib/api', () => {
  const actual = jest.requireActual<typeof ApiModule>('@/lib/api');
  return {
    ...actual,
    api: { request: (path: string, opts?: RequestOpts) => mockRequest(path, opts) },
  };
});

const mockPush = jest.fn<void, unknown[]>();
jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual<typeof ReactModule>('react');
  return {
    router: {
      push: (...a: unknown[]) => mockPush(...a),
      replace: jest.fn(),
      back: jest.fn(),
      canGoBack: () => true,
    },
    useLocalSearchParams: () => ({}),
    useFocusEffect: (cb: () => void | (() => void)) => useEffect(cb, [cb]),
    useNavigation: () => ({ addListener: () => () => undefined, dispatch: jest.fn() }),
  };
});

jest.mock('expo-file-system', () => ({
  Paths: { cache: {} },
  File: class {
    exists = false;
    create() {}
    write() {}
    text() {
      return Promise.resolve('');
    }
    delete() {}
  },
}));

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: jest.fn(() => ({ width: 390, height: 844, scale: 3, fontScale: 1 })),
}));

const uuid = (n: number) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;
const ME: Me = {
  id: uuid(1),
  name: 'Priya Malhotra',
  phone_last2: '42',
  email: null,
  email_verified: false,
  email_pending: false,
  locale: 'en-IN',
  roles: ['homeowner'],
  active_role: 'homeowner',
  status: 'active',
  push_quiet_hours: true,
  contact_warning_seen: false,
  consent: { required: false, reason: null, notice_ids: [] },
  onboarding: {
    name_done: true,
    role_done: true,
    homeowner_done: true,
    professional_step: null,
    professional_done: null,
  },
  suspension: null,
  deletion: null,
  professional: null,
  created_at: '2026-10-01T00:00:00.000Z',
};
type AuthState = { kind: 'signed_out' } | { kind: 'signed_in'; me: Me };
const mockAuth = { state: { kind: 'signed_in', me: ME } as AuthState, setMe: jest.fn() };
jest.mock('@/lib/auth', () => ({ useAuth: () => mockAuth }));
const mockStartGated = jest.fn<void, unknown[]>();
jest.mock('@/lib/sign-in-flow', () => ({
  homeFor: () => '/',
  useSignInFlow: () => ({ browsing: true }),
  signInFlow: { startGated: (...a: unknown[]) => mockStartGated(...a) },
}));

const { ApiError, NetworkError } = jest.requireActual<typeof ApiModule>('@/lib/api');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const netinfo = () => require('@react-native-community/netinfo') as { __emit: (s: object) => void };
const goOnline = () =>
  act(() => netinfo().__emit({ isConnected: true, isInternetReachable: true }));

const B1 = uuid(0xb1);
const B2 = uuid(0xb2);
const B3 = uuid(0xb3);
const T0 = '2026-10-25T06:00:00.000Z';
const PHOTO = uuid(0x201);

const card = (over: Partial<BoardCard> = {}): BoardCard => ({
  id: B1,
  name: 'Our bedroom',
  room_type: 'bedroom',
  cover: null,
  cover_kind: 'empty',
  cover_swatches: [],
  thumbs: [],
  item_count: 9,
  tag: null,
  last_edited_at: T0,
  ...over,
});
const detail = (over: Partial<BoardDetail> = {}): BoardDetail => ({
  ...card({ item_count: 0 }),
  items: [],
  palette: [],
  shares: { conversation_count: 0, link_active: false },
  ...over,
});
const ideaItem = (board: string, n: number): BoardItem => ({
  id: uuid(0x100 + n),
  board_id: board,
  kind: 'idea',
  state: 'ok',
  sort_order: n,
  is_sample: false,
  idea: {
    portfolio_image_id: PHOTO,
    project_id: uuid(0x300),
    professional: { id: uuid(0x400), slug: 'kavya-rao', display_name: 'Kavya Rao' },
    image: {
      file_id: uuid(0xf01),
      url: 'https://img.test/1.jpg',
      width: 800,
      height: 600,
      alt: 'Bedroom',
    },
  },
  note_text: null,
  swatch: null,
  snapshot: {
    title: 'Bedroom',
    professional_name: 'Kavya Rao',
    placeholder_hash: null,
    w: 800,
    h: 600,
  },
  created_at: T0,
});
const added = (board: string, n: number) => () => ({
  item: ideaItem(board, n),
  suggested: board === B1,
  already_present: false,
});

type Handler = (opts?: RequestOpts) => unknown;
let routes: Record<string, Handler> = {};
let flags = { canvas: true, boards: true };
beforeEach(() => {
  mockRequest.mockReset();
  mockPush.mockReset();
  mockStartGated.mockReset();
  resetAppFlags();
  pendingSave.drop();
  resetDiscoveryCache();
  flags = { canvas: true, boards: true };
  mockAuth.state = { kind: 'signed_in', me: ME };
  routes = {};
  mockRequest.mockImplementation((path, opts) => {
    const key = `${opts?.method ?? 'GET'} ${path}`;
    if (path === '/app/flags') return Promise.resolve(flags);
    const hit = Object.keys(routes).find((k) => key === k || key.startsWith(`${k}?`));
    if (!hit) return Promise.reject(new Error(`unexpected ${key}`));
    try {
      return Promise.resolve(routes[hit]!(opts));
    } catch (err) {
      return Promise.reject(err instanceof Error ? err : new Error(String(err)));
    }
  });
});
afterEach(() => {
  jest.useRealTimers();
});

const fail =
  (err: unknown): Handler =>
  () => {
    throw err;
  };
const flush = async () => {
  await act(async () => {
    for (let i = 0; i < 50; i += 1) await Promise.resolve();
  });
};
const metrics = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};
async function show(ui: ReactModule.ReactElement) {
  const r = render(
    <SafeAreaProvider initialMetrics={metrics}>
      <ToastProvider>{ui}</ToastProvider>
    </SafeAreaProvider>,
  );
  goOnline();
  await flush();
  return r;
}

function SaveHarness() {
  const saver = useSaveToBoard('/projects/p1');
  return (
    <>
      <RNText
        accessibilityRole="button"
        onPress={() => saver.open({ portfolioImageId: PHOTO, roomType: 'bedroom' })}
      >
        open
      </RNText>
      {saver.sheet}
    </>
  );
}

const saveRoutes = (boards: BoardCard[], suggested: string | null = B1) => {
  routes['GET /boards'] = () => ({ data: boards, next_cursor: null });
  routes['GET /boards/saved-in'] = () => ({ board_ids: [] });
  routes['GET /boards/suggestion'] = () => ({
    board_id: suggested,
    reason: suggested ? 'same_room' : 'none',
  });
};
const status = (name: string) => screen.getByRole('header', { name });
const row = (name: string) => screen.getByRole('checkbox', { name: new RegExp(`^${name}, `) });
const FOOTER = 'Boards are private unless you share them.';
const COUNTER = /^\d+\/60$/;

// The view on its own, for the states the frames draw without a request.
const bedroom: BoardOption = { id: B1, name: 'Our bedroom', itemCount: 9, roomLabel: 'Bedroom' };
const kitchen: BoardOption = { id: B2, name: 'Kitchen', itemCount: 12, roomLabel: 'Kitchen' };
const lighting: BoardOption = { id: B3, name: 'Lighting', itemCount: 8 };
const rooms = [
  { value: 'bedroom', label: 'Bedroom' },
  { value: 'kitchen', label: 'Kitchen' },
];
const sheetProps = {
  visible: true,
  onClose: jest.fn(),
  boards: [{ ...bedroom, hasItem: true }, kitchen, lighting],
  suggestedBoard: bedroom,
  result: 'saved' as const,
  roomOptions: rooms,
  defaultRoom: rooms[0],
  onSave: jest.fn(),
  onUnsave: jest.fn(),
  onCreateBoard: jest.fn(),
};
const sheet = (over: Partial<Parameters<typeof SaveSheet>[0]> = {}) =>
  show(<SaveSheet {...sheetProps} {...over} />);

describe('C-04 save sheet, frame by frame (A2 9.2)', () => {
  it('C-04 / Default, saved with suggestion / 390: no privacy footer under the list (T-F01)', async () => {
    saveRoutes([card(), card({ id: B2, name: 'Kitchen', room_type: 'kitchen' })]);
    routes[`POST /boards/${B1}/items`] = added(B1, 1);
    await show(<SaveHarness />);
    fireEvent.press(screen.getByText('open'));
    await flush();
    expect(status('Saved to Our bedroom')).toBeTruthy();
    expect(screen.queryByText(FOOTER)).toBeNull();
  });

  it('C-04 / First save, no boards / 390: "Not now", no character counter, no footer (T-F01, T-F02)', async () => {
    await sheet({ boards: [], suggestedBoard: null, result: null });
    expect(screen.getByText('Save to a new board')).toBeTruthy();
    expect(screen.getByDisplayValue('Bedroom')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Not now' })).toBeTruthy();
    expect(screen.queryByText(COUNTER)).toBeNull();
    expect(screen.queryByText(FOOTER)).toBeNull();
  });

  it('C-04 / Inline create, keyboard / 390: the name is focused and prefilled with the room (T-F02, T-F03)', async () => {
    await sheet();
    fireEvent.press(screen.getByRole('button', { name: 'New board' }));
    const field = screen.getByLabelText('Board name');
    expect(field.props.value).toBe('Bedroom');
    expect(field.props.autoFocus).toBe(true);
    expect(screen.queryByRole('button', { name: 'Not now' })).toBeNull();
    expect(screen.queryByText(COUNTER)).toBeNull();
    expect(screen.queryByText(FOOTER)).toBeNull();
  });

  it('C-04 / Creating / 390: "Creating", disabled, with no "Not now" (T-F02)', async () => {
    const r = await sheet();
    fireEvent.press(screen.getByRole('button', { name: 'New board' }));
    r.rerender(
      <SafeAreaProvider initialMetrics={metrics}>
        <ToastProvider>
          <SaveSheet {...sheetProps} creating />
        </ToastProvider>
      </SafeAreaProvider>,
    );
    expect(screen.getByText('Creating')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Not now' })).toBeNull();
    expect(screen.queryByText(COUNTER)).toBeNull();
  });

  it('C-04 / Name missing / 390: "Create and save" is disabled while the name is empty (T-F04)', async () => {
    await sheet();
    fireEvent.press(screen.getByRole('button', { name: 'New board' }));
    fireEvent.changeText(screen.getByLabelText('Board name'), '   ');
    const create = screen.getByRole('button', { name: 'Create and save' });
    expect(create.props.accessibilityState).toMatchObject({ disabled: true });
    expect(screen.getByText('Give the board a name. A room or a home works well.')).toBeTruthy();
    fireEvent.press(create);
    expect(sheetProps.onCreateBoard).not.toHaveBeenCalled();
    fireEvent.changeText(screen.getByLabelText('Board name'), 'Guest room');
    expect(
      screen.getByRole('button', { name: 'Create and save' }).props.accessibilityState,
    ).toMatchObject({ disabled: false });
    expect(screen.queryByText('Give the board a name. A room or a home works well.')).toBeNull();
  });

  it('C-04 / Duplicate name / 390: the helper carries the info icon (T-F10)', async () => {
    await sheet();
    fireEvent.press(screen.getByRole('button', { name: 'New board' }));
    fireEvent.changeText(screen.getByLabelText('Board name'), 'Kitchen');
    const helper = screen.getByTestId('save-sheet-duplicate');
    expect(within(helper).getByText('You already have a board called Kitchen.')).toBeTruthy();
    expect(within(helper).UNSAFE_getAllByProps({ name: 'status-info' }).length).toBe(1);
    // Duplicates are allowed: the button stays on.
    expect(
      screen.getByRole('button', { name: 'Create and save' }).props.accessibilityState,
    ).toMatchObject({ disabled: false });
  });

  it('C-04 / Connection dropped while open / 390: neutral offline banner with wifi-off, no extra caption (T-F08)', async () => {
    await sheet({ offline: true });
    expect(screen.getByText('You need to be online to save. Your place is kept.')).toBeTruthy();
    expect(screen.UNSAFE_getAllByProps({ name: 'offline' }).length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByText('Saving needs a connection.')).toBeNull();
    expect(screen.queryByText(FOOTER)).toBeNull();
    fireEvent.press(row('Kitchen'));
    expect(sheetProps.onSave).not.toHaveBeenCalled();
    expect(
      screen.getByRole('button', { name: 'New board' }).props.accessibilityState,
    ).toMatchObject({ disabled: true });
  });

  it('C-04 / Saving / 390: three board-row skeletons, only after 300 ms (T-F09)', () => {
    jest.useFakeTimers();
    render(
      <SafeAreaProvider initialMetrics={metrics}>
        <ToastProvider>
          <SaveSheet {...sheetProps} boards={[bedroom, kitchen, lighting]} result={null} loading />
        </ToastProvider>
      </SafeAreaProvider>,
    );
    expect(status('Saving')).toBeTruthy();
    expect(
      screen.queryAllByTestId('save-sheet-row-skeleton', { includeHiddenElements: true }),
    ).toHaveLength(0);
    act(() => {
      jest.advanceTimersByTime(299);
    });
    expect(
      screen.queryAllByTestId('save-sheet-row-skeleton', { includeHiddenElements: true }),
    ).toHaveLength(0);
    act(() => {
      jest.advanceTimersByTime(1);
    });
    expect(
      screen.getAllByTestId('save-sheet-row-skeleton', { includeHiddenElements: true }),
    ).toHaveLength(3);
  });

  it('C-04 / Created inline / 390: "Board created and saved: Bedroom" and the counts follow (T-F05)', async () => {
    saveRoutes([card(), card({ id: B2, name: 'Kitchen', room_type: 'kitchen', item_count: 5 })]);
    routes[`POST /boards/${B1}/items`] = added(B1, 1);
    routes['POST /boards'] = (o) => {
      expect(o?.body).toEqual({ name: 'Bedroom', room_type: 'bedroom' });
      return detail({ id: B3, name: 'Bedroom', room_type: 'bedroom' });
    };
    routes[`POST /boards/${B3}/items`] = added(B3, 3);
    await show(<SaveHarness />);
    fireEvent.press(screen.getByText('open'));
    await flush();
    expect(screen.getByText('Bedroom, 10 items')).toBeTruthy();
    fireEvent.press(screen.getByRole('button', { name: 'New board' }));
    expect(screen.getByLabelText('Board name').props.value).toBe('Bedroom');
    fireEvent.press(screen.getByRole('button', { name: 'Create and save' }));
    await flush();
    expect(status('Saved to Our bedroom and Bedroom')).toBeTruthy();
    expect(
      screen.getByLabelText('Bedroom, Bedroom, 1 item, saved here').props.accessibilityState,
    ).toMatchObject({ checked: true });
    expect(screen.getByText('Bedroom, 1 item')).toBeTruthy();
    fireEvent.press(screen.getByLabelText('Done'));
    await flush();
    expect(screen.getByText('Board created and saved: Bedroom')).toBeTruthy();
    expect(screen.queryByLabelText('Change')).toBeNull();
  });

  it('C-04 / Board full / 390: the server\'s item limit turns the row into "Full ({n} items)" (T-F06)', async () => {
    saveRoutes([card({ item_count: 200 }), card({ id: B2, name: 'Kitchen', item_count: 5 })]);
    routes[`POST /boards/${B1}/items`] = fail(
      new ApiError('BOARD_ITEM_LIMIT_REACHED', 422, 'r', { limit: 200 }),
    );
    await show(<SaveHarness />);
    fireEvent.press(screen.getByText('open'));
    await flush();
    expect(screen.getByText('Full (200 items)')).toBeTruthy();
    expect(screen.queryByText("Couldn't save. Check your connection and try again.")).toBeNull();
    fireEvent.press(screen.getByLabelText('Done'));
    await flush();
    // Opened again: the learnt limit marks the board at once, and no save is sent to it.
    mockRequest.mockClear();
    fireEvent.press(screen.getByText('open'));
    await flush();
    expect(screen.getByText('Full (200 items)')).toBeTruthy();
    expect(mockRequest.mock.calls.some((c) => c[1]?.method === 'POST')).toBe(false);
    fireEvent.press(row('Our bedroom'));
    await flush();
    expect(mockRequest.mock.calls.some((c) => c[1]?.method === 'POST')).toBe(false);
  });

  it('C-04 / Board limit / 390: at the limit the sheet opens with the banner and "New board" off (T-F07)', async () => {
    saveRoutes([card(), card({ id: B2, name: 'Kitchen' })]);
    routes[`POST /boards/${B1}/items`] = added(B1, 1);
    routes['POST /boards'] = fail(new ApiError('BOARD_LIMIT_REACHED', 422, 'r', { limit: 2 }));
    await show(<SaveHarness />);
    fireEvent.press(screen.getByText('open'));
    await flush();
    const banner = 'You have 2 boards, the most you can keep. Remove one to make a new board.';
    expect(screen.queryByText(banner)).toBeNull();
    fireEvent.press(screen.getByRole('button', { name: 'New board' }));
    fireEvent.press(screen.getByRole('button', { name: 'Create and save' }));
    await flush();
    expect(screen.getByText(banner)).toBeTruthy();
    fireEvent.press(screen.getByLabelText('Done'));
    await flush();
    fireEvent.press(screen.getByText('open'));
    await flush();
    expect(screen.getByText(banner)).toBeTruthy();
    expect(
      screen.getByRole('button', { name: 'New board' }).props.accessibilityState,
    ).toMatchObject({ disabled: true });
    // Existing rows still work.
    expect(row('Kitchen').props.accessibilityState).toMatchObject({ disabled: false });
    fireEvent.press(screen.getByRole('button', { name: 'Open my boards' }));
    expect(mockPush).toHaveBeenCalledWith('/boards');
  });
  it('C-04 limits from GET /boards/limits at open, before any refusal (A3 T-F20, closes D-A2-20)', async () => {
    saveRoutes([card({ item_count: 9 }), card({ id: B2, name: 'Kitchen', item_count: 5 })]);
    routes['GET /boards/limits'] = () => ({
      boards: { used: 2, limit: 2 },
      items_per_board: 9,
      notes_per_board: 100,
      note_length: 500,
    });
    await show(<SaveHarness />);
    fireEvent.press(screen.getByText('open'));
    await flush();
    // The suggested board is already full: the row says so and the one-tap save is not sent.
    expect(screen.getByText('Full (9 items)')).toBeTruthy();
    expect(mockRequest.mock.calls.some((c) => c[1]?.method === 'POST')).toBe(false);
    // At the board limit: the banner and "New board" off, with no refusal first.
    expect(
      screen.getByText('You have 2 boards, the most you can keep. Remove one to make a new board.'),
    ).toBeTruthy();
    expect(
      screen.getByRole('button', { name: 'New board' }).props.accessibilityState,
    ).toMatchObject({ disabled: true });
    expect(row('Kitchen').props.accessibilityState).toMatchObject({ disabled: false });
  });
});

// ---------------------------------------------------------------------------------------------
// C-02 Save: the "See board" toast, and the guest path

const IDEA: IdeaDetail = {
  id: PHOTO,
  is_sample: false,
  project_id: uuid(0x300),
  project_title: '3 BHK apartment, Golf Course Road',
  professional: {
    id: uuid(0x400),
    slug: 'kavya-rao',
    display_name: 'Kavya Rao',
    verified: true as const,
  },
  image: {
    file_id: uuid(0xf01),
    display: 'https://img.test/1/display',
    thumb: 'https://img.test/1/thumb',
    w400: 'https://img.test/1/w400',
    w800: 'https://img.test/1/w800',
    width: 800,
    height: 800,
    placeholder_hash: null,
    alt: 'Bedroom by Kavya Rao',
  },
  room_type: 'bedroom',
  styles: [],
  caption: null,
  is_main: false,
  pair: null,
  published_at: T0,
  colours: [],
  position: { index: 1, count: 1 },
  category: { id: uuid(0x500), slug: 'interior-designer', name: 'Interior Designer' },
  locality: { id: uuid(0x600), slug: 'golf-course-road', name: 'Golf Course Road' },
};

function ideaRoutes() {
  routes[`GET /ideas/${IDEA.id}`] = () => IDEA;
  routes[`GET /ideas/${IDEA.id}/related`] = () => ({
    data: [],
    seed_id: IDEA.id,
    tiers_used: [],
  });
  // The project and the maker are not needed for Save; a failed read keeps their blocks empty.
  routes[`GET /portfolio-projects/${IDEA.project_id}`] = fail(new ApiError('NOT_FOUND', 404, 'r'));
  routes[`GET /professionals/${IDEA.professional.slug}`] = fail(
    new ApiError('NOT_FOUND', 404, 'r'),
  );
}

describe('C-02 Save into C-04 (A2 9.2)', () => {
  it('C-04 / Success Toasts / 390: from C-02 Save the toast is "Saved to Our bedroom" with "See board" (T-F11)', async () => {
    ideaRoutes();
    saveRoutes([card(), card({ id: B2, name: 'Kitchen' })]);
    routes[`POST /boards/${B1}/items`] = added(B1, 1);
    await show(<IdeaScreen id={IDEA.id} />);
    fireEvent.press(screen.getByLabelText('Save'));
    await nextFrame();
    await flush();
    expect(status('Saved to Our bedroom')).toBeTruthy();
    fireEvent.press(screen.getByLabelText('Done'));
    await flush();
    expect(screen.getByText('Saved to Our bedroom')).toBeTruthy();
    expect(screen.queryByLabelText('Change')).toBeNull();
    fireEvent.press(screen.getByLabelText('See board'));
    expect(mockPush).toHaveBeenCalledWith(`/boards/${B1}`);
  });

  it('guest save path (C-02 / C-04): Save starts sign-in with the C-04 line and returns to /ideas/{id} (T-G02)', async () => {
    mockAuth.state = { kind: 'signed_out' };
    ideaRoutes();
    await show(<IdeaScreen id={IDEA.id} />);
    fireEvent.press(screen.getByLabelText('Save'));
    await nextFrame();
    await flush();
    expect(screen.getByText('Sign in to make boards and save ideas.')).toBeTruthy();
    expect(screen.queryByRole('checkbox')).toBeNull();
    fireEvent.press(screen.getByLabelText('Sign in'));
    expect(mockStartGated).toHaveBeenCalledTimes(1);
    expect(mockStartGated).toHaveBeenCalledWith(
      'Sign in to make boards and save ideas.',
      `/ideas/${IDEA.id}`,
    );
    expect(mockPush).toHaveBeenLastCalledWith('/sign-in');
    expect(mockRequest.mock.calls.some((c) => c[0].startsWith('/boards'))).toBe(false);
    // The return path is one sign-in may send the person back to (D-A1-32).
    const { isReturnPath } = jest.requireActual<typeof SignInFlowModule>('@/lib/sign-in-flow');
    expect(isReturnPath(`/ideas/${IDEA.id}`)).toBe(true);
    expect(isReturnPath('/ideas/not-a-uuid')).toBe(false);
    // UX-06 FR-8: the other screens a guest can save from.
    for (const at of ['studio', 'studio/library', 'products', 'designs', 'portfolio-projects']) {
      expect(isReturnPath(`/${at}/${IDEA.id}`)).toBe(true);
      expect(isReturnPath(`/${at}/${IDEA.id}/edit`)).toBe(false);
    }
    for (const at of ['/studio', '/collections/rooms/living-room', '/collections/c/diwali-2026'])
      expect(isReturnPath(at)).toBe(true);
    for (const at of ['/studio/search', '/collections/rooms', '/collections/c/../x', '/designs'])
      expect(isReturnPath(at)).toBe(false);
  });

  it('UX-06 FR-8: signed in and back on the idea, the save asked for is done, once', async () => {
    mockAuth.state = { kind: 'signed_out' };
    ideaRoutes();
    const guest = await show(<IdeaScreen id={IDEA.id} />);
    fireEvent.press(screen.getByLabelText('Save'));
    await nextFrame();
    await flush();
    fireEvent.press(screen.getByLabelText('Sign in'));
    guest.unmount();

    mockAuth.state = { kind: 'signed_in', me: ME };
    saveRoutes([card(), card({ id: B2, name: 'Kitchen' })]);
    routes[`POST /boards/${B1}/items`] = added(B1, 1);
    const saves = () =>
      mockRequest.mock.calls.filter(
        ([p, o]) => p === `/boards/${B1}/items` && o?.method === 'POST',
      );
    const back = await show(<IdeaScreen id={IDEA.id} />);
    await nextFrame();
    await flush();
    expect(saves()).toHaveLength(1);
    expect(status('Saved to Our bedroom')).toBeTruthy();
    // Opening the idea again saves nothing by itself.
    back.unmount();
    await show(<IdeaScreen id={IDEA.id} />);
    await flush();
    expect(saves()).toHaveLength(1);
  });

  it('UX-06 FR-8: a guest who comes back without signing in has nothing saved later', async () => {
    mockAuth.state = { kind: 'signed_out' };
    ideaRoutes();
    const guest = await show(<IdeaScreen id={IDEA.id} />);
    fireEvent.press(screen.getByLabelText('Save'));
    await nextFrame();
    await flush();
    fireEvent.press(screen.getByLabelText('Sign in'));
    guest.unmount();
    (await show(<IdeaScreen id={IDEA.id} />)).unmount();
    mockAuth.state = { kind: 'signed_in', me: ME };
    await show(<IdeaScreen id={IDEA.id} />);
    await flush();
    expect(mockRequest.mock.calls.filter(([, o]) => o?.method === 'POST')).toEqual([]);
  });
});

// Design parity P1.3 (screens 036-037): which project the idea is for, and what the member likes
// about it. The project row only shows with the project spine on; likes and the note are written
// on Done to every board item of the idea, through the existing PATCH.
describe('C-04 project scope and likes (P1.3)', () => {
  const P1 = uuid(0x501);
  const patches = () =>
    mockRequest.mock.calls.filter((c) => c[1]?.method === 'PATCH').map((c) => [c[0], c[1]?.body]);
  const spineRoutes = (boardIds: string[]) => {
    routes['GET /app/features'] = () => ({ flags: { project_spine: { state: 'on' } } });
    routes['GET /me/projects'] = () => ({
      data: [
        {
          id: P1,
          name: 'Rao residence',
          role: 'owner',
          invite_id: null,
          cover_file_id: null,
          asset_count: 1,
          last_activity_at: T0,
          owner_first_name: 'Priya',
        },
      ],
    });
    routes[`GET /home-projects/${P1}/assets`] = () => ({
      data: boardIds.map((b, i) => ({ id: uuid(0x600 + i), ref_id: b, kind: 'board' })),
      next_cursor: null,
      counts: {},
      viewer_role: 'owner',
    });
  };
  afterEach(() => {
    resetFeatures();
  });

  it('spine off: no project row, and Done without touching the chips writes nothing (regression)', async () => {
    saveRoutes([card()]);
    routes[`POST /boards/${B1}/items`] = added(B1, 1);
    await show(<SaveHarness />);
    fireEvent.press(screen.getByRole('button', { name: 'open' }));
    await flush();
    expect(status('Saved to Our bedroom')).toBeTruthy();
    expect(screen.queryByTestId('save-sheet-project')).toBeNull();
    expect(screen.getByText('What do you like about it?')).toBeTruthy();
    fireEvent.press(screen.getByRole('button', { name: 'Done' }));
    await flush();
    expect(patches()).toEqual([]);
  });

  it('picks a project, lists its boards, and writes the likes and note on Done', async () => {
    saveRoutes([card(), card({ id: B2, name: 'Kitchen ideas', room_type: 'kitchen' })]);
    spineRoutes([B1]);
    routes[`POST /boards/${B1}/items`] = added(B1, 1);
    routes[`PATCH /boards/${B1}/items/${uuid(0x101)}`] = () => ideaItem(B1, 1);
    await refreshFeatures();
    await show(<SaveHarness />);
    fireEvent.press(screen.getByRole('button', { name: 'open' }));
    await flush();
    expect(screen.getByText('No project')).toBeTruthy();
    fireEvent.press(screen.getByRole('button', { name: 'Change Project' }));
    fireEvent.press(screen.getByTestId(`save-sheet-project-${P1}`));
    await flush();
    expect(screen.getByText('Board in this project')).toBeTruthy();
    expect(row('Our bedroom')).toBeTruthy();
    expect(screen.queryByRole('checkbox', { name: /^Kitchen ideas, / })).toBeNull();
    fireEvent.press(screen.getByTestId('save-sheet-like-colour'));
    fireEvent.press(screen.getByTestId('save-sheet-like-material'));
    fireEvent.press(screen.getByRole('button', { name: 'Add a note' }));
    fireEvent.changeText(screen.getByPlaceholderText('A short note'), 'Quartz counter');
    fireEvent.press(screen.getByRole('button', { name: 'Done' }));
    await flush();
    expect(patches()).toEqual([
      [
        `/boards/${B1}/items/${uuid(0x101)}`,
        { liked_aspects: ['colour', 'material'], item_note: 'Quartz counter' },
      ],
    ]);
  });

  it('a new board made with a project chosen joins that project', async () => {
    saveRoutes([card()]);
    spineRoutes([B1]);
    routes[`POST /boards/${B1}/items`] = added(B1, 1);
    routes['POST /boards'] = () => detail({ id: B2, name: 'Bedroom' });
    routes[`POST /home-projects/${P1}/assets`] = () => ({ id: uuid(0x700) });
    routes[`POST /boards/${B2}/items`] = added(B2, 2);
    await refreshFeatures();
    await show(<SaveHarness />);
    fireEvent.press(screen.getByRole('button', { name: 'open' }));
    await flush();
    fireEvent.press(screen.getByRole('button', { name: 'Change Project' }));
    fireEvent.press(screen.getByTestId(`save-sheet-project-${P1}`));
    await flush();
    fireEvent.press(screen.getByRole('button', { name: 'New board in Rao residence' }));
    fireEvent.press(screen.getByRole('button', { name: 'Create and save' }));
    await flush();
    const attach = mockRequest.mock.calls.find((c) => c[0] === `/home-projects/${P1}/assets`);
    expect(attach?.[1]).toMatchObject({ method: 'POST', body: { kind: 'board', board_id: B2 } });
    // The new board is listed under "Board in this project", checked.
    expect(screen.getByText('Board in this project')).toBeTruthy();
    expect(
      screen.getAllByRole('checkbox').map((c) => String(c.props.accessibilityLabel)),
    ).toContain('Bedroom, Bedroom, 1 item, saved here');
  });

  it('shows the likes saved before this visit again', async () => {
    saveRoutes([card()]);
    routes['GET /boards/saved-in'] = () => ({ board_ids: [B1] });
    routes[`GET /boards/${B1}`] = () => detail({ items: [ideaItem(B1, 1)], item_count: 1 });
    routes[`GET /boards/${B1}/likes`] = () => ({
      board_id: B1,
      likes: [{ item_id: uuid(0x101), aspects: ['layout'] }],
    });
    routes[`GET /boards/${B1}/extras`] = () => ({
      board_id: B1,
      library_items: [],
      notes: [{ item_id: uuid(0x101), note: 'Teak, not oak' }],
    });
    await show(<SaveHarness />);
    fireEvent.press(screen.getByRole('button', { name: 'open' }));
    await flush();
    expect(screen.getByTestId('save-sheet-like-layout').props.accessibilityState).toEqual({
      selected: true,
    });
    expect(screen.getByDisplayValue('Teak, not oak')).toBeTruthy();
  });
});

// SMC-26: "Use in project" on an idea opens the same sheet for a project and saves nothing by itself.
describe('C-02 Use in project (SMC-26)', () => {
  const P1 = uuid(0x501);
  const P2 = uuid(0x502);
  const row26 = (id: string, name: string, role = 'owner') => ({
    id,
    name,
    role,
    invite_id: null,
    cover_file_id: null,
    asset_count: 0,
    last_activity_at: T0,
    owner_first_name: 'Priya',
  });
  const ALL = ['project_spine', 'smc_journey', 'plan_generation', 'boards', 'collections'];
  const go = async (projects: unknown[], on = ALL) => {
    ideaRoutes();
    saveRoutes([card()]);
    routes['GET /app/features'] = () => ({
      flags: Object.fromEntries(on.map((k) => [k, { state: 'on', missing: [] }])),
    });
    routes['GET /me/projects'] = () => ({ data: projects });
    for (const p of [P1, P2])
      routes[`GET /home-projects/${p}/assets`] = () => ({
        data: [],
        next_cursor: null,
        counts: {},
        viewer_role: 'owner',
      });
    await refreshFeatures();
    await show(<IdeaScreen id={IDEA.id} />);
    fireEvent.press(screen.getByLabelText('More options'));
    await flush();
  };
  const press = async () => {
    fireEvent.press(screen.getByTestId('idea-to-project'));
    await flush();
  };
  const writes = () => mockRequest.mock.calls.filter((c) => c[1]?.method);
  afterEach(() => {
    resetFeatures();
  });

  it('with one project it is already chosen, and nothing is saved until a board is tapped', async () => {
    await go([row26(P1, 'Rao residence'), row26(P2, 'A friend’s home', 'viewer')]);
    await press();
    expect(screen.getByText('Rao residence')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'New board in Rao residence' })).toBeTruthy();
    expect(writes()).toEqual([]);
  });

  it('with several projects the member chooses', async () => {
    await go([row26(P1, 'Rao residence'), row26(P2, 'Parents home', 'editor')]);
    await press();
    expect(screen.getByText('No project')).toBeTruthy();
    expect(writes()).toEqual([]);
  });

  it('with none, starts one and comes back to the sheet with it chosen', async () => {
    const projects: unknown[] = [];
    await go(projects);
    routes['POST /home-projects'] = () => {
      projects.push(row26(P1, 'Our flat'));
      return { id: P1, name: 'Our flat' };
    };
    await press();
    fireEvent.changeText(screen.getByTestId('new-project-name'), 'Our flat');
    fireEvent.press(screen.getByTestId('new-project-create'));
    await flush();
    expect(screen.getByRole('button', { name: 'New board in Our flat' })).toBeTruthy();
    // Still on the idea: the new project's own page is not opened over it.
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('where projects cannot be made, or the read fails, it says so and opens nothing', async () => {
    await go(
      [],
      ALL.filter((k) => k !== 'plan_generation'),
    );
    await press();
    expect(screen.getByText('You have no project to save into yet.')).toBeTruthy();
    expect(screen.queryByTestId('new-project-name')).toBeNull();
    screen.unmount();
    await go([]);
    routes['GET /me/projects'] = fail(new ApiError('UNEXPECTED_RESPONSE', 500, 'r'));
    await press();
    expect(screen.getByText('That didn’t open. Try again.')).toBeTruthy();
  });

  it('a guest signs in and comes back to the idea', async () => {
    mockAuth.state = { kind: 'signed_out' };
    await go([]);
    await press();
    expect(mockStartGated).toHaveBeenCalledWith(
      'Sign in to carry on with your project.',
      `/ideas/${IDEA.id}`,
    );
    expect(mockPush).toHaveBeenLastCalledWith('/sign-in');
  });

  it.each(['smc_journey', 'project_spine', 'boards'])('is not shown while %s is off', async (k) => {
    // "boards" reads on from either of its two switches.
    const off = k === 'boards' ? ['boards', 'collections'] : [k];
    await go(
      [],
      ALL.filter((x) => !off.includes(x)),
    );
    expect(screen.queryByTestId('idea-to-project')).toBeNull();
    expect(screen.getByText('Report this photo')).toBeTruthy();
  });
});

describe('PT-04 save flow v2: the room section', () => {
  const SECTION_ON = {
    flags: {
      mvx_save_v2: { state: 'on', missing: [] },
      smc_board_sections: { state: 'on', missing: [] },
    },
  };
  const filed = jest.fn((opts?: RequestOpts) => ({
    section: { id: uuid(90), name: 'Bedroom' },
    created: opts !== undefined,
  }));
  const go = async (features: unknown = SECTION_ON) => {
    filed.mockClear();
    routes['GET /app/features'] = () => features;
    await refreshFeatures();
    saveRoutes([card()]);
    routes[`POST /boards/${B1}/items`] = added(B1, 1);
    routes[`GET /boards/${B1}/sections/suggest`] = () => ({
      section: null,
      create_name: 'Bedroom',
    });
    routes[`POST /boards/${B1}/sections/file-item`] = filed;
    await show(<SaveHarness />);
    fireEvent.press(screen.getByText('open'));
    await flush();
  };
  const done = async () => {
    fireEvent.press(screen.getByRole('button', { name: 'Done' }));
    await flush();
  };
  afterEach(() => {
    resetFeatures();
  });

  it('proposes making the room section and files the saved item there on close', async () => {
    await go();
    expect(screen.getByText('In section')).toBeTruthy();
    expect(screen.getByText('New section: Bedroom')).toBeTruthy();
    await done();
    expect(filed).toHaveBeenCalledTimes(1);
    const sent = filed.mock.calls[0]![0] as {
      method?: string;
      body?: { item_id?: unknown; room_type?: unknown };
    };
    expect(sent.method).toBe('POST');
    expect(sent.body?.room_type).toBe('bedroom');
    expect(typeof sent.body?.item_id).toBe('string');
  });

  it('unticked, the item stays unsorted', async () => {
    await go();
    fireEvent.press(screen.getByTestId('save-sheet-section-chip'));
    expect(screen.getByText('Untick to keep it unsorted.')).toBeTruthy();
    await done();
    expect(filed).not.toHaveBeenCalled();
  });

  it('switched off: no section row and no section request', async () => {
    await go({ flags: {} });
    expect(screen.queryByTestId('save-sheet-section')).toBeNull();
    await done();
    expect(filed).not.toHaveBeenCalled();
    expect(mockRequest.mock.calls.some(([p]) => p.includes('/sections/'))).toBe(false);
  });
});

describe('PT-04 FR-9: ready to turn these into a concept', () => {
  const LINE = 'Saved to Our bedroom\nReady to turn these into a concept?';
  const P1 = uuid(0xc1);
  const go = async (count: number, on = ['mvx_save_v2', 'smc_board_sections', 'smc_journey']) => {
    routes['GET /app/features'] = () => ({
      flags: Object.fromEntries(
        [...on, 'project_spine'].map((k) => [k, { state: 'on', missing: [] }]),
      ),
    });
    await refreshFeatures();
    saveRoutes([card({ item_count: count })]);
    routes[`POST /boards/${B1}/items`] = added(B1, 1);
    await show(<SaveHarness />);
    fireEvent.press(screen.getByText('open'));
    await flush();
    fireEvent.press(screen.getByRole('button', { name: 'Done' }));
    await flush();
  };
  const links = (boards: string[]) =>
    jest.spyOn(fromBoards, 'loadSavedLinks').mockResolvedValue({
      editable: [],
      byBoard: new Map(
        boards.map((b) => [
          b,
          [{ projectId: P1, projectName: 'My home', assetId: uuid(0xc2), canUnlink: true }],
        ]),
      ),
    });
  beforeEach(async () => {
    await SecureStore.deleteItemAsync('tatva.save.concept-hint');
  });
  afterEach(() => {
    jest.restoreAllMocks();
    resetFeatures();
  });

  it('says it with the fifth thing in a project board, opens the board, and only once', async () => {
    links([B1]);
    await go(4);
    expect(screen.getByText(LINE)).toBeTruthy();
    fireEvent.press(screen.getByRole('button', { name: 'See board' }));
    expect(mockPush).toHaveBeenLastCalledWith(`/boards/${B1}`);
    screen.unmount();
    await go(5);
    expect(screen.queryByText(LINE)).toBeNull();
    expect(screen.getByText('Saved to Our bedroom')).toBeTruthy();
  });

  it('says nothing with the fourth thing', async () => {
    const read = links([B1]);
    await go(3);
    expect(screen.getByText('Saved to Our bedroom')).toBeTruthy();
    expect(read).not.toHaveBeenCalled();
  });

  it('says nothing for a board in no project', async () => {
    links([]);
    await go(4);
    expect(screen.getByText('Saved to Our bedroom')).toBeTruthy();
  });

  it('reads and says nothing while the home journey is off', async () => {
    const read = links([B1]);
    await go(4, ['mvx_save_v2', 'smc_board_sections']);
    expect(screen.getByText('Saved to Our bedroom')).toBeTruthy();
    expect(read).not.toHaveBeenCalled();
  });
});

describe('PT-04 save flow v2 on the phone: project first, first board, Undo, moving, a full board', () => {
  const P1 = uuid(0x501);
  const P2 = uuid(0x502);
  const project = (id: string, name: string, at: string, role = 'owner') => ({
    id,
    name,
    role,
    invite_id: null,
    cover_file_id: null,
    asset_count: 1,
    last_activity_at: at,
    owner_first_name: 'Priya',
  });
  const go = async (boards: BoardCard[], on: string[] = [], setup?: () => void) => {
    const flagsOn = ['mvx_save_v2', 'smc_board_sections', ...on];
    routes['GET /app/features'] = () => ({
      flags: Object.fromEntries(flagsOn.map((k) => [k, { state: 'on', missing: [] }])),
    });
    await refreshFeatures();
    saveRoutes(boards, boards.length > 0 ? B1 : null);
    for (const b of [B1, B2]) {
      routes[`POST /boards/${b}/items`] = added(b, b === B1 ? 1 : 2);
      routes[`GET /boards/${b}/sections/suggest`] = () => ({ section: null, create_name: null });
    }
    setup?.();
    await show(<SaveHarness />);
    fireEvent.press(screen.getByRole('button', { name: 'open' }));
    await flush();
  };
  const press = async (name: string) => {
    fireEvent.press(screen.getByRole('button', { name }));
    await flush();
  };
  const sent = (method: string) =>
    mockRequest.mock.calls.filter((c) => c[1]?.method === method).map((c) => [c[0], c[1]?.body]);
  const suggestionAsked = () =>
    mockRequest.mock.calls.map((c) => c[0]).filter((p) => p.startsWith('/boards/suggestion'));
  const ITEM = uuid(0x101);
  afterEach(() => {
    resetFeatures();
  });

  it("FR-1: asks for the project opened last, and shows the save as that project's", async () => {
    await go(
      [card(), card({ id: B2, name: 'Kitchen' })],
      ['project_spine', 'mvx_journey_notices'],
      () => {
        routes['GET /me/projects'] = () => ({
          data: [
            project(P1, 'Rao residence', T0),
            project(P2, 'Farmhouse', '2027-01-01T00:00:00.000Z'),
          ],
        });
        routes['GET /me/last-project'] = () => ({
          last: { project_id: P1, job_id: null, name: 'Rao residence' },
        });
        routes['GET /boards/suggestion'] = () => ({ board_id: B1, reason: 'project' });
        routes[`GET /home-projects/${P1}/assets`] = () => ({
          data: [{ id: uuid(0x600), ref_id: B1, kind: 'board' }],
          next_cursor: null,
          counts: {},
          viewer_role: 'owner',
        });
      },
    );
    expect(suggestionAsked()).toEqual([`/boards/suggestion?room_type=bedroom&project_id=${P1}`]);
    expect(status('Saved to Our bedroom')).toBeTruthy();
    expect(screen.getByText('Rao residence')).toBeTruthy();
    expect(screen.getByText("In the project you're working on")).toBeTruthy();
  });

  it('FR-1: with no project opened yet, the one that changed last; never one they only view', async () => {
    await go([card()], ['project_spine'], () => {
      routes['GET /me/projects'] = () => ({
        data: [
          project(P1, 'Rao residence', T0),
          project(P2, 'Not mine', '2027-01-01T00:00:00.000Z', 'viewer'),
        ],
      });
    });
    expect(suggestionAsked()).toEqual([`/boards/suggestion?room_type=bedroom&project_id=${P1}`]);
    // The answer was not about the project, so none is chosen for them.
    expect(screen.getByText('No project')).toBeTruthy();
  });

  it('FR-1: a project opened last that they only view gives way to one they may edit', async () => {
    await go([card()], ['project_spine', 'mvx_journey_notices'], () => {
      routes['GET /me/projects'] = () => ({
        data: [
          project(P1, 'Rao residence', T0),
          project(P2, 'Not mine', '2027-01-01T00:00:00.000Z', 'viewer'),
        ],
      });
      routes['GET /me/last-project'] = () => ({
        last: { project_id: P2, job_id: null, name: 'Not mine' },
      });
    });
    expect(suggestionAsked()).toEqual([`/boards/suggestion?room_type=bedroom&project_id=${P1}`]);
  });

  it('FR-1: projects that cannot be read never stop the save', async () => {
    await go([card()], ['project_spine'], () => {
      routes['GET /me/projects'] = fail(new Error('down'));
    });
    expect(suggestionAsked()).toEqual(['/boards/suggestion?room_type=bedroom']);
    expect(status('Saved to Our bedroom')).toBeTruthy();
  });

  it('FR-5: with no board, "My first board" is made in the same tap, with one line saying so', async () => {
    const filed = jest.fn(() => ({ section: { id: uuid(90), name: 'Bedroom' }, created: true }));
    await go([], [], () => {
      routes['POST /boards'] = () => detail({ id: B1, name: 'My first board' });
      routes[`GET /boards/${B1}/sections/suggest`] = () => ({
        section: null,
        create_name: 'Bedroom',
      });
      routes[`POST /boards/${B1}/sections/file-item`] = filed;
    });
    expect(sent('POST')).toEqual([
      ['/boards', { name: 'My first board', room_type: 'bedroom' }],
      [`/boards/${B1}/items`, { kind: 'idea', portfolio_image_id: PHOTO }],
    ]);
    expect(status('Saved to My first board')).toBeTruthy();
    expect(
      screen.getByText('You had no boards yet, so Tatva made "My first board" for you.'),
    ).toBeTruthy();
    expect(screen.getByText('New section: Bedroom')).toBeTruthy();
    await press('Done');
    expect(filed).toHaveBeenCalledTimes(1);
  });

  it('FR-5: an empty list kept from an earlier visit makes no second first board', async () => {
    const kept = jest
      .spyOn(offlineCache, 'readCache')
      .mockResolvedValue({ value: { data: [], next_cursor: null }, savedAt: T0 });
    await go([], [], () => {
      routes['GET /boards'] = fail(new NetworkError('r', false));
      routes['GET /boards/suggestion'] = () => ({ board_id: B1, reason: 'last_used' });
    });
    kept.mockRestore();
    expect(sent('POST').map((c) => c[0])).toEqual([`/boards/${B1}/items`]);
  });

  it('FR-5: when it cannot be made, the sheet says so and the form is there', async () => {
    await go([], [], () => {
      routes['POST /boards'] = fail(new Error('down'));
    });
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
    expect(screen.getByLabelText('Board name')).toBeTruthy();
  });

  it('FR-6: Undo on the toast takes the save back, after the note is written', async () => {
    await go([card()], [], () => {
      routes[`PATCH /boards/${B1}/items/${ITEM}`] = () => ideaItem(B1, 1);
      routes[`DELETE /boards/${B1}/items/${ITEM}`] = () => undefined;
    });
    fireEvent.press(screen.getByTestId('save-sheet-like-lighting'));
    await press('Done');
    expect(screen.getByText('Saved to Our bedroom')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'See board' })).toBeTruthy();
    await press('Undo');
    const writes = mockRequest.mock.calls
      .filter((c) => c[0] === `/boards/${B1}/items/${ITEM}`)
      .map((c) => c[1]?.method);
    expect(writes).toEqual(['PATCH', 'DELETE']);
    expect(screen.queryByText('Saved to Our bedroom')).toBeNull();
    expect(screen.getByText('Removed from Our bedroom')).toBeTruthy();
  });

  it('FR-6: an Undo that fails says so', async () => {
    await go([card()], [], () => {
      routes[`DELETE /boards/${B1}/items/${ITEM}`] = fail(new Error('down'));
    });
    await press('Done');
    await press('Undo');
    expect(screen.getByText("Couldn't undo that. You can change it on the board.")).toBeTruthy();
  });

  it('FR-6: a repeat says "Already saved here", is not saved again, and moves with Undo', async () => {
    await go([card(), card({ id: B2, name: 'Kitchen' })], [], () => {
      routes['GET /boards/saved-in'] = () => ({ board_ids: [B1] });
      routes[`GET /boards/${B1}`] = () => detail({ id: B1, items: [ideaItem(B1, 1)] });
      routes[`GET /boards/${B1}/likes`] = () => ({ board_id: B1, likes: [] });
      routes[`GET /boards/${B1}/extras`] = () => ({ board_id: B1, designs: [], notes: [] });
      routes[`PATCH /boards/${B1}/items/${ITEM}`] = () => ideaItem(B2, 1);
      routes[`PATCH /boards/${B2}/items/${ITEM}`] = () => ideaItem(B1, 1);
    });
    expect(screen.getByText('Already saved here')).toBeTruthy();
    expect(sent('POST')).toEqual([]);
    await press('Move it to another board');
    fireEvent.press(within(screen.getByTestId('save-sheet-move')).getByText('Kitchen'));
    await flush();
    expect(sent('PATCH')).toEqual([[`/boards/${B1}/items/${ITEM}`, { move_to_board_id: B2 }]]);
    expect(status('Saved to Kitchen')).toBeTruthy();
    expect(screen.queryByText('Already saved here')).toBeNull();
    await press('Done');
    expect(screen.getByText('Moved to Kitchen')).toBeTruthy();
    await press('Undo');
    expect(sent('PATCH').at(-1)).toEqual([`/boards/${B2}/items/${ITEM}`, { move_to_board_id: B1 }]);
    expect(screen.getByText('Moved back to Our bedroom')).toBeTruthy();
  });

  it('FR-10: a full suggested board says the limit in words and opens to remove items', async () => {
    await go([card({ item_count: 200 }), card({ id: B2, name: 'Kitchen' })], [], () => {
      routes['GET /boards/limits'] = () => ({
        boards: { used: 2, limit: 50 },
        items_per_board: 200,
        note_length: 500,
      });
    });
    expect(
      screen.getByText(
        'Our bedroom is full. A board can hold 200 items. Remove some, or choose another board.',
      ),
    ).toBeTruthy();
    expect(sent('POST')).toEqual([]);
    await press('Remove items from Our bedroom');
    expect(mockPush).toHaveBeenLastCalledWith(`/boards/${B1}`);
  });

  it('FR-10: a board the server says is full gets the same words; saving elsewhere clears them', async () => {
    await go([card(), card({ id: B2, name: 'Kitchen' })], [], () => {
      routes[`POST /boards/${B1}/items`] = fail(
        new ApiError('BOARD_ITEM_LIMIT_REACHED', 422, 'r', { limit: 200 }),
      );
    });
    expect(screen.getByText(/^Our bedroom is full\./)).toBeTruthy();
    fireEvent.press(row('Kitchen'));
    await flush();
    expect(status('Saved to Kitchen')).toBeTruthy();
    expect(screen.queryByText(/^Our bedroom is full\./)).toBeNull();
    // Its row still offers the way out.
    expect(screen.getByRole('button', { name: 'Remove items from Our bedroom' })).toBeTruthy();
  });
});
