/*
 * ARD 09 (prompt 09, "Change one part"): the pure model behind the web mask editor. The member's
 * marks are kept as an ordered list of operations in normalised image coordinates (0 to 1 of the
 * base display) and turned into the shared `MaskSelection` (a single part, or a `composite` in
 * paint order; never a raster). History is a stack of 50 snapshots for undo and redo. Nothing here
 * touches the DOM, so every rule is unit tested.
 */

import {
  decodeHitGrid,
  hitTest,
  selectionCovers,
  type EditKeepSurface,
  type EditKind,
  type MaskPart,
  type MaskSelection,
  type SegmentLookup,
  type WorkspaceEdit,
  type WorkspaceSegment,
  LOOKS_COPY,
  objectEditRefusal,
} from '@tatva/contracts';
import { t, type WsKey } from './workspace-copy';
import { shortDate } from './workspace-model';

export type MaskTool = 'brush' | 'eraser' | 'box' | 'lasso' | 'tap';
export type Pt = [number, number];

export type MaskOp =
  | { kind: 'stroke'; mode: 'paint' | 'erase'; width: number; points: Pt[] }
  | { kind: 'box'; x: number; y: number; w: number; h: number }
  | { kind: 'lasso'; points: Pt[] }
  | { kind: 'segment'; label: string };

/** Schema limits (contracts `MaskPart`, `MaskSelection`). */
export const MAX_PARTS = 20;
export const MAX_STROKES = 200;
export const MAX_STROKE_POINTS = 2000;
export const MAX_LASSO_POINTS = 500;
export const MIN_WIDTH = 0.002;
export const MAX_WIDTH = 0.2;
export const DEFAULT_WIDTH = 0.04;
export const HISTORY_MAX = 50;

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const round = (v: number) => Math.round(v * 10000) / 10000;
export const clampWidth = (w: number) => Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, w));

/** The plain size word for a brush width (`ws.edit.size_*`). */
export function sizeWord(width: number): string {
  return t(
    width < 0.03
      ? 'ws.edit.size_small'
      : width < 0.08
        ? 'ws.edit.size_medium'
        : 'ws.edit.size_large',
  );
}

/** Keep at most `max` points: every other point is dropped until it fits; the ends always stay. */
export function decimate(points: readonly Pt[], max: number): Pt[] {
  let out = [...points];
  while (out.length > max) {
    const last = out[out.length - 1]!;
    out = out.filter((_, i) => i % 2 === 0);
    if (out[out.length - 1] !== last) out.push(last);
    if (out.length > max) out = [...out.slice(0, max - 1), last];
  }
  return out;
}

/** A finished stroke: at least two points (a tap is a dot), within the point limit. */
export function finishStroke(points: readonly Pt[]): Pt[] | null {
  if (points.length === 0) return null;
  const pts = points.length === 1 ? [points[0]!, points[0]!] : points;
  return decimate(pts, MAX_STROKE_POINTS);
}

/** The box between two corners, inside the picture; null when it has no area. */
export function boxFrom(a: Pt, b: Pt): Extract<MaskOp, { kind: 'box' }> | null {
  const x0 = clamp01(Math.min(a[0], b[0]));
  const y0 = clamp01(Math.min(a[1], b[1]));
  const x1 = clamp01(Math.max(a[0], b[0]));
  const y1 = clamp01(Math.max(a[1], b[1]));
  const w = round(x1 - x0);
  const h = round(y1 - y0);
  if (w <= 0.001 || h <= 0.001) return null;
  return {
    kind: 'box',
    x: round(x0),
    y: round(y0),
    w: Math.min(w, 1 - round(x0)),
    h: Math.min(h, 1 - round(y0)),
  };
}

function area(points: readonly Pt[]): number {
  let a = 0;
  for (let i = 0; i < points.length; i++) {
    const [x0, y0] = points[i]!;
    const [x1, y1] = points[(i + 1) % points.length]!;
    a += x0 * y1 - x1 * y0;
  }
  return Math.abs(a) / 2;
}

/** A finished lasso: a closed polygon of 3 to 500 points with some area; null otherwise. */
export function finishLasso(points: readonly Pt[]): Pt[] | null {
  if (points.length < 3) return null;
  const pts = decimate(points, MAX_LASSO_POINTS);
  return pts.length >= 3 && area(pts) > 1e-5 ? pts : null;
}

/**
 * A pointer position as normalised image coordinates. The layer is fitted like the picture
 * (`object-fit: contain`), so the picture's box is centred in `rect` at its own aspect.
 * Points outside the picture are clamped onto its edge.
 */
export function toNormal(
  clientX: number,
  clientY: number,
  rect: { left: number; top: number; width: number; height: number },
  natural: { w: number; h: number },
): Pt | null {
  if (rect.width <= 0 || rect.height <= 0 || natural.w <= 0 || natural.h <= 0) return null;
  const s = Math.min(rect.width / natural.w, rect.height / natural.h);
  const w = natural.w * s;
  const h = natural.h * s;
  const ox = rect.left + (rect.width - w) / 2;
  const oy = rect.top + (rect.height - h) / 2;
  return [round(clamp01((clientX - ox) / w)), round(clamp01((clientY - oy) / h))];
}

// ---- operations to the shared selection ---------------------------------------------------------

/** The parts the operations make, in paint order: neighbouring strokes share one brush part. */
export function opsToParts(ops: readonly MaskOp[], segmentRunId: string | null): MaskPart[] {
  const parts: MaskPart[] = [];
  for (const op of ops) {
    if (op.kind === 'stroke') {
      const last = parts[parts.length - 1];
      const stroke = { mode: op.mode, width: op.width, points: op.points };
      if (last?.kind === 'brush' && last.strokes.length < MAX_STROKES) last.strokes.push(stroke);
      else parts.push({ kind: 'brush', strokes: [stroke] });
    } else if (op.kind === 'box') {
      parts.push({ kind: 'box', x: op.x, y: op.y, w: op.w, h: op.h, mode: 'paint' });
    } else if (op.kind === 'lasso') {
      parts.push({ kind: 'lasso', points: op.points, mode: 'paint' });
    } else if (segmentRunId) {
      parts.push({ kind: 'segment', segment_run_id: segmentRunId, label: op.label });
    }
  }
  return parts;
}

/** The selection sent with the edit, or null when nothing is marked. */
export function opsToSelection(
  ops: readonly MaskOp[],
  segmentRunId: string | null,
): MaskSelection | null {
  const parts = opsToParts(ops, segmentRunId);
  if (parts.length === 0) return null;
  return parts.length === 1 ? parts[0]! : { kind: 'composite', parts };
}

/** Whether one more operation still fits the schema limits (20 parts). */
export function canAdd(ops: readonly MaskOp[], op: MaskOp, segmentRunId: string | null): boolean {
  return opsToParts([...ops, op], segmentRunId).length <= MAX_PARTS;
}

/** Whether anything paints (an erase alone selects nothing). */
export const opsPaint = (ops: readonly MaskOp[]) =>
  ops.some((o) => o.kind !== 'stroke' || o.mode === 'paint');

export const selectedLabels = (ops: readonly MaskOp[]) =>
  ops.flatMap((o) => (o.kind === 'segment' ? [o.label] : []));

/** Toggle one tap-to-select object (deselecting removes its operation). */
export function toggleSegment(ops: readonly MaskOp[], label: string): MaskOp[] {
  return selectedLabels(ops).includes(label)
    ? ops.filter((o) => !(o.kind === 'segment' && o.label === label))
    : [...ops, { kind: 'segment', label }];
}

/** The object under a normalised point (the best score first), or null. */
export function segmentAt(
  items: readonly WorkspaceSegment[],
  x: number,
  y: number,
): WorkspaceSegment | null {
  const sorted = [...items].sort((a, b) => b.score - a.score);
  return sorted.find((s) => hitTest(s.hit_grid, x, y)) ?? null;
}

/** The "on" cells of a hit grid as rectangles (one per run in a row), normalised. */
export function hitRects(seg: WorkspaceSegment): { x: number; y: number; w: number; h: number }[] {
  const { cols, rows } = seg.hit_grid;
  const bits = decodeHitGrid(seg.hit_grid);
  const out: { x: number; y: number; w: number; h: number }[] = [];
  for (let r = 0; r < rows; r++) {
    let c = 0;
    while (c < cols) {
      if (bits[r * cols + c] !== 1) {
        c += 1;
        continue;
      }
      const start = c;
      while (c < cols && bits[r * cols + c] === 1) c += 1;
      out.push({ x: start / cols, y: r / rows, w: (c - start) / cols, h: 1 / rows });
    }
  }
  return out;
}

// ---- AHS-P06.3: the mask as a raster, its coverage and the outside-the-mark line ---------------

/** The segment hit grids a selection's `segment` parts read (by label, this run only). */
export function segmentLookup(items: readonly WorkspaceSegment[]): SegmentLookup {
  return {
    hit: (p, x, y) => {
      const s = items.find((i) => i.label === p.label);
      return s ? hitTest(s.hit_grid, x, y) : false;
    },
    bounds: (p) => items.find((i) => i.label === p.label)?.bounds ?? null,
  };
}

/** One piece to test: a single part in paint mode, its real mode, and where it can reach. */
interface Piece {
  part: MaskPart;
  paint: boolean;
  box: { x0: number; y0: number; x1: number; y1: number };
}

/**
 * The parts in paint order, split so each piece has a tight box: every brush stroke becomes its
 * two-point steps (the union of the steps is the stroke), each tested in paint mode with its own
 * mode applied after. The last piece that covers a point decides it, as in `selectionCovers`.
 */
function pieces(parts: readonly MaskPart[], aspect: number, minHalf: number): Piece[] {
  const sx = aspect >= 1 ? aspect : 1;
  const sy = aspect >= 1 ? 1 : 1 / aspect;
  const all = { x0: 0, y0: 0, x1: 1, y1: 1 };
  const out: Piece[] = [];
  for (const part of parts) {
    if (part.kind === 'brush') {
      for (const st of part.strokes) {
        const half = Math.max(st.width / 2, minHalf);
        const hx = half / sx;
        const hy = half / sy;
        for (let k = 0; k < st.points.length - 1; k++) {
          const a = st.points[k]!;
          const b = st.points[k + 1]!;
          out.push({
            part: { kind: 'brush', strokes: [{ mode: 'paint', width: st.width, points: [a, b] }] },
            paint: st.mode === 'paint',
            box: {
              x0: Math.min(a[0], b[0]) - hx,
              y0: Math.min(a[1], b[1]) - hy,
              x1: Math.max(a[0], b[0]) + hx,
              y1: Math.max(a[1], b[1]) + hy,
            },
          });
        }
      }
    } else if (part.kind === 'box') {
      out.push({
        part: { ...part, mode: 'paint' },
        paint: part.mode === 'paint',
        box: { x0: part.x, y0: part.y, x1: part.x + part.w, y1: part.y + part.h },
      });
    } else if (part.kind === 'lasso') {
      const xs = part.points.map((q) => q[0]);
      const ys = part.points.map((q) => q[1]);
      out.push({
        part: { ...part, mode: 'paint' },
        paint: part.mode === 'paint',
        box: { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) },
      });
    } else {
      out.push({ part, paint: true, box: all });
    }
  }
  return out;
}

/**
 * The marks as a `cols` x `rows` raster (255 = change, 0 = keep, the stored `ai_mask` convention),
 * sampled at cell centres with the API's own rule (`selectionCovers`: parts in paint order, brush
 * widths a share of the short edge), but only inside each piece's box, so a long stroke costs its
 * own area, not the whole picture per point. The worker draws the real mask at the picture's size
 * from the same geometry; this raster is the canvas's own view of it. `aspect` defaults to
 * `cols / rows`; `minHalfWidth` widens thin strokes as `coverageEstimate` does.
 */
export function opsRaster(
  ops: readonly MaskOp[],
  segmentRunId: string | null,
  items: readonly WorkspaceSegment[],
  cols: number,
  rows: number,
  opts: { aspect?: number; minHalfWidth?: number } = {},
): Uint8Array {
  const out = new Uint8Array(cols * rows);
  const sel = opsToSelection(ops, segmentRunId);
  if (!sel) return out;
  const aspect = opts.aspect ?? cols / rows;
  const minHalf = opts.minHalfWidth ?? 0;
  const test = { aspect, lookup: segmentLookup(items), minHalfWidth: minHalf };
  const parts = sel.kind === 'composite' ? sel.parts : [sel];
  for (const pc of pieces(parts, aspect, minHalf)) {
    // Cell centres (c + 0.5) / cols inside the box, one cell of margin each side.
    const c0 = Math.max(0, Math.floor(pc.box.x0 * cols) - 1);
    const c1 = Math.min(cols - 1, Math.ceil(pc.box.x1 * cols) + 1);
    const r0 = Math.max(0, Math.floor(pc.box.y0 * rows) - 1);
    const r1 = Math.min(rows - 1, Math.ceil(pc.box.y1 * rows) + 1);
    const v = pc.paint ? 255 : 0;
    for (let r = r0; r <= r1; r++)
      for (let c = c0; c <= c1; c++)
        if (selectionCovers(pc.part, (c + 0.5) / cols, (r + 0.5) / rows, test))
          out[r * cols + c] = v;
  }
  return out;
}

/** `coverageEstimate`'s lattice and its thin-stroke widening (half a cell and a half). */
const COVERAGE_GRID = 96;

/**
 * The share of the picture the marks cover (0 to 1): the API's own estimate (the same 96 x 96
 * lattice and rule as `coverageEstimate`), so the line agrees with the API's "whole picture" rule.
 */
export function opsCoverage(
  ops: readonly MaskOp[],
  segmentRunId: string | null,
  items: readonly WorkspaceSegment[],
  aspect: number,
): number {
  const g = COVERAGE_GRID;
  const cell = 1 / g / Math.min(aspect >= 1 ? 1 : aspect, aspect >= 1 ? aspect : 1);
  const raster = opsRaster(ops, segmentRunId, items, g, g, { aspect, minHalfWidth: cell * 0.75 });
  let n = 0;
  for (const v of raster) if (v) n += 1;
  return n / (g * g);
}

/** "Mask: n percent of the picture" (a mark under half a percent reads "less than 1 percent"). */
export function coverageLine(share: number): string {
  const n = Math.round(share * 100);
  return share > 0 && n === 0
    ? t('ws.edit.coverage_tiny')
    : t('ws.edit.coverage', { n: String(Math.min(100, n)) });
}

export const KEEP_SURFACES: readonly EditKeepSurface[] = ['walls', 'ceiling', 'floor'];

/**
 * After an edit: what happened outside the mark, in words. `unchanged` reads "Outside your mark:
 * unchanged"; `changed` warns. Null (no check values yet, or a whole-picture edit) shows nothing.
 * The verdict comes from the preservation checks (AHS-P06.7) when they reach the screen.
 */
export type OutsideVerdict = 'unchanged' | 'changed' | null;
export function outsideMarkLine(verdict: OutsideVerdict): string | null {
  if (verdict === 'unchanged') return t('ws.edit.outside_unchanged');
  if (verdict === 'changed') return t('ws.edit.outside_changed');
  return null;
}

// ---- history ------------------------------------------------------------------------------------

export interface MaskHistory {
  past: MaskOp[][];
  present: MaskOp[];
  future: MaskOp[][];
}

export const emptyHistory = (): MaskHistory => ({ past: [], present: [], future: [] });

export type HistoryAction =
  | { type: 'set'; ops: MaskOp[] }
  | { type: 'undo' }
  | { type: 'redo' }
  | { type: 'clear' }
  /** A new base picture: the marks and the history start again (not undoable). */
  | { type: 'reset' };

/** Undo and redo over the last 50 changes; a new change drops the redo stack. */
export function historyReducer(h: MaskHistory, a: HistoryAction): MaskHistory {
  switch (a.type) {
    case 'reset':
      return emptyHistory();
    case 'set':
      return { past: [...h.past, h.present].slice(-HISTORY_MAX), present: a.ops, future: [] };
    case 'clear':
      if (h.present.length === 0) return h;
      return { past: [...h.past, h.present].slice(-HISTORY_MAX), present: [], future: [] };
    case 'undo': {
      const prev = h.past[h.past.length - 1];
      if (!prev) return h;
      return { past: h.past.slice(0, -1), present: prev, future: [h.present, ...h.future] };
    }
    case 'redo': {
      const [next, ...rest] = h.future;
      if (!next) return h;
      return { past: [...h.past, h.present].slice(-HISTORY_MAX), present: next, future: rest };
    }
  }
}

// ---- answers and outcomes -----------------------------------------------------------------------

export type EditRefusal =
  | { kind: 'not_found'; text: string }
  | { kind: 'not_set_up'; text: string }
  | { kind: 'consent'; text: string }
  | { kind: 'limit'; resetAt: string | null; text: string }
  | { kind: 'busy'; text: string }
  | { kind: 'selection'; text: string }
  | { kind: 'network'; text: string }
  | { kind: 'message'; text: string };

const issueRules = (details: Record<string, unknown>): string[] =>
  Array.isArray(details.issues)
    ? details.issues.flatMap((i) =>
        i && typeof i === 'object' && typeof (i as { rule?: unknown }).rule === 'string'
          ? [(i as { rule: string }).rule]
          : [],
      )
    : [];

/** What a refused `POST .../edits` means (the error-to-copy mapping of prompt 09). */
export function editRefusalOf(r: {
  status: number;
  code: string;
  details: Record<string, unknown>;
}): EditRefusal {
  const object = objectEditRefusal(r);
  if (object) return { kind: 'selection', text: object.text };
  switch (r.code) {
    case 'NOT_FOUND':
      return { kind: 'not_found', text: t('ws.err.not_found') };
    case 'AI_DISABLED':
      return { kind: 'not_set_up', text: t('ws.edit.not_set_up') };
    case 'AI_CONSENT_REQUIRED':
      return { kind: 'consent', text: t('ws.edit.consent') };
    case 'AI_LIMIT_REACHED': {
      const at = typeof r.details.reset_at === 'string' ? r.details.reset_at : null;
      return {
        kind: 'limit',
        resetAt: at,
        text: at
          ? t('ws.edit.limit', { date: shortDate(at) })
          : t('ws.err.ai_limit_reached_no_date'),
      };
    }
    case 'AI_RUN_IN_PROGRESS':
      return { kind: 'busy', text: t('ws.edit.busy') };
    case 'VALIDATION_FAILED': {
      const rules = issueRules(r.details);
      if (rules.includes('sacred_object'))
        return { kind: 'selection', text: LOOKS_COPY.sacredRefused };
      if (rules.includes('mask_too_large_for_local'))
        return { kind: 'selection', text: t('ws.edit.mask_too_large') };
      if (rules.includes('mask_size_mismatch'))
        return { kind: 'selection', text: t('ws.edit.mask_invalid') };
      if (rules.includes('selection_required') || rules.includes('mask_empty'))
        return { kind: 'selection', text: t('ws.edit.select_first') };
      return { kind: 'message', text: t('ws.err.validation_failed') };
    }
    default:
      if (r.status === 0) return { kind: 'network', text: t('ws.err.network') };
      if (r.status === 404) return { kind: 'not_found', text: t('ws.err.not_found') };
      return { kind: 'message', text: t('ws.err.unknown') };
  }
}

const FAILURE_KEYS: Record<string, WsKey> = {
  INPUT_REJECTED: 'ws.edit.provider_refused',
  PROVIDER_BAD_REQUEST: 'ws.edit.provider_refused',
  POLICY_BLOCKED: 'ws.edit.blocked',
  CHECK_FAILED: 'ws.edit.check_failed',
};

/** The reason line of a failed edit. Lines that already say "Nothing was used up" are not repeated. */
export function editFailureLines(
  e: Pick<WorkspaceEdit, 'failure_code' | 'use_returned'>,
): string[] {
  const key = (e.failure_code && FAILURE_KEYS[e.failure_code]) || 'ws.edit.try_again';
  const line = t(key);
  const nothing = t('ws.edit.nothing_used');
  return e.use_returned && !line.includes(nothing) ? [line, nothing] : [line];
}

export const editActive = (e: Pick<WorkspaceEdit, 'status'>) =>
  e.status === 'queued' || e.status === 'running';

export const EDIT_KINDS: readonly EditKind[] = [
  'material',
  'colour',
  'replace',
  'remove',
  'add',
  'lighting',
];

/** A fresh nonce for one press (16 to 64 characters); a resend after a network error reuses it. */
export const newNonce = () => crypto.randomUUID().replace(/-/g, '');

// ---- ARD 09: the edit's stage line ---------------------------------------------------------------

const EDIT_STAGE_KEYS = {
  queued: 'ws.edit.stage.queued',
  preparing_mask: 'ws.edit.stage.preparing_mask',
  calling_provider: 'ws.edit.stage.calling_provider',
  compositing: 'ws.edit.stage.compositing',
  checking: 'ws.edit.stage.checking',
  saving: 'ws.edit.stage.saving',
} as const;

export function editStageLine(stage: string): string {
  return t(EDIT_STAGE_KEYS[stage as keyof typeof EDIT_STAGE_KEYS] ?? 'ws.edit.stage.queued');
}
