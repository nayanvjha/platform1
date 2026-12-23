import type { Rect, Scene, SceneElement, SceneOp } from './index';

/**
 * MB-07 FR-1: a short note with a line to an item. One group holds the words and the line, and its
 * `callout_for` names the item, so the note is made, moved, deleted and undone as one thing. It has the
 * item's own parent, so it stays on the item's page.
 */
export const CALLOUT_MAX = 140;
const WIDTH = 240;
const GAP = 56;
/** Of the words as drawn at size "m": about this many letters fit a line, this tall. */
const LETTERS = 24;
const LINE = 24;

const calloutFor = (e: SceneElement | undefined): string | null =>
  e?.type === 'group' && typeof e.props.callout_for === 'string' ? e.props.callout_for : null;

/** The item a note is about; null when this is not a note with a line. */
export const calloutTarget = (scene: Scene, id: string): string | null => calloutFor(scene.get(id));

/** The words inside a note with a line. */
export function calloutWords(scene: Scene, id: string): SceneElement | null {
  if (!calloutFor(scene.get(id))) return null;
  for (const e of scene.values()) if (e.parent_id === id && e.type === 'text') return e;
  return null;
}

/** `ids`, and the notes whose line goes to one of them: they are moved and deleted together. */
export function withCallouts(scene: Scene, ids: readonly string[]): string[] {
  const going = new Set(ids);
  for (const e of scene.values()) {
    const target = calloutFor(e);
    // A locked note stays; so does one on another page.
    if (target && going.has(target) && !e.locked && e.parent_id === scene.get(target)?.parent_id)
      going.add(e.id);
  }
  return [...going];
}

const clean = (text: string) => text.replace(/\s+/g, ' ').trim().slice(0, CALLOUT_MAX);
const heightOf = (text: string) => Math.max(1, Math.ceil(text.length / LETTERS)) * LINE + 8;

/**
 * The ops that put `words` beside `targetId`: to its right, or to its left when the page ends there, or
 * under it when neither side has room. Empty words or a missing item give no ops.
 */
export function calloutOps(
  scene: Scene,
  targetId: string,
  words: string,
  newId: () => string,
  top: number,
  name: string,
): SceneOp[] {
  const target = scene.get(targetId);
  const text = clean(words);
  if (!target || !text) return [];
  const page = target.parent_id ? scene.get(target.parent_id) : undefined;
  const h = heightOf(text);
  const edge = page?.type === 'frame' ? page.w : Infinity;
  const right = target.x + target.w + GAP + WIDTH <= edge;
  const left = !right && target.x - GAP - WIDTH >= 0;
  const middle = target.y + target.h / 2;
  // The group's own box holds the words and the line, both counted from its corner.
  const box: Rect = right
    ? { x: target.x + target.w, y: middle - h / 2, w: GAP + WIDTH, h }
    : left
      ? { x: target.x - GAP - WIDTH, y: middle - h / 2, w: GAP + WIDTH, h }
      : { x: target.x, y: target.y + target.h, w: WIDTH, h: GAP + h };
  const at = right ? { x: GAP, y: 0 } : left ? { x: 0, y: 0 } : { x: 0, y: GAP };
  // From the words to the item, so an arrow would point at the item.
  const points = right
    ? [GAP - 8, h / 2, 0, h / 2]
    : left
      ? [WIDTH + 8, h / 2, WIDTH + GAP, h / 2]
      : [16, GAP - 8, 16, 0];
  const group = newId();
  const part = { parent_id: group, rotation: 0, locked: false };
  return [
    {
      op: 'create',
      element: {
        id: group,
        type: 'group',
        parent_id: target.parent_id,
        z: top + 1,
        x: Math.round(box.x),
        y: Math.round(box.y),
        w: box.w,
        h: box.h,
        rotation: 0,
        locked: false,
        props: { name: `Note: ${name}`.slice(0, 120), callout_for: targetId },
      },
    },
    {
      op: 'create',
      element: {
        ...part,
        id: newId(),
        type: 'line',
        z: 1,
        x: 0,
        y: 0,
        w: box.w,
        h: box.h,
        props: { points, stroke: 'accent', stroke_width: 2, arrow: true },
      },
    },
    {
      op: 'create',
      element: {
        ...part,
        id: newId(),
        type: 'text',
        z: 2,
        ...at,
        w: WIDTH,
        h,
        props: { text, size: 'm', colour: 'ink' },
      },
    },
  ];
}

/** New words for a note with a line, in one step. */
export function calloutTextOps(scene: Scene, id: string, words: string): SceneOp[] {
  const el = calloutWords(scene, id);
  const text = clean(words);
  if (!el || !text || text === el.props.text) return [];
  return [{ op: 'update', id: el.id, fields: { props: { ...el.props, text }, h: heightOf(text) } }];
}
