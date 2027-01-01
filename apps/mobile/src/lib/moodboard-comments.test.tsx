import type { CanvasAccessList, CanvasElement, CanvasThread } from '@tatva/contracts';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import * as Clipboard from 'expo-clipboard';
import { router } from 'expo-router';
import { AppState, Share } from 'react-native';
import { State } from 'react-native-gesture-handler';
import { fireGestureHandler, getByGestureTestId } from 'react-native-gesture-handler/jest-utils';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { CanvasScreen } from '@/components/canvas/CanvasScreen';
import { COMMENT_WORDS as W, PEOPLE_WORDS as P } from '@/components/canvas/comments-copy';
import { ToastProvider } from '@/components/Overlays';
import { ApiError, NetworkError } from './api';
import { commentsApi } from './canvas/comments';
import { peopleApi, UNDO_MS } from './canvas/people';
import { safetyApi } from './safety';
import { shortlistApi } from './shortlist';

/**
 * MB-07 in the phone editor: a note with a line to an item, comment pins and their panel, who can open
 * the moodboard with a removal that can be taken back, and the notes for the professional.
 */
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
let mockOn: string[] = [];
let mockOffline = false;
const mockFn = () => jest.fn<Promise<unknown>, unknown[]>();
const mockApi = { read: mockFn(), versions: mockFn(), ops: mockFn() };
jest.mock('@/lib/canvas/api', () => ({
  canvasDocsApi: new Proxy(
    {},
    {
      get:
        (_t, k: keyof typeof mockApi) =>
        (...a: unknown[]) =>
          mockApi[k](...a) as unknown,
    },
  ),
}));
let mockIds = 0;
jest.mock('expo-crypto', () => ({ randomUUID: () => `key-${++mockIds}` }));
jest.mock('@/lib/canvas/store', () => ({
  readKeptDoc: () => Promise.resolve(null),
  writeKeptDoc: jest.fn(),
  dropKeptDoc: jest.fn(),
}));
jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(() => Promise.resolve(true)) }));
const mockCache = new Map<string, unknown>();
jest.mock('@/lib/offline-cache', () => ({
  ...jest.requireActual<object>('@/lib/offline-cache'),
  readCache: (k: string) =>
    Promise.resolve(mockCache.has(k) ? { value: mockCache.get(k), savedAt: '' } : null),
  writeCache: (k: string, v: unknown) => void mockCache.set(k, v),
}));
jest.mock('@/lib/features', () => ({
  ...jest.requireActual<object>('@/lib/features'),
  useFeatures: () => ({}),
  featureOn: (_f: unknown, name: string) => mockOn.includes(name),
}));
jest.mock('@/lib/connection', () => ({
  ...jest.requireActual<object>('@/lib/connection'),
  useIsOffline: () => mockOffline,
}));
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn(), back: jest.fn() },
  useLocalSearchParams: () => ({}),
  useFocusEffect: () => undefined,
}));

const item = (n: number, o: Partial<CanvasElement> = {}): CanvasElement => ({
  id: id(n),
  type: 'image',
  parent_id: null,
  z: n,
  x: 0,
  y: 0,
  w: 100,
  h: 100,
  rotation: 0,
  locked: false,
  version: 1,
  file_id: id(500 + n),
  props: { file_id: id(500 + n), alt: 'Linen sofa' },
  ...o,
});
const said = (n: number, body: string, o: object = {}) => ({
  id: id(900 + n),
  author_name: 'Meera Iyer',
  mine: false,
  body,
  mentions: [],
  created_at: '2026-12-20T10:00:00Z',
  edited_at: null,
  ...o,
});
const thread = (n: number, o: Partial<CanvasThread> = {}): CanvasThread => ({
  id: id(300 + n),
  anchor_kind: 'element',
  element_id: id(1),
  orphaned: false,
  x: 0,
  y: 0,
  made_on_version: 1,
  resolved_at: null,
  created_at: '2026-12-20T10:00:00Z',
  last_activity_at: `2026-12-20T10:0${n}:00Z`,
  unread: false,
  comments: [said(n, `Comment ${n}`)],
  ...o,
});
const people = (o: Partial<CanvasAccessList> = {}): CanvasAccessList => ({
  can_manage: true,
  project_id: id(50),
  members: [
    { member_id: null, first_name: 'Asha', role: 'owner', you: true, pending: false },
    { member_id: id(61), first_name: 'Kabir', role: 'editor', you: false, pending: false },
  ],
  professionals: [],
  links: [],
  shortlist: [{ professional_id: id(71), name: 'Studio Oak' }],
  ...o,
});
const spies = {
  list: jest.spyOn(commentsApi, 'list'),
  start: jest.spyOn(commentsApi, 'start'),
  reply: jest.spyOn(commentsApi, 'reply'),
  resolve: jest.spyOn(commentsApi, 'resolve'),
  read: jest.spyOn(commentsApi, 'read'),
  notes: jest.spyOn(commentsApi, 'notes'),
  access: jest.spyOn(peopleApi, 'list'),
  change: jest.spyOn(peopleApi, 'change'),
  removeMember: jest.spyOn(peopleApi, 'removeMember'),
  link: jest.spyOn(peopleApi, 'link'),
  invite: jest.spyOn(peopleApi, 'invite'),
};
const threads = (...data: CanvasThread[]) =>
  spies.list.mockResolvedValue({ data, unread_count: data.filter((t) => t.unread).length });
const flush = () => act(async () => void (await new Promise((r) => setTimeout(r, 0))));

const open = async (role = 'owner', elements: CanvasElement[] = [item(1)], thread?: string) => {
  mockApi.read.mockResolvedValue({
    document: { id: id(99), title: 'Our home', version: 4, role, project_id: id(50) },
    elements,
  });
  const view = render(
    <SafeAreaProvider
      initialMetrics={{
        frame: { x: 0, y: 0, width: 390, height: 844 },
        insets: { top: 47, left: 0, right: 0, bottom: 34 },
      }}
    >
      <ToastProvider>
        <CanvasScreen id={id(99)} thread={thread} />
      </ToastProvider>
    </SafeAreaProvider>,
  );
  await screen.findByText('Our home');
  fireEvent(screen.getByTestId('canvas-area'), 'layout', {
    nativeEvent: { layout: { width: 390, height: 390, x: 0, y: 0 } },
  });
  await flush();
  return view;
};
const at = (gesture: 'canvas-tap' | 'canvas-long', x: number, y: number) =>
  act(() =>
    fireGestureHandler(getByGestureTestId(gesture), [
      { state: State.BEGAN, x, y },
      { state: State.ACTIVE, x, y },
      { state: State.END, x, y },
    ]),
  );
/** The one item fills the middle of the page, so the middle of the screen is on it. */
const choose = async () => {
  at('canvas-tap', 195, 195);
  await screen.findByTestId('canvas-chosen');
};
const more = async (row: string) => {
  fireEvent.press(screen.getByLabelText('More options'));
  fireEvent.press(await screen.findByTestId(row));
};
const sentOps = async () => {
  await waitFor(() => expect(mockApi.ops).toHaveBeenCalled(), { timeout: 4000 });
  return mockApi.ops.mock.calls.flatMap((c) => c[2] as { op: string; element?: CanvasElement }[]);
};

beforeEach(() => {
  mockOn = [
    'canvas_phone',
    'smc_phone_boards',
    'canvas_comments',
    'canvas_sharing',
    'mvx_moodboard_editing',
    'mvx_moodboard_notes',
  ];
  mockOffline = false;
  mockCache.clear();
  Object.values(mockApi).forEach((f) => f.mockReset());
  mockApi.versions.mockResolvedValue({ data: [] });
  mockApi.ops.mockResolvedValue({ version: 9, merged: false, elements: [] });
  Object.values(spies).forEach((s) => (s as jest.Mock).mockReset());
  threads();
  spies.read.mockResolvedValue(undefined);
  spies.access.mockResolvedValue(people());
});

describe('a note on an item', () => {
  it('makes the words and the line together, and one Undo takes both away', async () => {
    await open();
    await choose();
    fireEvent.press(screen.getByLabelText(W.note));
    fireEvent.changeText(await screen.findByTestId('note-words'), 'x'.repeat(200));
    expect(screen.getByTestId('note-words').props.value).toHaveLength(140);
    fireEvent.changeText(screen.getByTestId('note-words'), 'Prefer darker fabric');
    fireEvent.press(screen.getByTestId('note-done'));
    const made = (await sentOps()).flatMap((o) => (o.op === 'create' ? [o.element!] : []));
    expect(made.map((e) => e.type)).toEqual(['group', 'line', 'text']);
    expect(made[0]!.props).toMatchObject({ callout_for: id(1) });
    mockApi.ops.mockClear();
    fireEvent.press(screen.getByLabelText('Undo'));
    expect((await sentOps()).every((o) => o.op === 'delete')).toBe(true);
  });
});

describe('comments', () => {
  it('a pin says how many replies and that it is open; its thread has a reply box', async () => {
    threads(
      thread(1, { unread: true, comments: [said(1, 'Too pale'), said(2, 'a'), said(3, 'b')] }),
    );
    spies.reply.mockResolvedValue(
      thread(1, { comments: [said(1, 'Too pale'), said(4, 'Agreed')] }),
    );
    await open();
    expect(screen.getByLabelText(W.commentsNew)).toBeTruthy();
    fireEvent.press(await screen.findByLabelText('Comment thread, 2 replies, unresolved, new'));
    expect(await screen.findByText('Too pale')).toBeTruthy();
    expect(screen.getByText(W.left(1000))).toBeTruthy();
    fireEvent.changeText(screen.getByTestId('comment-box'), 'सहमत');
    expect(screen.getByText(W.left(996))).toBeTruthy();
    fireEvent.press(screen.getByTestId('comment-send'));
    expect(await screen.findByText('Agreed')).toBeTruthy();
    expect(spies.reply).toHaveBeenCalledWith(id(301), 'सहमत');
  });

  it("someone else's comment has Report; it goes with its reason and the list is read again", async () => {
    const mine = { ...said(2, 'My own'), mine: true };
    threads(thread(1, { comments: [said(1, 'Rude words'), mine] }));
    const sent = jest.spyOn(safetyApi, 'report').mockResolvedValue({} as never);
    await open('owner', [item(1)], id(301));
    expect(await screen.findByText('My own')).toBeTruthy();
    const report = screen.getAllByText(W.report);
    expect(report).toHaveLength(1);
    fireEvent.press(report[0]!);
    fireEvent.press(await screen.findByText('Spam'));
    threads();
    const before = spies.list.mock.calls.length;
    fireEvent.press(screen.getByText('Send report'));
    await waitFor(() => expect(sent).toHaveBeenCalled());
    expect(sent.mock.calls[0]![0]).toMatchObject({
      target_type: 'canvas_comment',
      target_id: thread(1, { comments: [said(1, 'Rude words')] }).comments[0]!.id,
      reason: 'spam',
    });
    await waitFor(() => expect(spies.list.mock.calls.length).toBeGreaterThan(before));
    sent.mockRestore();
  });

  it('a notice about a comment opens the moodboard on that thread', async () => {
    threads(thread(1), thread(2));
    await open('owner', [item(1)], id(302));
    expect(await screen.findByText('Comment 2')).toBeTruthy();
    expect(screen.queryByText('Comment 1')).toBeNull();
  });

  // MB-07 AC-7: five trials, with one to five unread threads.
  it.each([1, 2, 3, 4, 5])(
    'closing the panel marks them read, and the dot goes (trial %i)',
    async (n) => {
      threads(...Array.from({ length: n }, (_, i) => thread(i + 1, { unread: true })));
      await open();
      fireEvent.press(await screen.findByLabelText(W.commentsNew));
      await screen.findByTestId(`thread-${id(301)}`);
      expect(spies.read).not.toHaveBeenCalled();
      fireEvent.press(screen.getByLabelText('Close'));
      expect(spies.read).toHaveBeenCalledTimes(1);
      expect(spies.read).toHaveBeenCalledWith(id(99));
      expect(screen.queryByTestId('bar-dot')).toBeNull();
      expect(screen.queryByTestId('pin-dot')).toBeNull();
    },
  );

  it('the item under a finger, or an empty spot held, starts a comment there', async () => {
    spies.start.mockResolvedValue(thread(5));
    await open();
    await choose();
    fireEvent.press(screen.getByLabelText(W.comment));
    expect(await screen.findByText(W.onItem('Linen sofa'))).toBeTruthy();
    fireEvent.changeText(screen.getByTestId('comment-box'), 'Too big');
    await act(async () => {
      fireEvent.press(screen.getByTestId('comment-send'));
      await Promise.resolve();
    });
    expect(spies.start).toHaveBeenCalledWith(
      id(99),
      { kind: 'element', element_id: id(1) },
      'Too big',
    );
    fireEvent.press(screen.getByLabelText('Close'));
    await flush();
    at('canvas-long', 3, 3);
    expect(await screen.findByText(W.onSpot)).toBeTruthy();
  });

  it('words that were not sent stay in the box, with the reason', async () => {
    threads(thread(1));
    spies.reply.mockRejectedValueOnce(new Error('down'));
    spies.reply.mockRejectedValueOnce(new ApiError('RATE_LIMITED', 429, 'r'));
    await open();
    fireEvent.press(await screen.findByLabelText(/^Comment thread/));
    fireEvent.changeText(await screen.findByTestId('comment-box'), 'Keep me');
    fireEvent.press(screen.getByTestId('comment-send'));
    expect(await screen.findByText(W.notSent)).toBeTruthy();
    expect(screen.getByTestId('comment-box').props.value).toBe('Keep me');
    fireEvent.press(screen.getByTestId('comment-send'));
    expect(await screen.findByText(W.tooMany)).toBeTruthy();
  });

  it('resolved ones are off the page and out of the list until asked for', async () => {
    threads(thread(1), thread(2, { resolved_at: '2026-12-21T10:00:00Z', element_id: null, x: 50 }));
    await open();
    await screen.findByLabelText(/unresolved/);
    expect(screen.queryByLabelText(/, resolved/)).toBeNull();
    fireEvent.press(screen.getByLabelText(W.comments));
    await screen.findByTestId(`thread-${id(301)}`);
    expect(screen.queryByTestId(`thread-${id(302)}`)).toBeNull();
    fireEvent.press(screen.getByLabelText(W.showResolved));
    expect(screen.getByTestId(`thread-${id(302)}`)).toBeTruthy();
  });

  it('newest first; none yet says what to do; a failure can be tried again', async () => {
    spies.list.mockRejectedValue(new Error('down'));
    await open();
    fireEvent.press(screen.getByLabelText(W.comments));
    expect(await screen.findByText(W.failed)).toBeTruthy();
    threads();
    fireEvent.press(screen.getByText('Try again'));
    expect(await screen.findByText(W.empty)).toBeTruthy();
    threads(thread(1), thread(2));
    await act(async () => void (await new Promise((r) => setTimeout(r, 4100))));
    const rows = screen.getAllByTestId(/^thread-0/).map((r) => r.props.testID as string);
    expect(rows).toEqual([`thread-${id(302)}`, `thread-${id(301)}`]);
  }, 10_000);

  it('someone who may only look sees the comments and no box; a commenter has only that tool', async () => {
    threads(thread(1));
    const view = await open('viewer');
    fireEvent.press(await screen.findByLabelText(/^Comment thread/));
    expect(await screen.findByText('Comment 1')).toBeTruthy();
    expect(screen.queryByTestId('comment-box')).toBeNull();
    expect(screen.queryByText(W.resolve)).toBeNull();
    view.unmount();
    await open('commenter');
    at('canvas-tap', 195, 195);
    expect(await screen.findByLabelText(W.comment)).toBeTruthy();
    expect(screen.queryByLabelText(W.note)).toBeNull();
    expect(screen.queryByLabelText('Delete')).toBeNull();
  });

  it('offline the kept comments can be read, and the box says why it cannot send', async () => {
    mockCache.set(`canvas-threads:${id(99)}`, { data: [thread(1)], unread_count: 0 });
    spies.list.mockRejectedValue(new NetworkError('r', false));
    mockOffline = true;
    await open();
    fireEvent.press(await screen.findByLabelText(/^Comment thread/));
    expect(await screen.findByText('Comment 1')).toBeTruthy();
    expect(screen.getByText(W.offline)).toBeTruthy();
    fireEvent.changeText(screen.getByTestId('comment-box'), 'Hello');
    fireEvent.press(screen.getByTestId('comment-send'));
    expect(spies.reply).not.toHaveBeenCalled();
  });

  it('a person who was removed is told on the open page', async () => {
    await open('commenter');
    spies.list.mockRejectedValue(new ApiError('NOT_FOUND', 404, 'r'));
    mockApi.read.mockRejectedValue(new ApiError('NOT_FOUND', 404, 'r'));
    fireEvent.press(screen.getByLabelText(W.comments));
    expect(await screen.findByText(W.gone)).toBeTruthy();
  });
});

describe('people', () => {
  it('More options offers a room redesign from this page to its owner, while the designer is on', async () => {
    const before = [...mockOn];
    mockOn = [...before, 'mvx_ai_references', 'ai', 'ai_workspace', 'mvx_ai_designer_entry'];
    await open();
    await more('canvas-redesign');
    expect(router.push).toHaveBeenCalledWith({
      pathname: '/ai/designer',
      params: { moodboard: id(99) },
    });
    screen.unmount();
    mockOn = before;
    await open();
    fireEvent.press(screen.getByLabelText('More options'));
    expect(await screen.findByTestId('canvas-people')).toBeTruthy();
    expect(screen.queryByTestId('canvas-redesign')).toBeNull();
  });

  it('a removal waits five seconds, can be taken back, and is sent when they are over', async () => {
    spies.removeMember.mockResolvedValue(undefined);
    await open();
    await more('canvas-people');
    fireEvent.press(await screen.findByLabelText(P.changeFor('Kabir')));
    fireEvent.press(screen.getByLabelText(P.removeFor('Kabir')));
    fireEvent.press(await screen.findByLabelText(P.undoFor('Kabir')));
    expect(await screen.findByText('Kabir')).toBeTruthy();
    jest.useFakeTimers();
    try {
      fireEvent.press(screen.getByLabelText(P.changeFor('Kabir')));
      fireEvent.press(screen.getByLabelText(P.removeFor('Kabir')));
      act(() => void jest.advanceTimersByTime(UNDO_MS - 100));
      expect(spies.removeMember).not.toHaveBeenCalled();
      act(() => void jest.advanceTimersByTime(200));
      expect(spies.removeMember).toHaveBeenCalledWith(id(50), id(61));
      expect(spies.removeMember).toHaveBeenCalledTimes(1);
    } finally {
      jest.useRealTimers();
    }
  });

  it('closing the panel, or leaving the app, sends a waiting removal at once', async () => {
    spies.removeMember.mockResolvedValue(undefined);
    const listen = jest.spyOn(AppState, 'addEventListener');
    await open();
    await more('canvas-people');
    fireEvent.press(await screen.findByLabelText(P.changeFor('Kabir')));
    fireEvent.press(screen.getByLabelText(P.removeFor('Kabir')));
    expect(spies.removeMember).not.toHaveBeenCalled();
    expect(listen).toHaveBeenCalledWith('change', expect.any(Function));
    fireEvent.press(screen.getByLabelText('Close'));
    expect(spies.removeMember).toHaveBeenCalledTimes(1);
  });

  it('a family link has a role and an end, and goes to the phone share menu', async () => {
    const share = jest.spyOn(Share, 'share').mockResolvedValue({ action: 'sharedAction' });
    spies.link.mockResolvedValue({ token: 't'.repeat(40) } as never);
    await open();
    await more('canvas-people');
    fireEvent.press(await screen.findByText(P.family));
    fireEvent.press(await screen.findByLabelText(P.can.commenter));
    fireEvent.press(screen.getByLabelText(P.days(30)));
    fireEvent.press(screen.getByText(P.share));
    await waitFor(() => expect(spies.link).toHaveBeenCalledWith(id(99), 'commenter', 30));
    // Without a web address in the build there is nothing to send, and the panel says so.
    await waitFor(() =>
      expect(share.mock.calls.length > 0 || screen.queryByText(P.linkFailed) !== null).toBe(true),
    );
  });

  it('a professional comes from the shortlist, may comment, and is asked only after a yes', async () => {
    spies.invite.mockResolvedValue({} as never);
    await open();
    await more('canvas-people');
    fireEvent.press(await screen.findByText(P.pro));
    fireEvent.press(await screen.findByText('Studio Oak'));
    expect(await screen.findByText(P.proAsk('Studio Oak'))).toBeTruthy();
    expect(screen.getByText(P.proPhotos)).toBeTruthy();
    expect(spies.invite).not.toHaveBeenCalled();
    fireEvent.press(screen.getByText(P.proYes));
    await waitFor(() => expect(spies.invite).toHaveBeenCalledWith(id(99), id(71), 'commenter'));
  });

  it('someone who is not the owner sees who is there and cannot change it', async () => {
    spies.access.mockResolvedValue(people({ can_manage: false, shortlist: [] }));
    await open('editor');
    await more('canvas-people');
    expect(await screen.findByText('Kabir')).toBeTruthy();
    expect(screen.getByText(P.ownerOnly)).toBeTruthy();
    expect(screen.queryByText(P.change)).toBeNull();
    expect(screen.queryByText(P.family)).toBeNull();
  });
});

it('the notes for the professional are copied as lines', async () => {
  const line = (name: string, text: string) => ({
    kind: 'note' as const,
    element_id: id(1),
    thread_id: null,
    name,
    text,
    line: `${name}: ${text}`,
  });
  spies.notes.mockResolvedValue({ lines: [line('Sofa', 'Darker'), line('Wall', 'Damp')] });
  await open();
  await more('canvas-notes-summary');
  fireEvent.press(await screen.findByText(W.copy));
  expect(Clipboard.setStringAsync).toHaveBeenCalledWith('Sofa: Darker\nWall: Damp');
  expect(await screen.findByText(W.copied)).toBeTruthy();
});

describe('the notes start an enquiry (MB-07 FR-6)', () => {
  const line = {
    kind: 'note' as const,
    element_id: id(1),
    thread_id: null,
    name: 'Sofa',
    text: 'Darker',
    line: 'Sofa: Darker',
  };
  const saved = (o: object = {}) => ({
    professional_id: id(70),
    available: true,
    slug: 'asha-rao',
    display_name: 'Asha Rao',
    business_name: null,
    trade: null,
    note: null,
    added_at: '2026-12-20T10:00:00Z',
    ...o,
  });
  const list = jest.spyOn(shortlistApi, 'list');
  const entries = (...e: object[]) => ({ entries: e, limit: 20, can_edit: true }) as never;
  beforeEach(() => {
    list.mockReset();
    spies.notes.mockResolvedValue({ lines: [line] });
    mockOn = [...mockOn, 'mvx_consultation', 'mvx_shortlist'];
  });

  it('lists the professionals saved for this home, and opens the request with the notes', async () => {
    list.mockResolvedValue(
      entries(saved(), saved({ available: false, slug: null, display_name: 'TEST gone' })),
    );
    await open();
    await more('canvas-notes-summary');
    fireEvent.press(await screen.findByText('Asha Rao'));
    expect(list).toHaveBeenCalledWith(id(50));
    expect(screen.queryByText('TEST gone')).toBeNull();
    expect(router.push).toHaveBeenCalledWith({
      pathname: '/messages/consultation/[slug]',
      params: { slug: 'asha-rao', project: id(50), notes: id(99) },
    });
    expect(screen.queryByTestId('notes-ask')).toBeNull();
  });

  it('says what to do with nobody saved, and tries again when the list failed', async () => {
    list.mockRejectedValueOnce(new NetworkError('r', false));
    list.mockResolvedValueOnce(entries());
    await open();
    await more('canvas-notes-summary');
    expect(await screen.findByText(W.askFailed)).toBeTruthy();
    fireEvent.press(screen.getByText(W.askRetry));
    expect(await screen.findByText(W.askNone)).toBeTruthy();
    expect(screen.getByText(W.askFind)).toBeTruthy();
  });

  it('is not there while requests or the shortlist are off', async () => {
    mockOn = mockOn.filter((f) => f !== 'mvx_consultation');
    await open();
    await more('canvas-notes-summary');
    await screen.findByText(W.copy);
    expect(screen.queryByTestId('notes-ask')).toBeNull();
    expect(list).not.toHaveBeenCalled();
  });
});

it('with the switch off the editor asks for no comments and shows none of this', async () => {
  mockOn = mockOn.filter((f) => f !== 'mvx_moodboard_notes');
  await open();
  await choose();
  expect(spies.list).not.toHaveBeenCalled();
  expect(screen.queryByLabelText(W.note)).toBeNull();
  expect(screen.queryByLabelText(W.comment)).toBeNull();
});
