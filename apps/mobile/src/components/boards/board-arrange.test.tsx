import type * as ReactModule from 'react';
import type * as NativeModule from 'react-native';
import type { BoardSections as Sections } from '@tatva/contracts';
import { act, fireEvent, screen, within } from '@testing-library/react-native';
import type * as ApiModule from '@/lib/api';
import { ApiError } from '@/lib/api';
import { refreshFeatures, resetFeatures } from '@/lib/features';
import { ToastProvider } from '../Overlays';
import { wrap } from '../canvas/test-utils';
import { BoardFaces, type Member } from './BoardFaces';
import { BoardPrivacyControl } from './BoardPrivacyControl';
import { useBoardSections } from './BoardSections';
import { MemberBoardScreen } from './MemberBoardScreen';
import { SharedBoardRows } from './SharedBoardRows';
import { activityLine } from './member-board-copy';

/**
 * PT-04 FR-4 (move an item between sections) and PT-05 FR-1, FR-6 to FR-9 on the phone: arranging
 * sections, an editor's own items, the faces in the header, the activity line and Public.
 */
type RequestOpts = { method?: string; body?: unknown };
const mockRequest = jest.fn<Promise<unknown>, [string, RequestOpts?]>();
jest.mock('@/lib/api', () => {
  const actual = jest.requireActual<typeof ApiModule>('@/lib/api');
  return {
    ...actual,
    api: { request: (path: string, opts?: RequestOpts) => mockRequest(path, opts) },
  };
});
const mockPush = jest.fn();
jest.mock('expo-router', () => ({
  router: {
    push: (...a: unknown[]): void => {
      mockPush(...a);
    },
    replace: jest.fn(),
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
const KITCHEN = uuid(201);
const BATH = uuid(202);
const MINE = uuid(101);
const THEIRS = uuid(102);
const flush = () =>
  act(async () => {
    for (let i = 0; i < 40; i += 1) await Promise.resolve();
  });
const section = (id: string, name: string, item_ids: string[] = []) => ({
  id,
  name,
  room_type: null,
  item_ids,
});
const sections = (list: ReturnType<typeof section>[], unsorted: string[] = []): Sections => ({
  board_id: BOARD,
  sections: list,
  unsorted_item_ids: unsorted,
  rooms_to_add: 0,
  collage: [],
});
const TWO = sections([section(KITCHEN, 'Kitchen', [MINE]), section(BATH, 'Bath')], [THEIRS]);

type Handler = (o?: RequestOpts) => unknown;
let routes: Record<string, Handler> = {};
const features = async (...on: string[]) => {
  routes['GET /app/features'] = () => ({
    flags: Object.fromEntries(on.map((k) => [k, { state: 'on', missing: [] }])),
  });
  await refreshFeatures();
};
const writes = () =>
  mockRequest.mock.calls
    .filter(([, o]) => o?.method && o.method !== 'GET')
    .map(([p, o]) => [o?.method, p.replace(`/boards/${BOARD}`, ''), o?.body]);
const press = async (name: string | RegExp) => {
  fireEvent.press(screen.getByRole('button', { name }));
  await flush();
};
beforeEach(() => {
  mockPush.mockReset();
  mockRequest.mockReset();
  routes = {};
  mockRequest.mockImplementation((path, o) => {
    const hit = routes[`${o?.method ?? 'GET'} ${path}`];
    if (!hit) return Promise.reject(new Error(`unexpected ${path}`));
    try {
      return Promise.resolve(hit(o));
    } catch (err) {
      return Promise.reject(err instanceof Error ? err : new Error(String(err)));
    }
  });
});
afterEach(() => resetFeatures());

describe('useBoardSections', () => {
  const changed = jest.fn();
  const stale = jest.fn();
  function Host({ start, offline = false }: { start: Sections; offline?: boolean }) {
    const { useState } = jest.requireActual<typeof ReactModule>('react');
    const { Pressable, Text } = jest.requireActual<typeof NativeModule>('react-native');
    const [now, setNow] = useState(start);
    const arrange = useBoardSections({
      boardId: BOARD,
      sections: now,
      offline,
      onStale: stale,
      onChange: (next) => {
        changed(next);
        setNow(next);
      },
    });
    return (
      <>
        <Pressable accessibilityRole="button" onPress={() => arrange.move(MINE)}>
          <Text>move it</Text>
        </Pressable>
        <Pressable accessibilityRole="button" onPress={arrange.manage}>
          <Text>manage them</Text>
        </Pressable>
        {arrange.sheets}
      </>
    );
  }
  const show = async (start: Sections, open: string, offline = false) => {
    changed.mockReset();
    stale.mockReset();
    wrap(
      <ToastProvider>
        <Host start={start} offline={offline} />
      </ToastProvider>,
    );
    await press(open);
  };

  it('moves an item to a section, marks where it is now, and Undo puts it back', async () => {
    const moved = sections([section(KITCHEN, 'Kitchen'), section(BATH, 'Bath', [MINE])], [THEIRS]);
    let answer = moved;
    routes[`POST /boards/${BOARD}/items/move`] = () => answer;
    await show(TWO, 'move it');
    expect(screen.getByLabelText('Kitchen, It is here now')).toBeTruthy();
    expect(screen.getByLabelText('Unsorted, 1 item')).toBeTruthy();
    fireEvent.press(screen.getByTestId(`move-to-section-${BATH}`));
    await flush();
    expect(changed).toHaveBeenCalledWith(moved);
    expect(screen.getByText('Moved to Bath')).toBeTruthy();
    answer = TWO;
    await press('Undo');
    expect(writes()).toEqual([
      ['POST', '/items/move', { item_ids: [MINE], section_id: BATH }],
      ['POST', '/items/move', { item_ids: [MINE], section_id: KITCHEN }],
    ]);
  });

  it('can take it out of every section; choosing where it already is sends nothing', async () => {
    routes[`POST /boards/${BOARD}/items/move`] = () => TWO;
    await show(TWO, 'move it');
    fireEvent.press(screen.getByTestId(`move-to-section-${KITCHEN}`));
    await flush();
    expect(writes()).toEqual([]);
    await press('move it');
    fireEvent.press(screen.getByTestId('move-to-section-unsorted'));
    await flush();
    expect(writes()).toEqual([['POST', '/items/move', { item_ids: [MINE], section_id: null }]]);
    expect(screen.getByText('Moved to Unsorted')).toBeTruthy();
  });

  it('a board that changed meanwhile is read again', async () => {
    routes[`POST /boards/${BOARD}/items/move`] = () => {
      throw new ApiError('NOT_FOUND', 404, 'r');
    };
    await show(TWO, 'move it');
    fireEvent.press(screen.getByTestId(`move-to-section-${BATH}`));
    await flush();
    expect(screen.getByText('This board has changed. Here it is now.')).toBeTruthy();
    expect(stale).toHaveBeenCalledTimes(1);
  });

  it('adds, renames, orders and removes sections', async () => {
    routes[`POST /boards/${BOARD}/sections`] = () => TWO;
    routes[`PATCH /boards/${BOARD}/sections/${BATH}`] = () => TWO;
    routes[`PATCH /boards/${BOARD}/sections/${KITCHEN}`] = () => TWO;
    routes[`DELETE /boards/${BOARD}/sections/${KITCHEN}`] = () => sections([section(BATH, 'Bath')]);
    await show(TWO, 'manage them');
    fireEvent.changeText(screen.getByLabelText('New section name'), ' Lights ');
    await press('Add a section');
    await press('Move Bath up');
    expect(screen.getByLabelText('Move Kitchen up').props.accessibilityState).toMatchObject({
      disabled: true,
    });
    await press(/^Rename or remove Kitchen/);
    fireEvent.changeText(screen.getByLabelText('Section name'), 'Wet kitchen');
    await press('Save name');
    await press(/^Rename or remove Kitchen/);
    await press('Remove section');
    // Asked first, with what happens to what is in it.
    expect(screen.getByText('Its item stays on the board, unsorted.')).toBeTruthy();
    expect(writes()).toHaveLength(3);
    await press('Yes, remove it');
    expect(writes()).toEqual([
      ['POST', '/sections', { name: 'Lights' }],
      ['PATCH', `/sections/${BATH}`, { position: 0 }],
      ['PATCH', `/sections/${KITCHEN}`, { name: 'Wet kitchen' }],
      ['DELETE', `/sections/${KITCHEN}`, undefined],
    ]);
    expect(screen.queryByTestId(`section-row-${KITCHEN}`)).toBeNull();
  });

  it("the keyboard's own key adds the section too", async () => {
    let asked = 0;
    routes[`POST /boards/${BOARD}/sections`] = () => {
      asked += 1;
      return TWO;
    };
    await show(TWO, 'manage them');
    const field = screen.getByLabelText('New section name');
    fireEvent(field, 'submitEditing');
    expect(asked).toBe(0);
    fireEvent.changeText(field, 'Lights');
    fireEvent(field, 'submitEditing');
    await act(async () => {});
    expect(asked).toBe(1);
  });

  it('says why a change was refused and keeps the words', async () => {
    let rule = 'name_taken';
    routes[`POST /boards/${BOARD}/sections`] = () => {
      throw new ApiError('VALIDATION_FAILED', 400, 'r', { field: 'name', rule });
    };
    await show(TWO, 'manage them');
    fireEvent.changeText(screen.getByLabelText('New section name'), 'Bath');
    await press('Add a section');
    expect(screen.getByText('This board already has a section with that name.')).toBeTruthy();
    expect(screen.getByLabelText('New section name').props.value).toBe('Bath');
    rule = 'too_many';
    await press('Add a section');
    expect(screen.getByText('A board can have up to 12 sections.')).toBeTruthy();
  });

  it('at 12 sections there is no way to add one; an older board keeps its 14', async () => {
    const many = Array.from({ length: 14 }, (_, i) => section(uuid(300 + i), `Part ${i + 1}`));
    await show(sections(many), 'manage them');
    expect(screen.getByTestId('sections-full')).toBeTruthy();
    expect(screen.queryByLabelText('New section name')).toBeNull();
    expect(screen.getByTestId(`section-row-${uuid(313)}`)).toBeTruthy();
    expect(screen.getByLabelText('Move Part 14 up').props.accessibilityState).toMatchObject({
      disabled: false,
    });
  });

  it('offline: nothing can be changed, and it says so', async () => {
    await show(TWO, 'manage them', true);
    expect(screen.getAllByText("You're offline").length).toBeGreaterThan(0);
    expect(screen.getByLabelText('Move Bath up').props.accessibilityState).toMatchObject({
      disabled: true,
    });
  });
});

describe('a shared board', () => {
  const note = (id: string, text: string) => ({
    id,
    board_id: BOARD,
    kind: 'note',
    state: 'ok',
    sort_order: 1,
    idea: null,
    note_text: text,
    swatch: null,
    snapshot: { placeholder_hash: null },
    created_at: '2026-12-19T10:00:00.000Z',
    is_sample: false,
  });
  const person = (n: number, name: string, role: string, status = 'active') => ({
    user_id: uuid(n),
    name,
    role,
    status,
    is_professional: false,
  });
  const open = async (role: string) => {
    routes[`GET /boards/${BOARD}/as-member`] = () => ({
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
      items: [note(MINE, 'Warm lamp'), note(THEIRS, 'Brass taps')],
      palette: [],
      shares: { count: 0 },
    });
    routes[`GET /boards/${BOARD}/added-by`] = () => ({
      board_id: BOARD,
      items: [{ item_id: MINE, name: 'Ravi Iyer', mine: true }],
    });
    routes[`GET /boards/${BOARD}/members`] = () => ({
      board_id: BOARD,
      viewer_role: role,
      members: [
        person(2, 'Asha Iyer', 'owner'),
        person(0xaa, 'Ravi Iyer', role),
        person(3, 'Not Yet', 'viewer', 'invited'),
      ],
    });
    routes[`GET /boards/${BOARD}/sections`] = () => TWO;
    wrap(
      <ToastProvider>
        <MemberBoardScreen boardId={BOARD} />
      </ToastProvider>,
    );
    await flush();
  };

  it('an editor sees the sections, manages them, and moves or removes only what they added', async () => {
    await features('mvx_board_collab', 'mvx_save_v2', 'smc_board_sections');
    routes[`POST /boards/${BOARD}/items/move`] = () => TWO;
    routes[`DELETE /boards/${BOARD}/member-items/${MINE}`] = () => undefined;
    await open('editor');
    const kitchen = screen.getByTestId(`member-board-section-${KITCHEN}`);
    expect(within(kitchen).getByText('Warm lamp')).toBeTruthy();
    expect(
      within(screen.getByTestId('member-board-section-unsorted')).getByText('Brass taps'),
    ).toBeTruthy();
    expect(screen.getByTestId('member-board-sections')).toBeTruthy();
    // One menu: their own item. Pressing it no longer removes the item there and then.
    const menus = screen.getAllByLabelText(/^Item actions/);
    expect(menus).toHaveLength(1);
    fireEvent.press(menus[0]!);
    await flush();
    expect(writes()).toEqual([]);
    fireEvent.press(screen.getByText('Move to a section'));
    await flush();
    fireEvent.press(screen.getByTestId(`move-to-section-${BATH}`));
    await flush();
    expect(writes()).toEqual([['POST', '/items/move', { item_ids: [MINE], section_id: BATH }]]);
    fireEvent.press(screen.getAllByLabelText(/^Item actions/)[0]!);
    fireEvent.press(screen.getByText('Remove your item'));
    await flush();
    expect(writes().at(-1)).toEqual(['DELETE', `/member-items/${MINE}`, undefined]);
  });

  it('a viewer reads the sections and has no way to change them', async () => {
    await features('mvx_board_collab', 'mvx_save_v2', 'smc_board_sections');
    await open('viewer');
    expect(screen.getByTestId(`member-board-section-${KITCHEN}`)).toBeTruthy();
    expect(screen.queryByTestId('member-board-sections')).toBeNull();
    expect(screen.queryByLabelText(/^Item actions/)).toBeNull();
  });

  it('with sections off it is one plain grid and asks for none', async () => {
    await features('mvx_board_collab');
    await open('editor');
    expect(screen.getByText('Warm lamp')).toBeTruthy();
    expect(screen.queryByTestId(`member-board-section-${KITCHEN}`)).toBeNull();
    expect(mockRequest.mock.calls.some(([p]) => p.endsWith('/sections'))).toBe(false);
  });

  it('the header shows who is on it, and opens the people (FR-9)', async () => {
    await features('mvx_board_collab');
    await open('editor');
    const faces = screen.getByTestId('board-faces');
    expect(faces.props.accessibilityLabel).toBe(
      'On this board: Asha Iyer, owner; Ravi Iyer, can edit',
    );
    fireEvent.press(faces);
    await flush();
    expect(screen.getByTestId('member-board-tab-people').props.accessibilityState).toMatchObject({
      selected: true,
    });
  });
});

describe('BoardFaces', () => {
  const people = (n: number): Member[] =>
    Array.from({ length: n }, (_, i) => ({
      user_id: uuid(i + 1),
      name: `Person${i + 1} Rao`,
      role: i === 0 ? 'owner' : 'viewer',
      status: 'active',
      is_professional: false,
    }));

  it('nothing for a board of one; four faces and a count for a crowd, all of them named', () => {
    const { rerender } = wrap(<BoardFaces people={people(1)} onPress={jest.fn()} />);
    expect(screen.queryByTestId('board-faces')).toBeNull();
    rerender(<BoardFaces people={people(5)} onPress={jest.fn()} />);
    expect(screen.queryByText(/^\+/, { includeHiddenElements: true })).toBeNull();
    rerender(<BoardFaces people={people(7)} onPress={jest.fn()} />);
    expect(screen.getByText('+3', { includeHiddenElements: true })).toBeTruthy();
    expect(screen.getByTestId('board-faces').props.accessibilityLabel).toContain('Person7 Rao');
  });
});

describe('Public in the privacy choice (FR-6)', () => {
  const show = async () => {
    routes[`GET /boards/${BOARD}/privacy`] = () => ({
      board_id: BOARD,
      privacy: 'private',
      link_expires_at: null,
    });
    routes[`PUT /boards/${BOARD}/privacy`] = () => {
      throw new ApiError('CANNOT_PUBLISH', 422, 'r');
    };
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
    fireEvent.press(screen.getByTestId('board-privacy-public'));
    await flush();
  };

  it('opens Publish this board while both switches are on, and changes nothing by itself', async () => {
    await features('mvx_publish_v2', 'mvx_member_publish');
    await show();
    expect(mockPush).toHaveBeenCalledWith(`/boards/${BOARD}/publish`);
    expect(writes()).toEqual([]);
    expect(screen.getByTestId('board-privacy-publish')).toBeTruthy();
    expect(screen.queryByText('Publishing opens soon.')).toBeNull();
  });

  it('with one of them off it still says publishing opens soon', async () => {
    await features('mvx_publish_v2');
    await show();
    expect(mockPush).not.toHaveBeenCalled();
    expect(screen.getByText('Publishing opens soon.')).toBeTruthy();
  });
});

describe('saving to a shared board, and what the board says happened', () => {
  it("files the idea in the room's section and says which", async () => {
    routes['GET /boards/shared-with-me'] = () => ({
      data: [
        {
          board_id: BOARD,
          name: 'Our flat',
          owner_name: 'Asha Iyer',
          role: 'editor',
          item_count: 2,
        },
      ],
    });
    routes[`POST /boards/${BOARD}/member-items`] = () => ({
      item: { id: MINE },
      already_present: false,
    });
    routes[`POST /boards/${BOARD}/sections/file-item`] = () => ({
      section: { id: KITCHEN, name: 'Kitchen' },
      created: false,
    });
    wrap(
      <SharedBoardRows
        item={{ kind: 'idea', portfolio_image_id: uuid(9) }}
        offline={false}
        room="kitchen"
      />,
    );
    await flush();
    fireEvent.press(screen.getByTestId(`save-sheet-shared-${BOARD}`));
    await flush();
    expect(writes().at(-1)).toEqual([
      'POST',
      '/sections/file-item',
      { item_id: MINE, room_type: 'kitchen' },
    ]);
    expect(screen.getByText('Added to Kitchen')).toBeTruthy();
  });

  it('the activity line counts ideas and names the section (FR-8)', () => {
    const line = {
      id: uuid(1),
      kind: 'items_added' as const,
      actor_name: 'Asha',
      subject_name: null,
      role: null,
      created_at: '2026-12-19T10:00:00.000Z',
    };
    expect(activityLine({ ...line, count: 3, section_name: 'Kitchen', ideas: true })).toBe(
      'Asha added 3 ideas to Kitchen',
    );
    expect(activityLine({ ...line, count: 1, section_name: null, ideas: true })).toBe(
      'Asha added an idea',
    );
    expect(activityLine({ ...line, count: 2, section_name: 'Bath', ideas: false })).toBe(
      'Asha added 2 items to Bath',
    );
    // An older server sends neither.
    expect(activityLine({ ...line, count: 2 })).toBe('Asha added 2 items');
  });
});
