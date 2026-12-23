import type { CanvasElement, CanvasOp } from '@tatva/contracts';
import { scene } from '@tatva/core';

/**
 * G-17: the phone editor's document state, the same machine as the web (`apps/web/.../doc-state.ts`):
 * local changes apply at once and wait in `pending` until a save sends them against `version`; the
 * retry ladder is the A4 editor's (2 s, 5 s, 15 s, then "Saved on this phone"); a conflict keeps the
 * local ops for the dialog. Undo and redo come from `@tatva/core` `scene`.
 */
export const SAVE_DEBOUNCE_MS = 1000;
export const RETRY_MS = [2000, 5000, 15000] as const;

export interface PhoneDoc {
  scene: Map<string, scene.SceneElement>;
  files: Map<string, string | null>;
  version: number;
  pending: CanvasOp[];
  sending: CanvasOp[];
  history: scene.History;
  retries: number;
  status: 'saved' | 'unsaved' | 'saving' | 'offline' | 'conflict';
}

const strip = ({ file_id: _f, ...rest }: CanvasElement): scene.SceneElement => rest;

export function fromServer(
  version: number,
  elements: readonly CanvasElement[],
  pending: CanvasOp[] = [],
): PhoneDoc {
  let sc = scene.sceneFrom(elements.map(strip));
  try {
    sc = scene.applyOps(sc, pending);
  } catch {
    pending = [];
  }
  return {
    scene: sc,
    files: new Map(elements.map((e) => [e.id, e.file_id])),
    version,
    pending,
    sending: [],
    history: scene.emptyHistory(),
    retries: 0,
    status: pending.length ? 'unsaved' : 'saved',
  };
}

export function change(s: PhoneDoc, ops: scene.SceneOp[], record = true): PhoneDoc {
  if (!ops.length) return s;
  const inverse = scene.inverseOps(s.scene, ops);
  return {
    ...s,
    scene: scene.applyOps(s.scene, ops),
    pending: [...s.pending, ...(ops as CanvasOp[])],
    history: record ? scene.record(s.history, { undo: inverse, redo: ops }) : s.history,
    status: s.status === 'conflict' ? 'conflict' : 'unsaved',
  };
}

/**
 * SMC-06: the server filled places from a board and answered what it wrote. The same scene here, one
 * undo step, nothing to send (it is already saved).
 */
export function serverFilled(
  s: PhoneDoc,
  places: readonly string[],
  result: { version: number; elements: readonly CanvasElement[] },
): PhoneDoc {
  const redo = scene.filledOps(s.scene, places, result.elements.map(strip));
  if (!redo.length) return s;
  const unsent = s.pending.length > 0 || s.sending.length > 0;
  return {
    ...s,
    scene: scene.applyOps(s.scene, redo),
    files: new Map([...s.files, ...result.elements.map((e) => [e.id, e.file_id] as const)]),
    // A change made here meanwhile was made before the fill: its version stays, so the server still
    // sees a clash on the same item instead of letting it write over the fill.
    version: unsent ? s.version : Math.max(s.version, result.version),
    history: scene.record(s.history, { undo: scene.inverseOps(s.scene, redo), redo }),
  };
}

/**
 * MB-03, MB-04: what the server just placed (saved ideas, products, a photo) joins the page as one
 * undo step, with everything done before it still undoable. Reading the page again would lose that.
 */
export function serverAdded(
  s: PhoneDoc,
  result: { version: number; elements: readonly CanvasElement[] },
): PhoneDoc {
  const fresh = result.elements.filter((e) => !s.scene.has(e.id));
  if (!fresh.length) return s;
  const ids = new Set(fresh.map((e) => e.id));
  const inner = (e: CanvasElement) => !!e.parent_id && ids.has(e.parent_id);
  // Each page or group before what is on it.
  const byId = new Map(fresh.map((e) => [e.id, e]));
  const depth = (e: CanvasElement): number => (inner(e) ? depth(byId.get(e.parent_id!)!) + 1 : 0);
  const ordered = [...fresh].sort((a, b) => depth(a) - depth(b));
  const redo = scene.playable(
    s.scene,
    ordered.map((e): scene.SceneOp => {
      const { version: _v, ...element } = strip(e);
      return { op: 'create', element };
    }),
  );
  if (!redo.length) return s;
  const unsent = s.pending.length > 0 || s.sending.length > 0;
  return {
    ...s,
    scene: scene.applyOps(s.scene, redo),
    files: new Map([...s.files, ...fresh.map((e) => [e.id, e.file_id] as const)]),
    version: unsent ? s.version : Math.max(s.version, result.version),
    history: scene.record(s.history, {
      undo: ordered.filter((e) => !inner(e)).map((e) => ({ op: 'delete', id: e.id })),
      redo,
    }),
  };
}

/** W2.01: a step whose targets are gone applies what still can and never throws (AC-02). */
export function undo(s: PhoneDoc): PhoneDoc {
  const u = scene.undo(s.history);
  return u ? { ...change(s, scene.playable(s.scene, u.ops), false), history: u.history } : s;
}
export function redo(s: PhoneDoc): PhoneDoc {
  const r = scene.redo(s.history);
  return r ? { ...change(s, scene.playable(s.scene, r.ops), false), history: r.history } : s;
}

export function beginSave(s: PhoneDoc): {
  state: PhoneDoc;
  batch: { base_version: number; ops: CanvasOp[] } | null;
} {
  if (!s.pending.length || s.sending.length || s.status === 'conflict')
    return { state: s, batch: null };
  return {
    state: { ...s, sending: s.pending, pending: [], status: 'saving' },
    batch: { base_version: s.version, ops: s.pending },
  };
}
export const saved = (s: PhoneDoc, version: number): PhoneDoc => ({
  ...s,
  version,
  sending: [],
  retries: 0,
  status: s.pending.length ? 'unsaved' : 'saved',
});
export function saveFailed(s: PhoneDoc): PhoneDoc {
  const retries = s.retries + 1;
  return {
    ...s,
    pending: [...s.sending, ...s.pending],
    sending: [],
    retries,
    status: retries > RETRY_MS.length ? 'offline' : 'unsaved',
  };
}
/**
 * The server will not bring this item back (an undo of a delete, after the picture's owner removed
 * it). It leaves the page with every change to it, and the rest is saved as usual.
 */
export function dropRefused(s: PhoneDoc, id: string): PhoneDoc {
  const keep = (ops: CanvasOp[]) =>
    ops.filter((o) => (o.op === 'create' ? o.element.id : o.id) !== id);
  const pending = [...keep(s.sending), ...keep(s.pending)];
  return {
    ...s,
    scene: s.scene.has(id) ? scene.applyOps(s.scene, [{ op: 'delete', id }]) : s.scene,
    pending,
    sending: [],
    retries: 0,
    status: pending.length ? 'unsaved' : 'saved',
  };
}

/**
 * MB-04: someone locked this item before my change to it arrived. It goes back to where the server
 * has it, my unsent changes to it are let go, and everything else is saved as usual.
 */
export function dropLocked(s: PhoneDoc, theirs: CanvasElement): PhoneDoc {
  const other = (o: CanvasOp) => o.op === 'create' || o.id !== theirs.id;
  const pending = [...s.sending, ...s.pending].filter(other);
  return {
    ...s,
    scene: s.scene.has(theirs.id) ? new Map(s.scene).set(theirs.id, strip(theirs)) : s.scene,
    pending,
    sending: [],
    retries: 0,
    status: pending.length ? 'unsaved' : 'saved',
  };
}

export const retryDelay = (s: PhoneDoc): number | null =>
  s.retries >= 1 && s.retries <= RETRY_MS.length ? RETRY_MS[s.retries - 1]! : null;
export const conflicted = (s: PhoneDoc): PhoneDoc => ({
  ...s,
  pending: [...s.sending, ...s.pending],
  sending: [],
  status: 'conflict',
});
/** "Keep mine": resend on the server's current version. "Use theirs": reload from the server. */
export const keepMine = (s: PhoneDoc, serverVersion: number): PhoneDoc => ({
  ...s,
  version: serverVersion,
  status: 'unsaved',
});

/** The ops that line up the selection: left, centre or top edges (one undo step). */
export function alignOps(
  s: PhoneDoc,
  ids: readonly string[],
  to: 'left' | 'centre' | 'top',
): scene.SceneOp[] {
  const els = ids
    .map((id) => s.scene.get(id))
    .filter((e): e is scene.SceneElement => !!e && !e.locked);
  if (els.length < 2) return [];
  if (to === 'left') {
    const x = Math.min(...els.map((e) => e.x));
    return els.filter((e) => e.x !== x).map((e) => ({ op: 'update', id: e.id, fields: { x } }));
  }
  if (to === 'top') {
    const y = Math.min(...els.map((e) => e.y));
    return els.filter((e) => e.y !== y).map((e) => ({ op: 'update', id: e.id, fields: { y } }));
  }
  const cx = els.reduce((n, e) => n + e.x + e.w / 2, 0) / els.length;
  return els.map((e) => ({ op: 'update', id: e.id, fields: { x: Math.round(cx - e.w / 2) } }));
}

/** Evenly spaced across, by left edge (three or more). */
export function distributeOps(s: PhoneDoc, ids: readonly string[]): scene.SceneOp[] {
  const els = ids
    .map((id) => s.scene.get(id))
    .filter((e): e is scene.SceneElement => !!e && !e.locked)
    .sort((a, b) => a.x - b.x);
  if (els.length < 3) return [];
  const first = els[0]!.x;
  const step = (els.at(-1)!.x - first) / (els.length - 1);
  return els
    .slice(1, -1)
    .map((e, i) => ({ op: 'update', id: e.id, fields: { x: Math.round(first + step * (i + 1)) } }));
}
