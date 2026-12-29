// @vitest-environment jsdom
import {
  SURFACE_COPY as C,
  colourName,
  type SurfaceEditsRequest,
  type WorkspaceEdit,
  type WorkspaceProject,
} from '@tatva/contracts';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { seriousViolations } from '@/components/plan-studio/a11y/axe-check';
import { useSurfaceEdit } from './SurfaceEdit';

/**
 * AI-06 on the web: Surfaces and light. Every version, picture and answer is a TEST FIXTURE; no
 * model is called. What matters most: nothing is sent before the count is confirmed, one press is
 * one request, and a lost answer resends the same press.
 */

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock('./workspace-client', async (orig) => ({
  ...(await orig<object>()),
  readFinishes: () => Promise.resolve({ ok: true, status: 200, data: { data: [] } }),
}));

const boards = vi.fn<() => Promise<unknown>>();
const board = vi.fn<(id: string) => Promise<unknown>>();
const fromBoard = vi.fn<(id: string) => Promise<unknown>>();
vi.mock('@/components/canvas/canvas-client', () => ({
  listMoodboards: () => boards(),
  moodboardFromBoard: (id: string) => fromBoard(id),
  readDocument: (id: string) => board(id),
}));

const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const GREEN = '#1e5a46';
const version = (n: number, source: string | null) => ({
  id: ID(n),
  project_id: ID(1),
  number: n,
  kind: 'ai_edit',
  file_id: ID(100 + n),
  original_file_id: ID(100),
  made_with_ai: true,
  run_id: ID(300 + n),
  source_version_id: source,
  note: null,
  is_current: source === null,
  created_at: '2026-12-22T10:00:00.000Z',
});
const base = version(2, null) as WorkspaceProject['versions'][number];
const result = version(3, base.id) as WorkspaceProject['versions'][number];
const seg = (label: string) => ({
  label,
  file_id: ID(91),
  score: 0.9,
  bounds: { x0: 0, y0: 0, x1: 1, y1: 1 },
  hit_grid: { cols: 96, rows: 72, runs: [96 * 72] },
});
const project = (over: Partial<WorkspaceProject> = {}) =>
  ({
    id: ID(1),
    versions: [base, result],
    current_version_id: base.id,
    settings: {},
    runs: [],
    references: [],
    edits_state: 'on',
    edits: [],
    edit_uses: { remaining: 9 },
    limits: { max_concepts: 4, prompt_max_chars: 1000, max_references: 3, edit_feather_px: 8 },
    segments: {
      state: 'ready',
      run_id: ID(90),
      version_id: base.id,
      items: [seg('wall'), seg('floor')],
    },
    ...over,
  }) as unknown as WorkspaceProject;
const done = (close = true) =>
  ({
    id: ID(200),
    base_version_id: base.id,
    status: 'done',
    stage: 'done',
    result_version_id: result.id,
    failure_code: null,
    use_returned: false,
    current_moved: true,
    surfaces: {
      uses: 1,
      changes: ['Walls: emerald'],
      early_light: false,
      colours: [{ surface: 'walls', chosen_hex: GREEN, measured_hex: '#2a6a55', close }],
    },
  }) as unknown as WorkspaceEdit;

const makeWs = () => ({
  startSurfaceEdits: vi.fn<(b: SurfaceEditsRequest) => Promise<unknown>>(() =>
    Promise.resolve({
      ok: true,
      status: 202,
      data: { edit_id: ID(200), run_id: ID(201), uses: 1 },
    }),
  ),
  startSegments: vi.fn(() => Promise.resolve({ ok: true, status: 202, data: { run_id: ID(5) } })),
  select: vi.fn(),
  restore: vi.fn(() => Promise.resolve({ ok: true, status: 200, data: {} })),
});
type Ws = ReturnType<typeof makeWs>;

function Flow({
  p,
  ws,
  online = true,
  moodboards = false,
}: {
  p: WorkspaceProject;
  ws: Ws;
  online?: boolean;
  moodboards?: boolean;
}) {
  const api = useSurfaceEdit({
    ws: ws as unknown as Parameters<typeof useSurfaceEdit>[0]['ws'],
    online,
    withConsent: (run) => run(),
    reloadAi: () => undefined,
    onCompare: () => undefined,
    styleSlug: null,
    moodboards,
  });
  const n = api.nodes(p);
  return (
    <div>
      <button type="button" data-open="" onClick={() => api.start(base)}>
        Open
      </button>
      {n.editor}
      {n.settings}
      {n.footer}
      {n.overlay}
    </div>
  );
}

let root: Root;
let host: HTMLDivElement;
beforeEach(() => {
  window.localStorage.clear();
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});
const settle = () =>
  act(async () => {
    for (let i = 0; i < 10; i += 1) await Promise.resolve();
  });
const q = <T extends HTMLElement>(sel: string) => host.querySelector<T>(sel);
const click = (el: HTMLElement | null) => {
  if (!el) throw new Error('nothing to press');
  act(() => el.click());
};
const press = (action: string) => click(q(`[data-surface-action="${action}"]`));
const named = (name: string) =>
  [...host.querySelectorAll<HTMLElement>('button, [role="radio"]')].find(
    (e) => (e.getAttribute('aria-label') ?? e.textContent?.trim()) === name,
  ) ?? null;
async function open(p = project(), online = true, ws = makeWs()) {
  act(() => root.render(<Flow p={p} ws={ws} online={online} />));
  click(q('[data-open]'));
  await settle();
  return ws;
}
const green = () => click(named(colourName(GREEN)));

describe('AI-06 surfaces and light on the web', () => {
  it('sends nothing before the count is seen and confirmed', async () => {
    const ws = await open();
    green();
    press('preview');
    expect(ws.startSurfaceEdits).not.toHaveBeenCalled();
    expect(q('[data-surface-cost]')?.textContent).toBe('This uses 1 edit. 9 left.');
    press('not-now');
    expect(ws.startSurfaceEdits).not.toHaveBeenCalled();
    press('preview');
    press('make');
    await settle();
    expect(ws.startSurfaceEdits.mock.calls[0]![0]).toMatchObject({
      base_version_id: base.id,
      confirmed_uses: 1,
      surfaces: [{ label: 'walls', colour_hex: GREEN }],
    });
  });

  it('a double click is one request', async () => {
    const ws = await open();
    ws.startSurfaceEdits.mockReturnValue(new Promise(() => undefined));
    green();
    press('preview');
    const make = q('[data-surface-action="make"]')!;
    act(() => {
      make.click();
      make.click();
    });
    await settle();
    expect(ws.startSurfaceEdits).toHaveBeenCalledTimes(1);
  });

  it('a lost answer resends the same body; a refusal does not', async () => {
    const ws = await open();
    ws.startSurfaceEdits.mockResolvedValue({ ok: false, status: 0, code: 'NETWORK', details: {} });
    green();
    press('preview');
    press('make');
    await settle();
    expect(q('[data-surface-note]')?.textContent).toBe(C.lost);
    // A server fault is no clear answer either: the edit may have been taken, so the key stays.
    ws.startSurfaceEdits.mockResolvedValue({ ok: false, status: 500, code: 'X', details: {} });
    press('preview');
    await settle();
    ws.startSurfaceEdits.mockResolvedValue({ ok: false, status: 409, code: 'X', details: {} });
    press('preview');
    await settle();
    const calls = ws.startSurfaceEdits.mock.calls.map((c) => c[0]);
    expect(calls[1]).toEqual(calls[0]);
    expect(calls[2]).toEqual(calls[0]);
    press('preview');
    expect(ws.startSurfaceEdits).toHaveBeenCalledTimes(3);
    press('make');
    await settle();
    expect(ws.startSurfaceEdits.mock.calls[3]![0].nonce).not.toBe(calls[0]!.nonce);
  });

  it('says why it cannot run: offline, no edits left, an area not known', async () => {
    const blocked = () => q('[data-surface-action="preview"]')?.getAttribute('aria-disabled');
    await open(project(), false);
    green();
    expect(blocked()).toBe('true');
    expect(q('#ws-surface-line')?.textContent).toBe(C.offline);
    act(() => root.unmount());
    root = createRoot(host);
    const ws = await open(project({ edit_uses: { remaining: 0 } }));
    green();
    press('preview');
    expect(blocked()).toBe('true');
    expect(q('[data-surface-confirm]')).toBeNull();
    act(() => root.unmount());
    root = createRoot(host);
    await open(project({ segments: undefined }));
    green();
    expect(q('#ws-surface-line')?.textContent).toContain(C.markFirst);
    expect(ws.startSurfaceEdits).not.toHaveBeenCalled();
  });

  it('shows both colours and applies without another run', async () => {
    const ws = await open();
    green();
    press('preview');
    press('make');
    await settle();
    act(() => root.render(<Flow p={project({ edits: [done(false)] })} ws={ws} />));
    await settle();
    expect(ws.select).toHaveBeenCalledWith({ kind: 'version', versionId: result.id });
    expect(host.textContent).toContain(C.youChose);
    expect(host.textContent).toContain(C.cameOutAs);
    expect(host.textContent).toContain(C.label);
    expect(q('[data-surface-result] [data-honesty-kind="ai_concept"]')).not.toBeNull();
    expect(q('[data-surface-different]')).not.toBeNull();
    press('apply');
    await settle();
    expect(ws.restore).toHaveBeenCalledWith(result.id);
    expect(host.textContent).toContain(C.applied);
    expect(ws.startSurfaceEdits).toHaveBeenCalledTimes(1);
  });

  it('Reset goes back and spends nothing; the light says it is early', async () => {
    const ws = await open();
    click(named(C.tabLight));
    expect(q('[data-surface-early]')?.textContent).toBe(C.early);
    click(named(C.times.evening));
    press('preview');
    press('make');
    await settle();
    act(() => root.render(<Flow p={project({ edits: [done()] })} ws={ws} />));
    await settle();
    press('reset');
    expect(ws.select).toHaveBeenLastCalledWith({ kind: 'version', versionId: base.id });
    expect(ws.restore).not.toHaveBeenCalled();
    expect(ws.startSurfaceEdits).toHaveBeenCalledTimes(1);
  });

  it('has no serious accessibility findings', async () => {
    await open();
    expect(await seriousViolations(host)).toEqual([]);
  });
});

describe('AI-06 FR-2 a moodboard gives the colours on the web', () => {
  const RUST = '#aa5533';
  const full = (hexes: string[]) => ({
    ok: true,
    data: {
      document: { id: ID(70), title: 'TEST Calm living' },
      elements: hexes.map((hex) => ({ type: 'swatch', props: { name: 'x', hex } })),
    },
  });
  const start = async (p: WorkspaceProject) => {
    const ws = makeWs();
    act(() => root.render(<Flow p={p} ws={ws} moodboards />));
    click(q('[data-open]'));
    await settle();
    return ws;
  };

  it('offers the moodboard the design came from, and its colour goes on the wall', async () => {
    board.mockResolvedValue(full([RUST]));
    const ws = await start(
      project({
        references: [
          { id: ID(71), role: 'style', analysis: null, source: { document_id: ID(70) } },
        ] as unknown as WorkspaceProject['references'],
      }),
    );
    expect(host.textContent).toContain(C.fromMoodboard('TEST Calm living'));
    expect(await seriousViolations(host)).toEqual([]);
    click(named(colourName(RUST)));
    press('preview');
    press('make');
    await settle();
    expect(ws.startSurfaceEdits.mock.calls[0]![0].surfaces).toEqual([
      expect.objectContaining({ label: 'walls', colour_hex: RUST }),
    ]);
  });

  it('offers a choice, and no error, when the moodboard of the design was deleted since', async () => {
    board.mockResolvedValue({ ok: false, status: 404, code: 'NOT_FOUND', details: {} });
    await start(
      project({
        references: [
          { id: ID(71), role: 'style', analysis: null, source: { document_id: ID(70) } },
        ] as unknown as WorkspaceProject['references'],
      }),
    );
    expect(host.textContent).not.toContain(C.moodboardColoursFailed);
    expect(host.textContent).toContain(C.moodboard);
  });

  it('lets the member choose a moodboard after a failed list, and says when it has no colours', async () => {
    boards
      .mockResolvedValueOnce({ ok: false, status: 0, code: 'NETWORK', details: {} })
      .mockResolvedValue({ ok: true, data: { data: [{ id: ID(70), title: 'TEST Calm living' }] } });
    board.mockResolvedValue(full([]));
    await start(project());
    press('moodboard');
    await settle();
    click(q('[data-surface-moodboard] [role="alert"] button'));
    await settle();
    const select = q<HTMLSelectElement>('[data-surface-moodboard] select')!;
    act(() => {
      select.value = ID(70);
      select.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await settle();
    expect(host.textContent).toContain(C.moodboardNoColours);
  });

  it('offers a board made from a design too, and opens it as a moodboard when chosen', async () => {
    boards.mockResolvedValue({
      ok: true,
      data: { data: [], board_stubs: [{ board_id: ID(80), title: 'TEST From a design' }] },
    });
    fromBoard
      .mockResolvedValueOnce({ ok: false, status: 0, code: 'NETWORK', details: {} })
      .mockResolvedValue({ ok: true, data: { document_id: ID(81), skipped: [] } });
    board.mockResolvedValue(full([]));
    await start(project());
    press('moodboard');
    await settle();
    const choose = async () => {
      const select = q<HTMLSelectElement>('[data-surface-moodboard] select')!;
      act(() => {
        select.value = ID(80);
        select.dispatchEvent(new Event('change', { bubbles: true }));
      });
      await settle();
    };
    await choose();
    expect(q('[data-surface-moodboard] [role="alert"]')!.textContent).toBe(
      C.moodboardColoursFailed,
    );
    await choose();
    expect(fromBoard).toHaveBeenLastCalledWith(ID(80));
    expect(board).toHaveBeenLastCalledWith(ID(81));
  });

  it('is not offered while moodboards are off', async () => {
    await open();
    expect(q('[data-surface-moodboard]')).toBeNull();
  });
});
