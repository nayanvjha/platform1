import type { MoodboardFromBoardResult } from '@tatva/contracts';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { BoardCanvasSwitch } from '@/components/canvas/BoardCanvasSwitch';
import { ApiError } from '@/lib/api';
import { MOODBOARD as W } from '@/components/moodboards/copy';
import { MoodboardCard } from '@/components/moodboards/MoodboardCard';
import { MoodboardStartSheet } from '@/components/moodboards/MoodboardStartSheet';
import { moodboardsApi } from './moodboards';

/**
 * MB-01: "New moodboard" says what each kind is, names a first home without leaving the sheet, opens a
 * blank page on its name and says what a board left behind; an old board link says it is a moodboard
 * now; and no words on these screens say "canvas".
 */
const D = '00000000-0000-4000-8000-0000000000d1';
const mockOpened = jest.fn();
const mockEditor = jest.fn();
const mockPush = jest.fn();
const mockReplace = jest.fn();
const mockProjects = jest.fn<Promise<unknown>, []>();
const mockMake = jest.fn<Promise<unknown>, [string]>();
const mockCreate = jest.fn<Promise<unknown>, unknown[]>();
let mockOn: string[] = [];
jest.mock('expo-router', () => ({
  router: {
    push: (...a: unknown[]) => mockPush(...a) as unknown,
    replace: (...a: unknown[]) => mockReplace(...a) as unknown,
    back: jest.fn(),
  },
}));
jest.mock('expo-crypto', () => ({ randomUUID: () => 'key-1' }));
jest.mock('@/lib/features', () => ({
  useFeatures: () => mockOn,
  featureOn: (f: string[], k: string) => f.includes(k),
}));
jest.mock('@/lib/project-spine', () => ({
  spineApi: { projects: () => mockProjects(), create: (n: string) => mockMake(n) },
}));
jest.mock('@/lib/canvas/api', () => ({
  canvasDocsApi: { create: (...a: unknown[]) => mockCreate(...a) },
  canvasForBoard: () => Promise.resolve(null),
}));
jest.mock('@/components/canvas/CanvasScreen', () => ({
  CanvasScreen: (p: unknown) => mockOpened(p) as null,
}));
jest.mock('@/components/editor/BoardEditorScreen', () => ({
  BoardEditorScreen: (p: unknown) => mockEditor(p) as null,
}));
const fromBoard = jest.spyOn(moodboardsApi, 'fromBoard');
const result = (skipped: MoodboardFromBoardResult['skipped'] = []) => ({
  document_id: D,
  created: true,
  skipped,
});
const inPhone = (ui: React.ReactElement) =>
  render(
    <SafeAreaProvider
      initialMetrics={{
        frame: { x: 0, y: 0, width: 390, height: 844 },
        insets: { top: 47, left: 0, right: 0, bottom: 34 },
      }}
    >
      {ui}
    </SafeAreaProvider>,
  );
const stub = {
  kind: 'board_stub' as const,
  board_id: 'b1',
  title: 'Old board',
  room_type: null,
  item_count: 2,
  updated_at: '2026-12-17T10:00:00.000Z',
};
const start = async (o: { offline?: boolean } = {}) => {
  inPhone(
    <MoodboardStartSheet
      visible
      onClose={() => undefined}
      projectId={null}
      boards={[stub]}
      offline={o.offline ?? false}
    />,
  );
  await act(async () => void (await Promise.resolve()));
};
const home = { id: 'p1', name: 'Our flat', role: 'owner', invite_id: null };

beforeEach(() => {
  jest.clearAllMocks();
  mockOpened.mockReturnValue(null);
  mockEditor.mockReturnValue(null);
  mockOn = ['canvas_phone', 'mvx_moodboard_entry'];
  mockProjects.mockResolvedValue({ data: [home] });
  mockCreate.mockResolvedValue({ id: D });
  fromBoard.mockResolvedValue(result());
});

describe('New moodboard', () => {
  it('says where it is saved, has a line for each way to start, and explains the kinds on request', async () => {
    await start();
    expect(await screen.findByText(W.savingTo('Our flat'))).toBeTruthy();
    expect(screen.getByLabelText(`${W.blank}. ${W.blankLine}`)).toBeTruthy();
    expect(screen.getByLabelText(`${W.fromBoard}. ${W.fromBoardLine}`)).toBeTruthy();
    expect(screen.queryByText(/template/i)).toBeNull();
    expect(screen.queryByTestId('moodboard-kinds')).toBeNull();
    fireEvent.press(screen.getByText(W.kindsTitle));
    expect(screen.getByTestId('moodboard-kinds')).toBeTruthy();
    for (const k of W.kinds) expect(screen.getByText(new RegExp(k.line))).toBeTruthy();
  });

  it('a blank one opens on its name', async () => {
    await start();
    fireEvent.press(await screen.findByLabelText(`${W.blank}. ${W.blankLine}`));
    await waitFor(() =>
      expect(mockPush).toHaveBeenCalledWith({
        pathname: '/canvases/[id]',
        params: { id: D, name: '1' },
      }),
    );
    expect(mockCreate.mock.calls[0]!.slice(0, 2)).toEqual([W.untitled, 'p1']);
  });

  // MB-01 FR-1 with MB-08: the row is there only while Tatva AI suggestions are on.
  it('"With Tatva AI" makes a page that opens on the Tatva AI brief, and is absent while it is off', async () => {
    const row = `${W.withAi}. ${W.withAiLine}`;
    for (const on of [[], ['mvx_moodboard_assist'], ['canvas_interior_tools']]) {
      mockOn = ['canvas_phone', 'mvx_moodboard_entry', ...on];
      await start();
      await screen.findByLabelText(`${W.blank}. ${W.blankLine}`);
      expect(screen.queryByLabelText(row)).toBeNull();
      screen.unmount();
    }
    // The starting brief is not asked first: the Tatva AI brief asks for the room itself.
    mockOn = ['mvx_moodboard_brief', 'mvx_moodboard_assist', 'canvas_interior_tools'];
    await start();
    fireEvent.press(await screen.findByLabelText(row));
    await waitFor(() =>
      expect(mockPush).toHaveBeenCalledWith({
        pathname: '/canvases/[id]',
        params: { id: D, assist: '1' },
      }),
    );
    expect(mockCreate).toHaveBeenCalledTimes(1);
    expect(mockCreate.mock.calls[0]!.slice(0, 2)).toEqual([W.untitled, 'p1']);
  });

  it('with no home yet, one is named here once and the moodboard goes there', async () => {
    mockProjects.mockResolvedValue({ data: [] });
    mockMake.mockResolvedValue({ id: 'p9', name: 'My home' });
    await start();
    expect((await screen.findByLabelText(W.homeName)).props.value).toBe('My home');
    fireEvent.press(screen.getByText(W.homeContinue));
    fireEvent.press(screen.getByTestId('moodboard-first-home'));
    expect(await screen.findByText(W.savingTo('My home'))).toBeTruthy();
    expect(mockMake).toHaveBeenCalledTimes(1);
    fireEvent.press(screen.getByLabelText(`${W.blank}. ${W.blankLine}`));
    await waitFor(() => expect(mockCreate).toHaveBeenCalled());
    expect(mockCreate.mock.calls[0]![1]).toBe('p9');
  });

  it('projects that did not load can be tried again; a new home is not offered in their place', async () => {
    mockProjects.mockRejectedValue(new Error('down'));
    await start();
    expect(await screen.findByText(W.projectsFailed)).toBeTruthy();
    expect(screen.queryByLabelText(W.homeName)).toBeNull();
  });

  it('offline it says why nothing can be started', async () => {
    await start({ offline: true });
    expect(await screen.findByText(W.offlineCreate)).toBeTruthy();
  });

  it('names what the board left behind, with the reason, then opens it', async () => {
    fromBoard.mockResolvedValue(
      result([
        { placement_id: 'a', reason: 'item_gone', title: 'Blue lamp' },
        { placement_id: 'b', reason: 'unavailable' },
      ]),
    );
    await start();
    fireEvent.press(await screen.findByLabelText(`${W.fromBoard}. ${W.fromBoardLine}`));
    fireEvent.press(await screen.findByLabelText(/^Old board/));
    expect(await screen.findByText('2 items could not be carried over')).toBeTruthy();
    fireEvent.press(screen.getByText(W.seeWhich));
    expect(screen.getByText(`Blue lamp: ${W.why.item_gone}`)).toBeTruthy();
    expect(screen.getByText(`${W.noName}: ${W.why.unavailable}`)).toBeTruthy();
    expect(mockPush).not.toHaveBeenCalled();
    fireEvent.press(screen.getByText(W.openIt));
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/canvases/[id]', params: { id: D } });
  });
});

describe('an old link to a board page', () => {
  it('says it is now a moodboard, then opens it', async () => {
    inPhone(<BoardCanvasSwitch boardId="b1" />);
    expect(screen.getByText(W.nowMoodboard)).toBeTruthy();
    await waitFor(() => expect(mockOpened).toHaveBeenCalledWith({ id: D }));
    expect(mockEditor).not.toHaveBeenCalled();
  });

  it('when it cannot be made the old page opens under the message, and Open it tries again', async () => {
    fromBoard.mockRejectedValueOnce(new Error('down'));
    inPhone(<BoardCanvasSwitch boardId="b1" />);
    await waitFor(() => expect(mockEditor).toHaveBeenCalledWith({ boardId: 'b1' }));
    expect(screen.getByText(W.nowMoodboard)).toBeTruthy();
    fireEvent.press(screen.getByText(W.openIt));
    await waitFor(() => expect(mockOpened).toHaveBeenCalledWith({ id: D }));
  });

  it("a board that is gone or someone else's goes to its own page, which says so", async () => {
    fromBoard.mockRejectedValueOnce(new ApiError('BOARD_NOT_FOUND', 404, 'r'));
    inPhone(<BoardCanvasSwitch boardId="b1" />);
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/boards/b1'));
    expect(mockEditor).not.toHaveBeenCalled();
  });
});

it('a card says when a picture on it was made with Tatva AI', () => {
  render(
    <MoodboardCard
      card={{
        kind: 'document',
        key: 'd',
        id: D,
        title: 'Den',
        projectId: null,
        count: 1,
        updatedAt: new Date().toISOString(),
        shared: false,
        preview: { document_id: D, file_ids: [], swatches: ['#eae4d8'], tatva_ai: true },
      }}
      onPress={() => undefined}
    />,
  );
  expect(screen.getByText(W.madeWithAi)).toBeTruthy();
  expect(screen.getByRole('button').props.accessibilityLabel).toMatch(/made with Tatva AI$/);
});

it('AC-4: no words on the moodboard screens say canvas', () => {
  const src = join(__dirname, '..');
  const files = (dir: string): string[] =>
    readdirSync(dir).flatMap((n) => {
      const p = join(dir, n);
      return statSync(p).isDirectory() ? files(p) : [p];
    });
  // The old list keeps its words: it shows only while the Moodboards entry is off. The home hero and
  // `copy.ts` are the community home (HZ-01), not a moodboard.
  const other = /(\.test\.tsx?|CanvasListScreen\.tsx|CanvasHero\.tsx|canvas\/copy\.ts)$/;
  const said: string[] = [];
  for (const f of ['components/canvas', 'components/moodboards', 'app/canvases']
    .flatMap((d) => files(join(src, d)))
    .filter((p) => /\.tsx?$/.test(p) && !other.test(p))) {
    const code = readFileSync(f, 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/(^|\s)\/\/.*$/gm, '');
    // A sentence or a title: "canvas" beside a space, or a capital "Canvas" alone in quotes. An
    // arrow (`=>`) is not the end of a tag, so what follows it is code.
    const words = [
      ...code.matchAll(/(['"`])((?:(?!\1)[^\n\\]|\\.)*)\1/g),
      ...code.matchAll(/(?<!=)(>)([^<>{}]+)</g),
    ].map((m) => m[2]!);
    for (const w of words)
      if (/(^|\s)canvas(es)?([\s.,?!]|$)/i.test(w.trim()) && (/\s/.test(w.trim()) || /^C/.test(w)))
        said.push(`${f.slice(src.length)}: ${w.trim().slice(0, 80)}`);
  }
  expect(said).toEqual([]);
});
