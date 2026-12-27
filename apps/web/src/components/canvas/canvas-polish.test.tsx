// @vitest-environment jsdom
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { seriousViolations } from '@/components/plan-studio/a11y/axe-check';

/** SMC-15: the polished chrome and the switch that holds it back. Every id and name is a TEST FIXTURE. */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// Konva draws to a real canvas, which jsdom has not got: the chrome needs only a stage that answers.
vi.mock('konva', () => {
  const answers: Record<string, unknown> = {
    scaleX: 1,
    x: 0,
    y: 0,
    width: 800,
    height: 600,
    getChildren: [],
    nodes: [],
    find: [],
  };
  class Node {
    constructor() {
      return new Proxy(this, {
        get: (_t, k) => () => (typeof k === 'string' && k in answers ? answers[k] : undefined),
      });
    }
  }
  return { default: new Proxy({}, { get: () => Node }) };
});

const client = vi.hoisted(() => ({
  readDocument: vi.fn(),
  listThreads: vi.fn(),
  sendOps: vi.fn(),
  importCandidates: vi.fn(),
  listShares: vi.fn(),
  listVersions: vi.fn(),
  startExport: vi.fn(),
  readExport: vi.fn(),
  listBoardBriefs: vi.fn(),
  listRoomImages: vi.fn(),
  importInto: vi.fn(),
  fillFromBoard: vi.fn(),
}));
vi.mock('./canvas-client', async (real) => ({ ...(await real<object>()), ...client }));
const live = vi.hoisted(() => ({ status: 'off', others: [] as object[] }));
vi.mock('./realtime', async (real) => ({
  ...(await real<object>()),
  useRealtimeCanvas: () => ({
    status: live.status,
    access: 'edit',
    others: live.others,
    unsynced: 0,
    send: vi.fn(),
    setPresence: vi.fn(),
  }),
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock('./templates/use-boards', () => ({ useBoards: () => [{ id: 'b', name: 'My board' }] }));
const flags = vi.hoisted(() => ({ on: [] as string[] }));
vi.mock('@/lib/site-features', () => ({
  readAppFeatures: () =>
    Promise.resolve({ flags: Object.fromEntries(flags.on.map((k) => [k, { state: 'on' }])) }),
}));

import CanvasPage from '@/app/site/canvas/[id]/page';
import { CanvasEditor, type CanvasFeatures } from './CanvasEditor';
import { ModalBox } from './ModalBox';

const ID = '00000000-0000-4000-8000-000000000001';
const ok = (data: unknown) => Promise.resolve({ ok: true, data });
const ALL: CanvasFeatures = {
  export: true,
  comments: true,
  sharing: true,
  realtime: true,
  templates: true,
};
const TEXT = {
  id: '00000000-0000-4000-8000-000000000002',
  parent_id: null,
  type: 'text',
  z: 1,
  x: 0,
  y: 0,
  w: 100,
  h: 40,
  rotation: 0,
  locked: false,
  props: { text: 'Hello', size: 'm', colour: 'ink' },
};
const JOB = { id: ID, status: 'rendering', stage: null, progress: 40, format: 'pdf' };

let host: HTMLDivElement;
let root: Root;
const tick = (ms = 0) => act(() => new Promise((r) => setTimeout(r, ms)));
const open = async (polish: boolean, elements: object[] = [], features = ALL, interior = true) => {
  client.readDocument.mockReturnValue(
    ok({
      document: { title: 'Living room', role: 'owner', project_id: null, version: 1 },
      elements,
    }),
  );
  act(() =>
    root.render(<CanvasEditor id={ID} interior={interior} features={{ ...features, polish }} />),
  );
  await tick(20);
  await tick(20);
};
const byId = (id: string) => host.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const named = (scope: ParentNode, name: string) =>
  [...scope.querySelectorAll('button')].find(
    (b) => (b.getAttribute('aria-label') ?? b.textContent ?? '').trim() === name,
  )!;
const click = (el: Element) => act(() => (el as HTMLElement).click());
const names = (sel: string) =>
  [...host.querySelectorAll(`${sel} button`)].map(
    (b) => b.getAttribute('aria-label') ?? b.textContent?.trim(),
  );
const stage = () => byId('canvas-stage')!;
/** What nobody may read while the live editing service is not there (AC-V3-03). */
const LIVE = /real[- ]?time|live edit|\blive\b|edit(ing)? together|at the same time|are editing/i;

beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  live.status = 'off';
  live.others = [];
  client.listThreads.mockReturnValue(ok({ data: [], unread_count: 0 }));
  client.sendOps.mockReturnValue(new Promise(() => undefined));
  client.importCandidates.mockReturnValue(ok({ data: [] }));
  client.listShares.mockReturnValue(ok({ data: [] }));
  client.listVersions.mockReturnValue(ok({ data: [] }));
  client.listBoardBriefs.mockReturnValue(ok({ items: [] }));
  client.listRoomImages.mockReturnValue(ok({ items: [] }));
  client.importInto.mockReturnValue(ok({ elements: [], version: 2, merged: false }));
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.clearAllMocks();
});

describe('with the switch off', () => {
  it('the editor is as it was', async () => {
    await open(false);
    expect(names('header')).toEqual([
      'Undo',
      'Redo',
      'Zoom out',
      'Zoom in',
      'Fit',
      'Grid',
      'Snap',
      'Shortcuts',
      'Add',
      'Templates',
      'Present',
      'Comments',
      'Versions',
      'Export',
      'Share',
    ]);
    expect(names('nav')).toHaveLength(10);
    expect(host.querySelector('nav')!.textContent).toBe('');
    expect(named(host, 'Undo').title).toBe('Undo (Mod+Z)');
    expect(named(host, 'Zoom in').title).toBe('');
    expect(host.querySelector('[role="toolbar"] [role="status"]')!.textContent).toBe('Saved');
    for (const t of ['canvas-first', 'canvas-side', 'canvas-panels', 'canvas-skeleton'])
      expect(byId(t)).toBeNull();
    click(byId('canvas-share')!);
    expect(byId('share-words')).toBeNull();
  });
  it('a canvas on its way shows no skeleton', () => {
    client.readDocument.mockReturnValue(new Promise(() => undefined));
    act(() => root.render(<CanvasEditor id={ID} features={ALL} />));
    expect(byId('canvas-skeleton')).toBeNull();
  });
  it('the page hands the switch on, and only when it is on', async () => {
    const props = async () =>
      (await CanvasPage({ params: Promise.resolve({ id: ID }) })).props as {
        features: CanvasFeatures;
      };
    flags.on = ['canvas_web'];
    expect((await props()).features.polish).toBe(false);
    flags.on = ['canvas_web', 'smc_canvas_polish'];
    expect((await props()).features.polish).toBe(true);
  });
});

// MB-01 FR-1 with MB-08: `/canvas/{id}?do=assist`, from "With Tatva AI" in the start sheet.
it('a moodboard started with Tatva AI opens on its brief, only while the switch is on', async () => {
  const both = ['canvas_web', 'mvx_moodboard_assist', 'canvas_interior_tools'];
  client.readDocument.mockReturnValue(
    ok({
      document: { title: 'Living room', role: 'owner', project_id: null, version: 1 },
      elements: [],
    }),
  );
  const asked = async (search: Record<string, string>, on: string[]) => {
    flags.on = on;
    const el = await CanvasPage({
      params: Promise.resolve({ id: ID }),
      searchParams: Promise.resolve(search),
    });
    act(() => root.render(el));
    await tick(20);
    await tick(20);
    return byId('assist-dialog');
  };
  expect(await asked({ do: 'assist' }, ['canvas_web'])).toBeNull();
  act(() => root.render(null));
  expect(await asked({}, both)).toBeNull();
  act(() => root.render(null));
  expect(await asked({ do: 'assist' }, both)).not.toBeNull();
});

// SMC-26: `/canvas/{id}?do=plan`, from "Convert to plan" on a project or from a shared link.
describe('a link that asks for the plan', () => {
  const page = async (search?: Record<string, string>, on = PLAN, project: string | null = ID) => {
    flags.on = on;
    client.readDocument.mockReturnValue(
      ok({
        document: { title: 'Living room', role: 'owner', project_id: project, version: 1 },
        elements: [TEXT],
      }),
    );
    const el = await CanvasPage({
      params: Promise.resolve({ id: ID }),
      ...(search ? { searchParams: Promise.resolve(search) } : {}),
    });
    act(() => root.render(el));
    await tick(20);
    await tick(20);
  };
  const PLAN = ['canvas_web', 'smc_journey', 'board_brief', 'plan_generation', 'image_generate'];
  const OUT = '00000000-0000-4000-8000-0000000000f1';

  it('opens the board brief and changes nothing on the canvas, until the member opens it', async () => {
    client.listRoomImages.mockReturnValue(
      ok({
        items: [
          {
            run_id: ID,
            mine: true,
            outputs: [{ output_id: OUT, placed: false }],
            element_ids: [],
            words_only_ids: [],
          },
        ],
      }),
    );
    await page({ do: 'plan' });
    expect(byId('brief-make')).not.toBeNull();
    expect(byId('canvas-brief')!.getAttribute('aria-pressed')).toBe('true');
    expect(client.listRoomImages).toHaveBeenCalled();
    expect(client.importInto).not.toHaveBeenCalled();
    click(byId('canvas-brief')!);
    expect(byId('brief-make')).toBeNull();
    click(byId('canvas-brief')!);
    await tick(20);
    expect(client.importInto).toHaveBeenCalledTimes(1);
  });

  it('the page offers "Plan this" by the switch the server names, and only with the links on', async () => {
    const plans = async (on: string[]) => {
      flags.on = on;
      const el = await CanvasPage({ params: Promise.resolve({ id: ID }) });
      return (el.props as { features: CanvasFeatures }).features.planThis;
    };
    vi.stubEnv('PLAN_STUDIO', 'on');
    expect(await plans(PLAN)).toBe(true);
    expect(await plans(PLAN.filter((k) => k !== 'smc_journey'))).toBe(false);
    expect(await plans(PLAN.filter((k) => k !== 'plan_generation'))).toBe(false);
    vi.stubEnv('PLAN_STUDIO', 'off');
    expect(await plans(PLAN)).toBe(false);
    vi.unstubAllEnvs();
  });

  it('is ignored for anything else asked, and while a switch is off', async () => {
    for (const [search, on] of [
      [undefined, PLAN],
      [{ do: 'delete' }, PLAN],
      [{ do: 'plan' }, PLAN.filter((k) => k !== 'smc_journey')],
      [{ do: 'plan' }, PLAN.filter((k) => k !== 'board_brief')],
    ] as const) {
      await page(search, [...on]);
      expect(byId('brief-make')).toBeNull();
      act(() => root.render(<div />));
    }
    // A canvas outside any project has nothing to plan from.
    await page({ do: 'plan' }, PLAN, null);
    expect(byId('brief-make')).toBeNull();
  });
});

describe('with the switch on', () => {
  it('names the tools on the rail and keeps pointing, undo and zoom on top', async () => {
    await open(true, [TEXT]);
    const rail = host.querySelector('nav')!;
    expect([...rail.querySelectorAll('button')].map((b) => b.textContent)).toEqual([
      'Add',
      'Templates',
      'Frame',
      'Text',
      'Sticky note',
      'Rectangle',
      'Ellipse',
      'Line',
      'Arrow',
      'Comment',
    ]);
    expect(names('header').slice(0, 7)).toEqual([
      'Undo',
      'Redo',
      'Select (V)',
      'Hand (pan) (H)',
      'Zoom out',
      'Zoom in',
      'Fit',
    ]);
    expect(named(host, 'Undo').title).toBe('Undo (Ctrl+Z)');
    expect(named(host, 'Zoom in').title).toBe('Zoom in (Ctrl+=)');
    for (const b of host.querySelectorAll('header button')) {
      if (b.querySelector('svg')) expect((b as HTMLElement).title).not.toBe('');
      expect((b as HTMLElement).title).not.toContain('Mod');
    }
  });
  it('says the save state beside the title', async () => {
    await open(true, [TEXT]);
    expect(host.querySelector('header h1 + [role="status"]')!.textContent).toBe('Saved');
  });
  it('shows the shape of a page while it loads', async () => {
    client.readDocument.mockReturnValue(new Promise(() => undefined));
    act(() => root.render(<CanvasEditor id={ID} features={{ ...ALL, polish: true }} />));
    expect(byId('canvas-skeleton')!.textContent).toContain('Loading the moodboard');
    expect(byId('canvas-first')).toBeNull();
    await open(true, [TEXT]);
    act(() => root.render(<CanvasEditor key="2" id={ID} features={{ ...ALL, polish: true }} />));
    await tick(20);
    expect(byId('canvas-skeleton')).toBeNull();
  });
  it('an empty canvas offers a first step, and each one works', async () => {
    await open(true);
    const first = () => byId('canvas-first')!;
    expect([...first().querySelectorAll('button')].map((b) => b.textContent)).toEqual([
      'Import',
      'Add text',
      'Add swatch',
    ]);
    click(named(first(), 'Import'));
    expect(client.importCandidates).toHaveBeenLastCalledWith(ID, 'collections');
    click(named(first(), 'Add swatch'));
    expect(client.importCandidates).toHaveBeenLastCalledWith(ID, 'catalogue');
    click(named(first(), 'Add text'));
    expect(byId('canvas-first')).toBeNull();
    const box = host.querySelector('textarea[aria-label="Edit text"]');
    expect(box).toBe(document.activeElement);
    click(named(host, 'Undo'));
    act(() => (box as HTMLElement | null)?.blur());
  });
  it('closing a text box whose item has gone does no harm', async () => {
    const failed = vi.fn((e: ErrorEvent) => e.preventDefault());
    window.addEventListener('error', failed);
    await open(true);
    click(named(byId('canvas-first')!, 'Add text'));
    const box = host.querySelector('textarea')!;
    expect(box).toBeTruthy();
    // Undone while its words were open: the box outlives the item.
    click(named(host, 'Undo'));
    expect(host.querySelector('textarea')).toBe(box);
    act(() => {
      box.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
    });
    window.removeEventListener('error', failed);
    expect(failed).not.toHaveBeenCalled();
    expect(host.querySelector('textarea')).toBeNull();
  });

  it('a canvas with something on it, or one that may only be read, offers none', async () => {
    await open(true, [TEXT]);
    expect(byId('canvas-first')).toBeNull();
  });
  it('a canvas without the interior tools offers no swatch', async () => {
    await open(true, [], ALL, false);
    expect(named(byId('canvas-first')!, 'Add swatch')).toBeUndefined();
  });
  it('Layers, Comments and Versions are tabs of one panel', async () => {
    await open(true, [TEXT]);
    const side = byId('canvas-side')!;
    const tab = (n: string) =>
      [...side.querySelectorAll<HTMLElement>('[role="tab"]')].find((t) => t.textContent === n)!;
    expect(tab('Layers').getAttribute('aria-selected')).toBe('true');
    expect(side.hasAttribute('data-open')).toBe(false);
    click(tab('Comments'));
    expect(byId('comments-panel')).not.toBeNull();
    expect(side.hasAttribute('data-open')).toBe(true);
    click(tab('Versions'));
    expect(byId('versions-panel')).not.toBeNull();
    click(tab('Layers'));
    expect(side.querySelector('aside')!.getAttribute('aria-label')).toBe('Layers');
    // Add has its own heading, so the tabs step back until it closes.
    click(byId('canvas-add')!);
    expect(side.querySelector('[role="tablist"][aria-label="Moodboard panels"]')).toBeNull();
    click(named(byId('import-panel')!, 'Close'));
    expect(tab('Layers')).toBeDefined();
    expect(document.activeElement).toBe(stage());
  });
  it('on a narrow window a button opens the panel, says what is new, and closes it', async () => {
    client.listThreads.mockReturnValue(ok({ data: [], unread_count: 2 }));
    await open(true, [TEXT]);
    const b = byId('canvas-panels')!;
    expect(b.textContent).toBe('Layers and comments (2 new)');
    expect(b.getAttribute('aria-expanded')).toBe('false');
    click(b);
    expect(byId('canvas-side')!.hasAttribute('data-open')).toBe(true);
    click(named(byId('canvas-side')!, 'Close'));
    expect(byId('canvas-side')!.hasAttribute('data-open')).toBe(false);
    expect(document.activeElement).toBe(stage());
  });
  it('promises nothing live while the service is not there', async () => {
    await open(true, [TEXT]);
    click(byId('canvas-share')!);
    expect(byId('share-words')!.textContent).toBe(
      'People you invite can view or comment. Changes appear when they reopen the moodboard.',
    );
    expect(byId('share-dialog')!.contains(document.activeElement)).toBe(true);
    expect(byId('canvas-live')).toBeNull();
    const words = [
      host.textContent,
      ...[...host.querySelectorAll('[title],[aria-label]')].flatMap((e) => [
        e.getAttribute('title'),
        e.getAttribute('aria-label'),
      ]),
    ].join(' ');
    expect(words).not.toMatch(LIVE);
    expect(await seriousViolations(host)).toEqual([]);
    click(named(byId('share-dialog')!, 'Done'));
    expect(document.activeElement).toBe(stage());
  });
  it('shows faces only while live editing is really there', async () => {
    live.others = [{ clientId: 7, name: 'Asha', colour: 'sage', cursor: null, selection: [] }];
    live.status = 'paused';
    await open(true, [TEXT]);
    expect(byId('canvas-live')!.querySelector('[aria-label="Asha"]')).toBeNull();
    live.status = 'live';
    act(() =>
      root.render(<CanvasEditor id={ID} features={{ ...ALL, polish: true, export: false }} />),
    );
    expect(byId('canvas-live')!.querySelector('[aria-label="Asha"]')).not.toBeNull();
  });
});

// QA-07 FR-9: each dialog says `aria-modal`, so the keyboard stays in it whatever the polish switch says.
describe('a dialog by keyboard', () => {
  const press = (key: string, shiftKey = false) => {
    const e = new KeyboardEvent('keydown', { key, shiftKey, bubbles: true, cancelable: true });
    act(() => void document.activeElement!.dispatchEvent(e));
    return e;
  };
  const start = async (button: string) => {
    await open(false, [TEXT]);
    const opener = byId(button)!;
    act(() => opener.focus());
    click(opener);
    await tick(20);
    return opener;
  };
  it.each([
    ['canvas-export', 'export-dialog'],
    ['canvas-share', 'share-dialog'],
  ])('%s: the focus moves in, stays in, and goes back on Escape', async (button, id) => {
    const opener = await start(button);
    const dialog = byId(id)!;
    expect(dialog.contains(document.activeElement)).toBe(true);
    const stops = [...dialog.querySelectorAll<HTMLElement>('button, input')].filter(
      (e) =>
        !e.matches(':disabled') &&
        !(e instanceof HTMLInputElement && e.type === 'radio' && !e.checked),
    );
    act(() => stops.at(-1)!.focus());
    expect(press('Tab').defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(stops[0]);
    expect(press('Tab', true).defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(stops.at(-1));
    press('Escape');
    expect(byId(id)).toBeNull();
    expect(document.activeElement).toBe(opener);
  });
});

it('a dialog keeps the keyboard when the button that had it is switched off or goes away', () => {
  const close = vi.fn();
  const show = (inside: ReactNode) =>
    act(() =>
      root.render(
        <ModalBox labelledBy="t" testId="box" onClose={close}>
          <h2 id="t">Title</h2>
          {inside}
        </ModalBox>,
      ),
    );
  for (const after of [<button key="b" disabled />, null]) {
    show(<button key="b" data-testid="go" />);
    act(() => byId('go')!.focus());
    expect(document.activeElement).toBe(byId('go'));
    show(after);
    expect(document.activeElement).toBe(byId('box'));
  }
  act(() => {
    document.activeElement!.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
    );
  });
  expect(close).toHaveBeenCalledTimes(1);
});

describe('the export dialog', () => {
  it('shows the progress in figures, outlives a missed read, and a failure can be tried again', async () => {
    await open(true, [TEXT]);
    click(byId('canvas-export')!);
    const dialog = byId('export-dialog')!;
    expect(document.activeElement).toBe(dialog);
    vi.useFakeTimers();
    client.startExport.mockReturnValue(ok(JOB));
    client.readExport
      .mockReturnValueOnce(Promise.resolve({ ok: false, code: 'NETWORK', details: {} }))
      .mockReturnValueOnce(ok({ ...JOB, status: 'failed', progress: 60, error_code: null }));
    await act(() => {
      named(dialog, 'Export').click();
      return Promise.resolve();
    });
    expect(dialog.textContent).toContain(', 40%');
    await act(() => vi.advanceTimersByTimeAsync(1500));
    expect(dialog.textContent).toContain(', 40%');
    await act(() => vi.advanceTimersByTimeAsync(1500));
    vi.useRealTimers();
    expect(dialog.textContent).toContain('The export failed. Try again.');
    await act(() => {
      named(dialog, 'Try again').click();
      return Promise.resolve();
    });
    expect(client.startExport).toHaveBeenCalledTimes(2);
    expect(byId('export-dialog')).not.toBeNull();
  });
  it('stops asking when the progress cannot be read, says so, and asks again on a press', async () => {
    await open(false, [TEXT]);
    click(byId('canvas-export')!);
    const dialog = byId('export-dialog')!;
    vi.useFakeTimers();
    client.startExport.mockReturnValue(ok(JOB));
    client.readExport.mockReset().mockResolvedValue({ ok: false, code: 'UNKNOWN', details: {} });
    await act(() => {
      named(dialog, 'Export').click();
      return Promise.resolve();
    });
    for (let i = 0; i < 40; i += 1) await act(() => vi.advanceTimersByTimeAsync(1500));
    expect(client.readExport).toHaveBeenCalledTimes(20);
    const LOST = 'We cannot see how this export is doing. It may still finish.';
    expect(dialog.textContent).toContain(LOST);
    // Signed out, not allowed or gone: one answer is enough.
    for (const status of [401, 403, 404]) {
      client.readExport
        .mockReset()
        .mockResolvedValue({ ok: false, status, code: 'UNKNOWN', details: {} });
      await act(() => {
        named(dialog, 'Check again').click();
        return Promise.resolve();
      });
      expect(dialog.textContent).not.toContain(LOST);
      for (let i = 0; i < 4; i += 1) await act(() => vi.advanceTimersByTimeAsync(1500));
      expect(client.readExport).toHaveBeenCalledTimes(1);
      expect(dialog.textContent).toContain(LOST);
    }
    client.readExport.mockReturnValue(
      ok({ ...JOB, status: 'failed', progress: 60, error_code: null }),
    );
    await act(() => {
      named(dialog, 'Check again').click();
      return Promise.resolve();
    });
    await act(() => vi.advanceTimersByTimeAsync(1500));
    vi.useRealTimers();
    expect(dialog.textContent).toContain('The export failed. Try again.');
  });
});

describe('filling from a board', () => {
  const PLACE = {
    ...TEXT,
    id: '00000000-0000-4000-8000-000000000003',
    type: 'frame',
    props: { slot: { kind_hint: 'image', order: 0, placeholder: true } },
  };
  const PICTURE = {
    ...TEXT,
    id: '00000000-0000-4000-8000-000000000004',
    type: 'image',
    parent_id: PLACE.id,
    version: 2,
    file_id: null,
    props: { file_id: 'f' },
  };
  const fill = async (elements: object[]) => {
    client.fillFromBoard.mockImplementation((_d: string, _b: string, apply: boolean) =>
      ok({
        assignments: [{ slot_id: PLACE.id, item_id: 'i' }],
        slots_left: 0,
        result: apply ? { version: 2, merged: false, elements } : null,
      }),
    );
    await open(false, [PLACE]);
    click(named(host, 'Templates'));
    const panel = host.querySelector('section[aria-label="Fill from a board"]')!;
    const board = panel.querySelector('select')!;
    act(() => {
      board.value = 'b';
      board.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await tick();
    click(named(panel, 'Fill from board'));
    await tick();
    return panel;
  };

  it('offers Undo for the step the fill made, and for nothing else', async () => {
    const made = await fill([PICTURE]);
    expect(made.textContent).toContain('Filled from your board.');
    expect(named(made, 'Undo')).toBeTruthy();
    act(() => root.unmount());
    root = createRoot(host);
    // Nothing changed here, so the step on top, if any, is the person's own.
    const same = await fill([]);
    expect(client.fillFromBoard).toHaveBeenLastCalledWith(ID, 'b', true);
    expect(named(same, 'Undo')).toBeUndefined();
  });
});
