// @vitest-environment jsdom
import {
  MaskSelection as MaskSelectionSchema,
  coverageEstimate,
  encodeHitGrid,
  hitTest,
  validateSelection,
  type MaskSelection,
  type WorkspaceSegments,
} from '@tatva/contracts';
import { act, createElement, useEffect, useReducer, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { seriousViolations } from '@/components/plan-studio/a11y/axe-check';
import type { EditKeepSurface } from '@tatva/contracts';
import { MaskEditor, OutsideMarkLine } from './MaskEditor';
import {
  DEFAULT_WIDTH,
  HISTORY_MAX,
  boxFrom,
  coverageLine,
  decimate,
  editFailureLines,
  editRefusalOf,
  emptyHistory,
  finishStroke,
  historyReducer,
  opsCoverage,
  opsRaster,
  opsToSelection,
  toNormal,
  type MaskHistory,
  type MaskOp,
} from './mask-model';
import { WS } from './workspace-copy';

/**
 * ARD 09 (prompt 09 I.6): the web mask editor. Every picture, segment run and hit grid here is a
 * TEST FIXTURE; nothing is drawn by an AI or sent anywhere. The layer is 400 x 300 on screen over
 * a 1200 x 900 picture, so a screen point (x, y) is the normalised point (x / 400, y / 300).
 */

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const RUN = ID(90);
const BASE = ID(91);

/** A 96 x 72 hit grid that is on inside the normalised box. */
function grid(x0: number, y0: number, x1: number, y1: number) {
  const cols = 96;
  const rows = 72;
  const bits: number[] = [];
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++) {
      const x = (c + 0.5) / cols;
      const y = (r + 0.5) / rows;
      bits.push(x >= x0 && x <= x1 && y >= y0 && y <= y1 ? 1 : 0);
    }
  return encodeHitGrid(bits, cols, rows);
}

const readySegments: WorkspaceSegments = {
  state: 'ready',
  run_id: RUN,
  version_id: BASE,
  items: [
    {
      label: 'sofa',
      file_id: ID(92),
      score: 0.9,
      bounds: { x0: 0.1, y0: 0.5, x1: 0.5, y1: 0.9 },
      hit_grid: grid(0.1, 0.5, 0.5, 0.9),
    },
    {
      label: 'window',
      file_id: ID(93),
      score: 0.8,
      bounds: { x0: 0.6, y0: 0.1, x1: 0.9, y1: 0.4 },
      hit_grid: grid(0.6, 0.1, 0.9, 0.4),
    },
  ],
};

let host: HTMLDivElement;
let root: Root;
const seen: { history: MaskHistory; softEdge: boolean; keep: EditKeepSurface[] } = {
  history: emptyHistory(),
  softEdge: true,
  keep: [],
};
const onWhole = vi.fn();
const onFind = vi.fn();

function Harness({
  segments = null,
  featherPx = 8,
  photo = false,
}: {
  segments?: WorkspaceSegments | null;
  featherPx?: number;
  photo?: boolean;
}) {
  const [history, dispatch] = useReducer(historyReducer, undefined, emptyHistory);
  const [softEdge, setSoftEdge] = useState(true);
  const [keep, setKeep] = useState<EditKeepSurface[]>([]);
  useEffect(() => {
    seen.history = history;
    seen.softEdge = softEdge;
    seen.keep = keep;
  });
  return createElement(
    'div',
    null,
    createElement('input', { 'aria-label': 'TEST FIXTURE field', 'data-field': '' }),
    createElement(MaskEditor, {
      src: '/api/v1/files/test-fixture',
      alt: 'TEST FIXTURE room',
      natural: { w: 1200, h: 900 },
      history,
      dispatch,
      segments,
      baseVersionId: BASE,
      onFindObjects: onFind,
      onWhole,
      featherPx,
      ...(photo
        ? { photoTools: true, softEdge, onSoftEdge: setSoftEdge, keep, onKeep: setKeep }
        : {}),
    }),
  );
}

function mount(
  props: { segments?: WorkspaceSegments | null; featherPx?: number; photo?: boolean } = {},
) {
  act(() => root.render(createElement(Harness, props)));
  const svg = layer();
  svg.getBoundingClientRect = () =>
    ({ left: 0, top: 0, width: 400, height: 300, right: 400, bottom: 300, x: 0, y: 0 }) as DOMRect;
}

beforeEach(() => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  seen.history = emptyHistory();
  seen.softEdge = true;
  seen.keep = [];
  onWhole.mockReset();
  onFind.mockReset();
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const layer = () => host.querySelector<SVGSVGElement>('svg[data-tool]')!;
const pointer = (type: string, x: number, y: number) =>
  act(() => {
    layer().dispatchEvent(
      new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0 }),
    );
  });
const drag = (points: [number, number][]) => {
  const [first, ...rest] = points;
  pointer('pointerdown', first![0], first![1]);
  for (const p of rest) pointer('pointermove', p[0], p[1]);
  const last = points[points.length - 1]!;
  pointer('pointerup', last[0], last[1]);
};
const key = (k: string, mods: Partial<KeyboardEventInit> = {}, target: EventTarget = window) =>
  act(() => {
    target.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, ...mods }));
  });
const button = (label: string) =>
  [...host.querySelectorAll<HTMLButtonElement>('button')].find(
    (b) => b.textContent?.trim() === label,
  )!;
const click = (el: Element) =>
  act(() => {
    (el as HTMLElement).click();
  });
const selection = (): MaskSelection | null => opsToSelection(seen.history.present, RUN);
const tool = () => layer().getAttribute('data-tool');

describe('mask model', () => {
  it('maps a screen point through the fitted picture, clamped to its edge', () => {
    // A 4:3 picture in a 600 x 300 box is 400 wide, centred: 100 px bars at each side.
    const rect = { left: 0, top: 0, width: 600, height: 300 };
    expect(toNormal(100, 0, rect, { w: 1200, h: 900 })).toEqual([0, 0]);
    expect(toNormal(300, 150, rect, { w: 1200, h: 900 })).toEqual([0.5, 0.5]);
    expect(toNormal(50, 400, rect, { w: 1200, h: 900 })).toEqual([0, 1]);
    expect(toNormal(10, 10, { left: 0, top: 0, width: 0, height: 0 }, { w: 1, h: 1 })).toBeNull();
  });

  it('keeps strokes within 2 to 2000 points and boxes inside the picture', () => {
    expect(finishStroke([[0.2, 0.2]])).toEqual([
      [0.2, 0.2],
      [0.2, 0.2],
    ]);
    const many = Array.from({ length: 5001 }, (_, i) => [i / 5001, 0.5] as [number, number]);
    const kept = decimate(many, 2000);
    expect(kept.length).toBeLessThanOrEqual(2000);
    expect(kept[0]).toEqual(many[0]);
    expect(kept[kept.length - 1]).toEqual(many[many.length - 1]);
    expect(boxFrom([0.5, 0.5], [0.5, 0.5])).toBeNull();
    expect(boxFrom([0.8, 0.9], [0.2, 0.1])).toEqual({
      kind: 'box',
      x: 0.2,
      y: 0.1,
      w: 0.6,
      h: 0.8,
    });
  });

  it('history keeps the last 50 changes and a new change drops redo', () => {
    let h = emptyHistory();
    for (let i = 0; i < 60; i++)
      h = historyReducer(h, { type: 'set', ops: [{ kind: 'segment', label: `l${i}` }] });
    expect(h.past).toHaveLength(HISTORY_MAX);
    h = historyReducer(h, { type: 'undo' });
    expect(h.future).toHaveLength(1);
    h = historyReducer(h, { type: 'set', ops: [] });
    expect(h.future).toHaveLength(0);
    expect(historyReducer(h, { type: 'reset' })).toEqual(emptyHistory());
  });

  it('neighbouring strokes share one brush part; more parts make a composite in order', () => {
    const ops: MaskOp[] = [
      {
        kind: 'stroke',
        mode: 'paint',
        width: 0.04,
        points: [
          [0.1, 0.1],
          [0.2, 0.2],
        ],
      },
      {
        kind: 'stroke',
        mode: 'erase',
        width: 0.02,
        points: [
          [0.1, 0.1],
          [0.15, 0.15],
        ],
      },
      { kind: 'box', x: 0.5, y: 0.5, w: 0.2, h: 0.2 },
      { kind: 'segment', label: 'sofa' },
    ];
    const sel = opsToSelection(ops, RUN)!;
    expect(sel.kind).toBe('composite');
    expect(MaskSelectionSchema.safeParse(sel).success).toBe(true);
    if (sel.kind !== 'composite') throw new Error('composite');
    expect(sel.parts.map((p) => p.kind)).toEqual(['brush', 'box', 'segment']);
    // Without a segment run the segment part is left out.
    expect(opsToSelection([ops[3]!], null)).toBeNull();
  });

  it('maps every refusal and failure to its words', () => {
    const r = (status: number, code: string, details: Record<string, unknown> = {}) =>
      editRefusalOf({ status, code, details }).text;
    expect(r(503, 'AI_DISABLED', { reason: 'no_adapter' })).toBe(WS['ws.edit.not_set_up']);
    expect(r(409, 'AI_RUN_IN_PROGRESS')).toBe(WS['ws.edit.busy']);
    expect(r(429, 'AI_LIMIT_REACHED', { reset_at: '2026-11-30T00:00:00.000Z' })).toBe(
      'You have used all your changes for now. More from 30 Nov.',
    );
    const v = (rule: string) => r(400, 'VALIDATION_FAILED', { issues: [{ path: '$', rule }] });
    expect(v('selection_required')).toBe(WS['ws.edit.select_first']);
    expect(v('mask_empty')).toBe(WS['ws.edit.select_first']);
    expect(v('mask_size_mismatch')).toBe(WS['ws.edit.mask_invalid']);
    expect(v('mask_too_large_for_local')).toBe(WS['ws.edit.mask_too_large']);
    expect(editRefusalOf({ status: 403, code: 'AI_CONSENT_REQUIRED', details: {} }).kind).toBe(
      'consent',
    );
    expect(editFailureLines({ failure_code: 'POLICY_BLOCKED', use_returned: true })).toEqual([
      WS['ws.edit.blocked'],
    ]);
    expect(editFailureLines({ failure_code: 'TIMED_OUT', use_returned: true })).toEqual([
      WS['ws.edit.try_again'],
      WS['ws.edit.nothing_used'],
    ]);
    expect(editFailureLines({ failure_code: 'PROVIDER_UNAVAILABLE', use_returned: false })).toEqual(
      [WS['ws.edit.try_again']],
    );
  });
});

describe('MaskEditor', () => {
  it('brush: a drag becomes one paint stroke in normalised picture coordinates', () => {
    mount();
    expect(tool()).toBe('brush');
    drag([
      [40, 30],
      [80, 60],
      [120, 90],
    ]);
    expect(selection()).toEqual({
      kind: 'brush',
      strokes: [
        {
          mode: 'paint',
          width: DEFAULT_WIDTH,
          points: [
            [0.1, 0.1],
            [0.2, 0.2],
            [0.3, 0.3],
          ],
        },
      ],
    });
    expect(validateSelection(selection()!, { aspect: 4 / 3 })).toEqual([]);
    // The preview is drawn from the same geometry: one polyline in the mask.
    expect(host.querySelectorAll('mask polyline')).toHaveLength(1);
  });

  it('eraser, box and lasso by shortcut make a composite in the order drawn', () => {
    mount();
    drag([
      [40, 30],
      [200, 150],
    ]);
    key('e');
    expect(tool()).toBe('eraser');
    drag([
      [40, 30],
      [80, 60],
    ]);
    key('x');
    expect(tool()).toBe('box');
    drag([
      [200, 150],
      [300, 240],
    ]);
    key('l');
    expect(tool()).toBe('lasso');
    drag([
      [40, 150],
      [120, 150],
      [120, 270],
      [40, 270],
    ]);
    const sel = selection()!;
    expect(MaskSelectionSchema.safeParse(sel).success).toBe(true);
    expect(sel).toEqual({
      kind: 'composite',
      parts: [
        {
          kind: 'brush',
          strokes: [
            {
              mode: 'paint',
              width: DEFAULT_WIDTH,
              points: [
                [0.1, 0.1],
                [0.5, 0.5],
              ],
            },
            {
              mode: 'erase',
              width: DEFAULT_WIDTH,
              points: [
                [0.1, 0.1],
                [0.2, 0.2],
              ],
            },
          ],
        },
        { kind: 'box', x: 0.5, y: 0.5, w: 0.25, h: 0.3, mode: 'paint' },
        {
          kind: 'lasso',
          points: [
            [0.1, 0.5],
            [0.3, 0.5],
            [0.3, 0.9],
            [0.1, 0.9],
          ],
          mode: 'paint',
        },
      ],
    });
    key('b');
    expect(tool()).toBe('brush');
  });

  it('undo and redo by button and by Ctrl or Cmd Z, Shift for redo; Clear empties', () => {
    mount();
    drag([
      [40, 30],
      [80, 60],
    ]);
    key('x');
    drag([
      [200, 150],
      [300, 240],
    ]);
    expect(seen.history.present).toHaveLength(2);
    click(button(WS['ws.edit.undo']));
    expect(seen.history.present).toHaveLength(1);
    click(button(WS['ws.edit.redo']));
    expect(seen.history.present).toHaveLength(2);
    key('z', { ctrlKey: true });
    expect(seen.history.present).toHaveLength(1);
    key('z', { metaKey: true });
    expect(seen.history.present).toHaveLength(0);
    expect(button(WS['ws.edit.undo']).disabled).toBe(true);
    key('z', { ctrlKey: true, shiftKey: true });
    key('Z', { metaKey: true, shiftKey: true });
    expect(seen.history.present).toHaveLength(2);
    expect(button(WS['ws.edit.redo']).disabled).toBe(true);
    click(button(WS['ws.edit.clear']));
    expect(seen.history.present).toHaveLength(0);
    click(button(WS['ws.edit.undo']));
    expect(seen.history.present).toHaveLength(2);
  });

  it('Escape cancels the stroke being drawn and keeps the earlier marks', () => {
    mount();
    drag([
      [40, 30],
      [80, 60],
    ]);
    pointer('pointerdown', 200, 150);
    pointer('pointermove', 260, 200);
    key('Escape');
    pointer('pointerup', 300, 240);
    expect(seen.history.present).toHaveLength(1);
  });

  it('shortcuts do nothing while typing in a field', () => {
    mount();
    const field = host.querySelector<HTMLInputElement>('[data-field]')!;
    key('e', {}, field);
    expect(tool()).toBe('brush');
  });

  it('tools are labelled buttons; the size slider sets the brush width', () => {
    mount();
    const toolbar = host.querySelector('[role="toolbar"]')!;
    expect(toolbar.getAttribute('aria-label')).toBe(WS['ws.edit.title']);
    for (const label of [
      'ws.edit.brush',
      'ws.edit.eraser',
      'ws.edit.box',
      'ws.edit.lasso',
    ] as const)
      expect(button(WS[label])).toBeTruthy();
    // No tap tool without ready objects.
    expect(button(WS['ws.edit.tap'])).toBeUndefined();
    click(button(WS['ws.edit.box']));
    expect(tool()).toBe('box');
    expect(host.querySelector('input[type="range"]')).toBeNull();
    click(button(WS['ws.edit.brush']));
    const slider = host.querySelector<HTMLInputElement>('input[type="range"]')!;
    act(() => {
      // eslint-disable-next-line @typescript-eslint/unbound-method
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
      set.call(slider, '120');
      slider.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(slider.getAttribute('aria-valuetext')).toBe(WS['ws.edit.size_large']);
    drag([
      [40, 30],
      [80, 60],
    ]);
    const sel = selection();
    expect(sel?.kind === 'brush' && sel.strokes[0]!.width).toBe(0.12);
  });

  it('the soft edge preview blurs the mask by the stored feather', () => {
    mount({ featherPx: 12 });
    drag([
      [40, 30],
      [80, 60],
    ]);
    const tint = () => host.querySelector('rect[mask]')!;
    expect(tint().hasAttribute('data-feather')).toBe(false);
    click(button(WS['ws.edit.feather']));
    expect(tint().hasAttribute('data-feather')).toBe(true);
    expect(host.querySelector('mask g')!.getAttribute('filter')).toMatch(/^url\(#/);
    expect(host.querySelector('feGaussianBlur')!.getAttribute('stdDeviation')).toBe('6');
    expect(host.textContent).toContain(WS['ws.edit.feather_help']);
  });

  it('"Select whole picture" asks for Lighting', () => {
    mount();
    click(button(WS['ws.edit.select_whole']));
    expect(onWhole).toHaveBeenCalledTimes(1);
  });

  it('tap to select: label toggles and a tap on the picture select objects as segment parts', () => {
    mount({ segments: readySegments });
    expect(host.textContent).toContain(WS['ws.edit.objects']);
    const sofa = host.querySelector<HTMLButtonElement>('[data-label="sofa"]')!;
    expect(sofa.getAttribute('aria-pressed')).toBe('false');
    click(sofa);
    expect(sofa.getAttribute('aria-pressed')).toBe('true');
    expect(selection()).toEqual({ kind: 'segment', segment_run_id: RUN, label: 'sofa' });
    click(button(WS['ws.edit.tap']));
    expect(tool()).toBe('tap');
    // A tap on the window (0.75, 0.25 of the picture).
    pointer('pointerdown', 300, 75);
    pointer('pointerup', 300, 75);
    expect(selection()).toEqual({
      kind: 'composite',
      parts: [
        { kind: 'segment', segment_run_id: RUN, label: 'sofa' },
        { kind: 'segment', segment_run_id: RUN, label: 'window' },
      ],
    });
    // Tapping the sofa again deselects it; undo brings it back.
    pointer('pointerdown', 100, 210);
    pointer('pointerup', 100, 210);
    expect(selection()).toEqual({ kind: 'segment', segment_run_id: RUN, label: 'window' });
    click(button(WS['ws.edit.undo']));
    expect(sofa.getAttribute('aria-pressed')).toBe('true');
  });

  it('tap to select states: off, not set up, none, loading, failed, another version', () => {
    mount({ segments: { state: 'off', run_id: null, version_id: null, items: [] } });
    expect(host.querySelector('[data-segments]')).toBeNull();
    mount({ segments: { state: 'not_set_up', run_id: null, version_id: null, items: [] } });
    expect(host.textContent).toContain(WS['ws.edit.segments_unavailable']);
    // Drawing still works with no segmentation (D-ARD-16).
    drag([
      [40, 30],
      [80, 60],
    ]);
    expect(seen.history.present).toHaveLength(1);
    mount({ segments: { state: 'none', run_id: null, version_id: null, items: [] } });
    click(button(WS['ws.edit.segments_find']));
    expect(onFind).toHaveBeenCalledTimes(1);
    mount({ segments: { state: 'loading', run_id: RUN, version_id: BASE, items: [] } });
    expect(host.querySelector('[data-segments="loading"]')!.textContent).toBe(
      WS['ws.edit.segments_loading'],
    );
    mount({ segments: { state: 'failed', run_id: RUN, version_id: BASE, items: [] } });
    expect(host.textContent).toContain(WS['ws.edit.segments_failed']);
    mount({ segments: { ...readySegments, version_id: ID(99) } });
    expect(host.querySelector('[data-segments="none"]')).not.toBeNull();
    expect(button(WS['ws.edit.tap'])).toBeUndefined();
  });

  it('has no serious or critical axe findings, with and without objects', async () => {
    mount({ segments: readySegments });
    drag([
      [40, 30],
      [80, 60],
    ]);
    click(button(WS['ws.edit.feather']));
    expect(await seriousViolations(host)).toEqual([]);
  });
});

/**
 * AHS-P06.3: the mask canvas finished to doc 23 section 5.3, behind `ahs_photo_tools` (the
 * `photoTools` prop). Every picture, mark and segment here is a TEST FIXTURE.
 */
describe('AHS-P06.3 mask canvas with the photo tools', () => {
  const order = (a: Element, b: Element) =>
    a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING;
  const coverageText = () => host.querySelector('[data-mask-coverage]')?.textContent ?? null;
  const slider = () => host.querySelector<HTMLInputElement>('input[type="range"]')!;

  it('off: renders exactly as before (toolbar under the picture, no new parts)', () => {
    mount({ segments: readySegments });
    expect(host.querySelector('[data-mask-top]')).toBeNull();
    expect(host.querySelector('[data-mask-coverage]')).toBeNull();
    expect(host.querySelector('[data-mask-keep]')).toBeNull();
    expect(host.querySelector('[data-mask-outline]')).toBeNull();
    expect(host.querySelectorAll('[title]')).toHaveLength(0);
    expect(button(WS['ws.edit.feather'])).toBeDefined();
    const stage = host.querySelector('[data-edit-stage]')!;
    expect(order(stage, host.querySelector('[role="toolbar"]')!)).toBeTruthy();
    // `[` and `]` are photo tools keys only.
    const before = slider().value;
    key(']');
    expect(slider().value).toBe(before);
  });

  it('on: the toolbar sits above the picture; every tool is a labelled button with its key', () => {
    mount({ segments: readySegments, photo: true });
    const top = host.querySelector('[data-mask-top]')!;
    expect(order(top, host.querySelector('[data-edit-stage]')!)).toBeTruthy();
    expect(top.querySelector('[role="toolbar"]')).not.toBeNull();
    const expected: [string, string, string][] = [
      ['brush', WS['ws.edit.brush'], 'B'],
      ['eraser', WS['ws.edit.eraser'], 'E'],
      ['box', WS['ws.edit.box'], 'X'],
      ['lasso', WS['ws.edit.lasso'], 'L'],
    ];
    for (const [value, label, k] of expected) {
      const b = host.querySelector<HTMLButtonElement>(`button[data-tool="${value}"]`)!;
      expect(b.textContent).toBe(label);
      expect(b.getAttribute('aria-keyshortcuts')).toBe(k);
      expect(b.title).toBe(`${label} (key ${k})`);
      expect(b.tabIndex).toBe(0);
      key(k.toLowerCase());
      expect(tool()).toBe(value);
    }
    const tap = host.querySelector<HTMLButtonElement>('button[data-tool="tap"]')!;
    expect(tap.title).toBe(WS['ws.edit.tap_help']);
    expect(button(WS['ws.edit.undo']).title).toBe('Undo (key Ctrl or Cmd Z)');
    expect(button(WS['ws.edit.redo']).title).toBe('Redo (key Shift Ctrl or Cmd Z)');
  });

  it('[ and ] change the brush size by keyboard', () => {
    mount({ photo: true });
    const start = Number(slider().value);
    key(']');
    expect(Number(slider().value)).toBe(start + 10);
    key('[');
    key('[');
    expect(Number(slider().value)).toBe(start - 10);
  });

  it('tap to select adds the object under the tap; hidden while no objects are ready', () => {
    mount({ photo: true });
    expect(host.querySelector('button[data-tool="tap"]')).toBeNull();
    mount({ segments: readySegments, photo: true });
    click(host.querySelector('button[data-tool="tap"]')!);
    pointer('pointerdown', 120, 210);
    pointer('pointerup', 120, 210);
    expect(seen.history.present).toEqual([{ kind: 'segment', label: 'sofa' }]);
    // The sofa grid is 0.1 to 0.5 by 0.5 to 0.9 (16 percent of the picture, on the 96 lattice).
    expect(coverageText()).toBe(
      coverageLine(opsCoverage(seen.history.present, RUN, readySegments.items, 4 / 3)),
    );
    expect(coverageText()).toMatch(/^Mask: 1[5-7] percent of the picture$/);
  });

  it('the coverage line follows the marks, and is empty with no marks', () => {
    mount({ photo: true });
    expect(coverageText()).toBe('');
    key('x');
    drag([
      [0, 0],
      [200, 150],
    ]);
    expect(coverageText()).toBe('Mask: 25 percent of the picture');
    click(button(WS['ws.edit.undo']));
    expect(coverageText()).toBe('');
    expect(coverageLine(0.003)).toBe(WS['ws.edit.coverage_tiny']);
    expect(coverageLine(1)).toBe('Mask: 100 percent of the picture');
  });

  it('undo keeps the last 50 changes', () => {
    mount({ photo: true });
    // Brush strokes (one brush part holds 200), so the 20-part limit does not stop the marks.
    for (let i = 0; i < 55; i++)
      drag([
        [i * 4, 0],
        [i * 4 + 3, 20],
      ]);
    expect(seen.history.present).toHaveLength(55);
    for (let i = 0; i < 60; i++) key('z', { ctrlKey: true });
    expect(seen.history.present).toHaveLength(55 - HISTORY_MAX);
    expect(button(WS['ws.edit.undo']).disabled).toBe(true);
  });

  it('"Select whole picture" and Clear stay one press away', () => {
    mount({ photo: true });
    click(button(WS['ws.edit.select_whole']));
    expect(onWhole).toHaveBeenCalledTimes(1);
    key('x');
    drag([
      [0, 0],
      [100, 100],
    ]);
    click(button(WS['ws.edit.clear']));
    expect(seen.history.present).toEqual([]);
  });

  it('the soft edge is on by default, sent with the edit, and turns off', () => {
    mount({ photo: true });
    const soft = button(WS['ws.edit.soft_edge']);
    expect(soft.getAttribute('aria-pressed')).toBe('true');
    expect(host.textContent).toContain(WS['ws.edit.soft_edge_on_help']);
    click(soft);
    expect(seen.softEdge).toBe(false);
    expect(button(WS['ws.edit.soft_edge']).getAttribute('aria-pressed')).toBe('false');
  });

  it('"Keep unchanged" boxes feed the edit, in a fixed order', () => {
    mount({ photo: true });
    const box = (s: string) => host.querySelector<HTMLInputElement>(`input[data-keep="${s}"]`)!;
    expect(host.querySelector('[data-mask-keep] legend')!.textContent).toBe(
      WS['ws.edit.keep_title'],
    );
    click(box('floor'));
    click(box('walls'));
    expect(seen.keep).toEqual(['walls', 'floor']);
    click(box('floor'));
    expect(seen.keep).toEqual(['walls']);
  });

  it('the painted region has a dashed outline as well as the tint', () => {
    mount({ photo: true });
    key('x');
    drag([
      [0, 0],
      [200, 150],
    ]);
    const outline = host.querySelector('[data-mask-outline]')!;
    const edge = outline.getAttribute('mask')!.slice(5, -1);
    const dash = outline.getAttribute('fill')!.slice(5, -1);
    expect(host.querySelector(`mask[id="${edge}"] rect`)).not.toBeNull();
    expect(host.querySelector(`pattern[id="${dash}"] rect`)).not.toBeNull();
  });

  it('has no serious or critical axe findings with the photo tools', async () => {
    mount({ segments: readySegments, photo: true });
    drag([
      [40, 30],
      [80, 60],
    ]);
    expect(await seriousViolations(host)).toEqual([]);
  });
});

describe('AHS-P06.3 mask raster and the outside-the-mark line', () => {
  it('a known mark set equals its golden raster (pixel equality)', () => {
    const ops: MaskOp[] = [
      { kind: 'box', x: 0, y: 0, w: 0.5, h: 0.5 },
      {
        kind: 'lasso',
        points: [
          [0.6, 0.2],
          [0.95, 0.2],
          [0.95, 0.8],
        ],
      },
      {
        kind: 'stroke',
        mode: 'erase',
        width: 0.12,
        points: [
          [0, 0.25],
          [0.5, 0.25],
        ],
      },
      {
        kind: 'stroke',
        mode: 'paint',
        width: 0.1,
        points: [
          [0.1, 0.85],
          [0.4, 0.85],
        ],
      },
    ];
    const raster = opsRaster(ops, null, [], 16, 12);
    const rows: string[] = [];
    for (let r = 0; r < 12; r++)
      rows.push([...raster.slice(r * 16, r * 16 + 16)].map((v) => (v ? '#' : '.')).join(''));
    expect(rows).toEqual(GOLDEN);
    expect(new Set(raster)).toEqual(new Set([0, 255]));
  });

  it('the coverage line equals the API estimate (coverageEstimate) for mixed marks', () => {
    const ops: MaskOp[] = [
      { kind: 'box', x: 0.1, y: 0.2, w: 0.3, h: 0.4 },
      {
        kind: 'lasso',
        points: [
          [0.5, 0.1],
          [0.9, 0.3],
          [0.6, 0.7],
        ],
      },
      {
        kind: 'stroke',
        mode: 'erase',
        width: 0.05,
        points: [
          [0.1, 0.3],
          [0.6, 0.35],
        ],
      },
      {
        kind: 'stroke',
        mode: 'paint',
        width: 0.003,
        points: [
          [0.05, 0.9],
          [0.95, 0.85],
        ],
      },
      { kind: 'segment', label: 'window' },
    ];
    for (const aspect of [4 / 3, 3 / 4, 1]) {
      const sel = opsToSelection(ops, RUN)!;
      const lookup = {
        hit: (p: { label: string | null }, x: number, y: number) =>
          readySegments.items.some((i) => i.label === p.label && hitTest(i.hit_grid, x, y)),
      };
      expect(opsCoverage(ops, RUN, readySegments.items, aspect)).toBe(
        coverageEstimate(sel, { aspect, lookup }),
      );
    }
  });

  it('a 4K raster of a 300-point stroke, a 200-point lasso and a box is quick', () => {
    const big: MaskOp[] = [
      { kind: 'box', x: 0.1, y: 0.1, w: 0.4, h: 0.4 },
      {
        kind: 'lasso',
        points: Array.from(
          { length: 200 },
          (_, i) =>
            [0.7 + 0.2 * Math.cos(i / 31.8), 0.5 + 0.3 * Math.sin(i / 31.8)] as [number, number],
        ),
      },
      {
        kind: 'stroke',
        mode: 'paint',
        width: 0.05,
        points: Array.from(
          { length: 300 },
          (_, i) => [i / 300, 0.8 + 0.05 * Math.sin(i / 20)] as [number, number],
        ),
      },
    ];
    const started = performance.now();
    const raster = opsRaster(big, null, [], 960, 540);
    const ms = performance.now() - started;
    expect(raster.some((v) => v === 255)).toBe(true);
    // A loose bound for a shared CI machine; the 4K figure is measured and recorded in the report.
    expect(ms).toBeLessThan(5000);
  });

  it('says "Outside your mark: unchanged" or a warning in words, nothing without a verdict', () => {
    act(() => root.render(createElement(OutsideMarkLine, { verdict: 'unchanged' })));
    expect(host.textContent).toBe(WS['ws.edit.outside_unchanged']);
    expect(host.querySelector('svg')).not.toBeNull();
    act(() => root.render(createElement(OutsideMarkLine, { verdict: 'changed' })));
    expect(host.textContent).toBe(WS['ws.edit.outside_changed']);
    act(() => root.render(createElement(OutsideMarkLine, { verdict: null })));
    expect(host.textContent).toBe('');
  });
});

/** Hand-checked: the box (rows 0 to 5, columns 0 to 7) with the eraser band (rows 2 and 3), the
 * lasso triangle on the right, and the thin brush line on row 10. */
const GOLDEN: string[] = [
  '########........',
  '########........',
  '..........#####.',
  '..........#####.',
  '########...####.',
  '########....###.',
  '.............##.',
  '..............#.',
  '..............#.',
  '................',
  '.######.........',
  '................',
];
