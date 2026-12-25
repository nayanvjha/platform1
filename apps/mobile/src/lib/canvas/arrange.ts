import { scene } from '@tatva/core';
import { snapAngle } from './viewport';

/**
 * MB-04 (`mvx_moodboard_editing`): what the Arrange and Layers sheets and the fingers do, as pure
 * functions over the scene. Every function answers the ops of one change, so one press or one gesture
 * is one undo step. Locked items are never moved; an empty list means there is nothing to do.
 */
type El = scene.SceneElement;
type Op = scene.SceneOp;
export type Stack = 'front' | 'forward' | 'backward' | 'back';

const oneLine = (v: unknown) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '');
const clip = (s: string) => (s.length > 40 ? `${s.slice(0, 39).trimEnd()}...` : s);

const KIND: Record<El['type'], string> = {
  image: 'Photo',
  product: 'Product',
  text: 'Text',
  sticky: 'Note',
  shape: 'Shape',
  line: 'Line',
  frame: 'Page',
  group: 'Group',
  swatch: 'Colour',
  plan_snapshot: 'Plan',
  video: 'Video',
};
export const kindOf = (e: Pick<El, 'type'>): string => KIND[e.type];

/** What an item is called in the layers list, in undo and to a screen reader. */
export function itemName(e: Pick<El, 'type' | 'props'>): string {
  const p = e.props;
  const source = p.source as { title?: unknown } | undefined;
  return clip(
    oneLine(p.name) ||
      oneLine(p.title) ||
      oneLine(p.text) ||
      oneLine(source?.title) ||
      oneLine(p.alt) ||
      (p.made_with_ai ? 'Tatva AI picture' : kindOf(e)),
  );
}

/** What a step did, for "Undo: Moved Linen sofa". */
export function stepLabel(step: scene.HistoryStep, sc: scene.Scene): string {
  const ops = step.redo;
  const bornOrGone = new Map(
    [...step.undo, ...step.redo].flatMap((o) =>
      o.op === 'create' ? [[o.element.id, o.element] as const] : [],
    ),
  );
  const created = new Set(ops.flatMap((o) => (o.op === 'create' ? [o.element.id] : [])));
  // What is inside a new group or page came with it; it is not counted again.
  const ids = [
    ...new Set(
      ops
        .filter((o) => !(o.op === 'create' && created.has(o.element.parent_id ?? '')))
        .map((o) => (o.op === 'create' ? o.element.id : o.id)),
    ),
  ];
  const el = ids.length === 1 ? (sc.get(ids[0]!) ?? bornOrGone.get(ids[0]!)) : undefined;
  const what = el ? itemName(el) : `${ids.length} items`;
  const verbs = new Set(ops.map(verbOf));
  if (verbs.has('Added')) return `Added ${what}`;
  return `${verbs.size === 1 ? [...verbs][0]! : 'Changed'} ${what}`;
}

function verbOf(o: Op): string {
  if (o.op === 'create') return 'Added';
  if (o.op === 'delete') return 'Deleted';
  if (o.op === 'reorder') return 'Reordered';
  const f = o.fields;
  if (f.locked !== undefined) return f.locked ? 'Locked' : 'Unlocked';
  if (f.hidden !== undefined) return f.hidden ? 'Hid' : 'Showed';
  if (f.props !== undefined) return 'Changed';
  if (f.w !== undefined || f.h !== undefined) return 'Resized';
  if (f.rotation !== undefined) return 'Turned';
  if (f.x !== undefined || f.y !== undefined) return 'Moved';
  return 'Changed';
}

/** z of `id` between two neighbours; siblings too close for a midpoint are numbered again first. */
function between(sc: scene.Scene, el: El, below: El | undefined, above: El | undefined): Op[] {
  if (below && above && scene.zTooClose(below.z, above.z)) {
    const renum = scene.renumber(sc, el.parent_id);
    const next = scene.applyOps(sc, renum);
    return [...renum, ...between(next, el, next.get(below.id), next.get(above.id))];
  }
  return [{ op: 'reorder', id: el.id, z: scene.zBetween(below?.z ?? null, above?.z ?? null) }];
}

/**
 * Moves the chosen items through the pile, keeping their own order. They go one at a time, the one
 * nearest the goal first, so two chosen neighbours never swap places with each other.
 */
export function stackOps(sc: scene.Scene, ids: readonly string[], to: Stack): Op[] {
  const chosen = new Set(ids);
  const up = to === 'front' || to === 'forward';
  const out: Op[] = [];
  let now = sc;
  const parents = new Set(ids.flatMap((id) => (sc.has(id) ? [sc.get(id)!.parent_id] : [])));
  for (const parent of parents) {
    const mine = scene.childrenOf(sc, parent).filter((e) => chosen.has(e.id));
    // Forward: the top one goes first. To the front: the bottom one first, the rest land above it.
    const order = to === 'forward' || to === 'back' ? [...mine].reverse() : mine;
    for (const e of order) {
      const sib = scene.childrenOf(now, parent);
      const i = sib.findIndex((x) => x.id === e.id);
      const rest = sib.filter((x) => x.id !== e.id);
      const past = up ? sib.slice(i + 1) : sib.slice(0, i);
      // Nothing but other chosen items beyond it: it is already as far as it goes.
      if (!past.some((x) => !chosen.has(x.id))) continue;
      const at =
        to === 'front' ? rest.length : to === 'back' ? 0 : to === 'forward' ? i + 1 : i - 1;
      const ops = between(now, now.get(e.id)!, rest[at - 1], rest[at]);
      now = scene.applyOps(now, ops);
      out.push(...ops);
    }
  }
  return out;
}

/** The pile beside `id`, top first, as the layers list shows it. */
export const pileOf = (sc: scene.Scene, id: string): El[] =>
  scene.childrenOf(sc, sc.get(id)?.parent_id ?? null).reverse();

/** A layer dropped `by` places down the list (negative: up). */
export function dropOps(sc: scene.Scene, id: string, by: number): Op[] {
  const el = sc.get(id);
  if (!el || !by) return [];
  const pile = pileOf(sc, id);
  const from = pile.findIndex((e) => e.id === id);
  const to = Math.max(0, Math.min(pile.length - 1, from + by));
  if (to === from) return [];
  const rest = pile.filter((e) => e.id !== id);
  return between(sc, el, rest[to], rest[to - 1]);
}

const free = (sc: scene.Scene, ids: readonly string[]) =>
  ids.flatMap((id) => {
    const e = sc.get(id);
    const at = scene.absoluteRect(sc, id);
    return e && at && !e.locked ? [{ ...at, id, el: e }] : [];
  });

const place = (
  boxes: ReturnType<typeof free>,
  to: readonly { id: string; x: number; y: number }[],
): Op[] =>
  boxes.flatMap((b) => {
    const t = to.find((r) => r.id === b.id)!;
    const x = Math.round(b.el.x + t.x - b.x);
    const y = Math.round(b.el.y + t.y - b.y);
    const fields = { ...(x === b.el.x ? {} : { x }), ...(y === b.el.y ? {} : { y }) };
    return Object.keys(fields).length ? [{ op: 'update' as const, id: b.id, fields }] : [];
  });

/** Two or more line up with each other; one alone lines up on the page it is on. */
export function lineUpOps(sc: scene.Scene, ids: readonly string[], how: scene.Align): Op[] {
  const boxes = free(sc, ids);
  if (boxes.length === 1) {
    const parent = boxes[0]!.el.parent_id;
    const page = parent ? scene.absoluteRect(sc, parent) : null;
    if (!page) return [];
    return place(boxes, scene.align([boxes[0]!, { ...page, id: '' }], how));
  }
  return boxes.length ? place(boxes, scene.align(boxes, how)) : [];
}
export const canLineUp = (sc: scene.Scene, ids: readonly string[]): boolean => {
  const boxes = free(sc, ids);
  return boxes.length > 1 || (boxes.length === 1 && !!boxes[0]!.el.parent_id);
};

/** Equal gaps, three or more. */
export function spreadOps(sc: scene.Scene, ids: readonly string[], axis: 'x' | 'y'): Op[] {
  const boxes = free(sc, ids);
  return boxes.length < 3 ? [] : place(boxes, scene.distribute(boxes, axis));
}
export const canSpread = (sc: scene.Scene, ids: readonly string[]): boolean =>
  free(sc, ids).length > 2;

export type BoxField = 'x' | 'y' | 'w' | 'h' | 'rotation';
/** The typed numbers as one change; null when one of them is not a number that can be used. */
export function boxOps(e: El, typed: Record<BoxField, string>): Op[] | null {
  const fields: Partial<Record<BoxField, number>> = {};
  for (const k of ['x', 'y', 'w', 'h', 'rotation'] as const) {
    const raw = typed[k].trim().replace(',', '.');
    const n = Number(raw);
    if (!raw || !Number.isFinite(n) || Math.abs(n) > 1_000_000) return null;
    if ((k === 'w' || k === 'h') && n < MIN_SIDE) return null;
    const v = k === 'rotation' ? turned(n) : Math.round(n);
    if (v !== (k === 'rotation' ? turned(e.rotation) : Math.round(e[k]))) fields[k] = v;
  }
  return Object.keys(fields).length ? [{ op: 'update', id: e.id, fields }] : [];
}
export const MIN_SIDE = 8;

/** Degrees kept between -180 and 180, whole. */
const turned = (deg: number) => {
  const d = (((Math.round(deg) + 180) % 360) + 360) % 360;
  return d - 180 === -180 ? 180 : d - 180;
};

/**
 * Two fingers on an item: it grows about its own middle and turns with them, in 15 degree steps. A
 * turn too small for a step leaves the angle as it was, so a plain pinch never straightens an item.
 */
export function twisted(
  e: El,
  scale: number,
  degrees: number,
): Pick<El, 'x' | 'y' | 'w' | 'h' | 'rotation'> {
  const k = Math.max(scale, MIN_SIDE / Math.max(1, Math.min(e.w, e.h)));
  const w = Math.round(e.w * k);
  const h = Math.round(e.h * k);
  return {
    w,
    h,
    x: Math.round(e.x + (e.w - w) / 2),
    y: Math.round(e.y + (e.h - h) / 2),
    rotation: Math.abs(degrees) < 7.5 ? e.rotation : turned(snapAngle(e.rotation + degrees)),
  };
}

const inside = (r: scene.Rect, p: { x: number; y: number }) =>
  p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h;

/** Everything under a point that can be chosen, top first; a group once, hidden items never. */
export function hitStack(sc: scene.Scene, p: { x: number; y: number }): string[] {
  const out: string[] = [];
  const order = scene.drawOrder(sc);
  for (let i = order.length - 1; i >= 0; i--) {
    const e = order[i]!;
    if (e.type === 'group' || hiddenIn(sc, e.id)) continue;
    const r = scene.absoluteRect(sc, e.id);
    if (!r || !inside(r, p)) continue;
    const id = scene.selectable(sc, e.id);
    if (!out.includes(id)) out.push(id);
  }
  return out;
}

function hiddenIn(sc: scene.Scene, id: string): boolean {
  for (let e = sc.get(id); e; e = e.parent_id ? sc.get(e.parent_id) : undefined)
    if (e.hidden) return true;
  return false;
}

/** A second tap on the same spot chooses what lies beneath, and after the last one the top again. */
export const nextHit = (stack: readonly string[], current: string | undefined): string | null =>
  stack.length ? stack[(stack.indexOf(current ?? '') + 1) % stack.length]! : null;

/**
 * What one finger that starts here moves. A chosen item under the finger comes first, even when
 * something lies over it; then the top item, a photo place on a page included. A page itself is only
 * moved once it is chosen, so a drag on the empty part of a page moves the view.
 */
export function grabbed(
  sc: scene.Scene,
  p: { x: number; y: number },
  selected: readonly string[],
): string[] {
  const stack = hitStack(sc, p);
  const movable = selected.filter((id) => sc.has(id) && !sc.get(id)!.locked);
  if (stack.some((id) => movable.includes(id))) return movable;
  const top = stack[0] ? sc.get(stack[0]) : undefined;
  const page = top?.type === 'frame' && !top.parent_id;
  return top && !top.locked && !page ? [top.id] : [];
}
