// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** MB-01: the web list as "Moodboards" (old boards beside, opened once), and as before when off. */
const DOC = '11111111-1111-4111-8111-111111111111';
const BOARD = '22222222-2222-4222-8222-222222222222';
const doc = {
  id: DOC,
  project_id: null,
  title: 'Living room',
  kind: 'infinite',
  source_board_id: null,
  version: 1,
  role: 'owner',
  element_count: 4,
  updated_at: '2026-12-18T10:00:00.000Z',
};
const client = vi.hoisted(() => ({
  listDocuments: vi.fn(),
  listMoodboards: vi.fn(),
  moodboardFromBoard: vi.fn(),
  createDocument: vi.fn(),
}));
const push = vi.hoisted(() => vi.fn());
const member = vi.hoisted(() => ({ memberFetch: vi.fn() }));
const flat = { id: 'p1', name: 'Our flat', role: 'owner' };
const projects = vi.hoisted(() => ({ now: {} }));
vi.mock('@/lib/member-api', () => member);
vi.mock('./canvas-client', () => client);
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));
vi.mock('./CanvasProjectSelect', () => ({
  CanvasProjectSelect: () => null,
  useCanvasProjects: () => projects.now,
}));
import { CanvasList } from './CanvasList';
import { START } from './MoodboardStart';

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  projects.now = { projects: [flat], chosen: 'p1', setChosen: () => undefined };
  // jsdom has no modal dialogs.
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  client.listDocuments.mockResolvedValue({ ok: true, data: { data: [doc] } });
  client.listMoodboards.mockResolvedValue({
    ok: true,
    data: {
      data: [doc],
      board_stubs: [
        {
          kind: 'board_stub',
          board_id: BOARD,
          title: 'Old kitchen board',
          room_type: 'kitchen',
          item_count: 6,
          updated_at: '2026-12-17T10:00:00.000Z',
        },
      ],
    },
  });
  client.moodboardFromBoard.mockResolvedValue({
    ok: true,
    data: { document_id: DOC, created: true, skipped: [] },
  });
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.clearAllMocks();
});
const show = (moodboard: boolean) =>
  act(async () => {
    root.render(<CanvasList moodboard={moodboard} />);
    await Promise.resolve();
  });

describe('CanvasList as Moodboards', () => {
  it('says moodboard, never canvas, and lists old boards', async () => {
    await show(true);
    expect(client.listMoodboards).toHaveBeenCalledTimes(1);
    expect(client.listDocuments).not.toHaveBeenCalled();
    expect(host.querySelector('h1')!.textContent).toBe('Moodboards');
    expect(host.textContent.toLowerCase()).not.toContain('canvas');
    expect(host.querySelector('[data-testid="moodboard-boards"]')!.textContent).toContain(
      'Old kitchen board',
    );
  });

  it('opens an old board as its moodboard', async () => {
    await show(true);
    const button = host.querySelector<HTMLButtonElement>(
      '[data-testid="moodboard-boards"] button',
    )!;
    await act(async () => {
      button.click();
      await Promise.resolve();
    });
    expect(client.moodboardFromBoard).toHaveBeenCalledWith(BOARD);
    expect(push).toHaveBeenCalledWith(`/canvas/${DOC}`);
  });

  it('off: the old Canvas page, no boards asked for', async () => {
    await show(false);
    expect(client.listMoodboards).not.toHaveBeenCalled();
    expect(host.querySelector('h1')!.textContent).toBe('Canvas');
    expect(host.querySelector('[data-testid="moodboard-boards"]')).toBeNull();
  });

  const press = (words: string | RegExp) =>
    act(async () => {
      const b = [...host.querySelectorAll('button')].find((x) =>
        typeof words === 'string'
          ? x.textContent.trim().startsWith(words)
          : words.test(x.textContent),
      );
      b!.click();
      await new Promise((r) => setTimeout(r, 0));
    });
  const sheet = () => host.querySelector('[data-testid="moodboard-start"]');

  it('New moodboard opens one sheet: where it is saved, the ways to start, and what each kind is', async () => {
    await show(true);
    expect(sheet()).toBeNull();
    await press('New moodboard');
    const words = sheet()!.textContent;
    for (const w of ['Our flat', START.blankLine, START.boardLine, START.helper, START.kindsTitle])
      expect(words).toContain(w);
    expect(words).not.toContain(START.template);
    expect(words.toLowerCase()).not.toContain('canvas');
    client.createDocument.mockResolvedValue({ ok: true, data: { id: DOC } });
    await press(START.blank);
    expect(client.createDocument).toHaveBeenCalledWith('Untitled moodboard', 'p1');
    expect(push).toHaveBeenCalledWith(`/canvas/${DOC}`);
  });

  // MB-01 FR-1 with MB-08: the row is there only while Tatva AI suggestions are on.
  it('"With Tatva AI" makes a page that opens on the Tatva AI brief, and is absent while it is off', async () => {
    await show(true);
    await press('New moodboard');
    expect(sheet()!.textContent).not.toContain(START.withAi);
    await act(async () => {
      root.render(<CanvasList moodboard assist />);
      await Promise.resolve();
    });
    expect(sheet()!.textContent).toContain(START.withAiLine);
    client.createDocument.mockResolvedValue({ ok: true, data: { id: DOC } });
    await press(START.withAi);
    expect(client.createDocument).toHaveBeenCalledWith('Untitled moodboard', 'p1');
    expect(push).toHaveBeenCalledWith(`/canvas/${DOC}?do=assist`);
  });

  it('the Create menu address opens the sheet at once, on Moodboards only', async () => {
    window.history.replaceState(null, '', '/canvas?start=1');
    await show(false);
    expect(sheet()).toBeNull();
    await show(true);
    expect(sheet()).not.toBeNull();
    window.history.replaceState(null, '', '/canvas');
  });

  it('a member with no home names one first, and the moodboard goes there', async () => {
    projects.now = { projects: [], chosen: null, setChosen: () => undefined };
    member.memberFetch.mockResolvedValue({ ok: true, data: { id: 'p9' } });
    client.createDocument.mockResolvedValue({ ok: false, status: 500 });
    await show(true);
    await press('New moodboard');
    expect(sheet()!.textContent).not.toContain(START.blankLine);
    await press(START.homeContinue);
    expect(member.memberFetch.mock.calls[0]![2]).toMatchObject({ body: { name: 'My home' } });
    await press(START.blank);
    expect(client.createDocument).toHaveBeenCalledWith('Untitled moodboard', 'p9');
    expect(sheet()!.querySelector('[role="alert"]')!.textContent).toBe(START.failed);
  });

  it('says which items of a board were left behind before opening it', async () => {
    client.moodboardFromBoard.mockResolvedValue({
      ok: true,
      data: {
        document_id: DOC,
        created: true,
        skipped: [{ placement_id: 'a', reason: 'item_gone', title: 'Blue lamp' }],
      },
    });
    await show(true);
    await press(/Old kitchen board/);
    expect(push).not.toHaveBeenCalled();
    const left = host.querySelector('[data-testid="moodboard-left-behind"]')!;
    expect(left.textContent).toContain('1 item could not be carried over');
    expect(left.textContent).toContain('Blue lamp: removed from the board earlier');
    await press('Open it');
    expect(push).toHaveBeenCalledWith(`/canvas/${DOC}`);
  });

  it('a list that did not load can be tried again', async () => {
    client.listMoodboards.mockResolvedValueOnce({ ok: false, status: 500 });
    await show(true);
    expect(host.querySelector('[role="alert"]')!.textContent).toContain(
      'We could not load your moodboards.',
    );
    await press('Try again');
    expect(host.querySelector('[role="alert"]')).toBeNull();
    expect(host.querySelector('[data-testid="canvas-list"]')).not.toBeNull();
  });
});
