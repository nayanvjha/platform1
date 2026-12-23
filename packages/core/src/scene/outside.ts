import type { SceneElement } from './index';

/**
 * MB-09: what a moodboard shows outside its editor (a shared link, present mode, an export). One rule
 * for the worker, the server, the web and the phone, so the three can never disagree.
 */
type Item = Pick<SceneElement, 'id' | 'type' | 'parent_id' | 'props' | 'hidden'>;

/** The words every output carries while a Tatva AI item is on it (AI-Q10). */
export const TATVA_AI_LABEL = 'Tatva AI concept, not measured';

/** A picture Tatva AI made, or something a person took from a Tatva AI suggestion. */
export function isTatvaAiItem(e: Pick<SceneElement, 'props'>): boolean {
  return (
    e.props.made_with_ai === true ||
    (typeof e.props.generated === 'object' && e.props.generated !== null) ||
    e.props.suggested === 'tatva_ai'
  );
}

export const hasTatvaAiItem = (els: Iterable<Pick<SceneElement, 'props'>>): boolean => {
  for (const e of els) if (isTatvaAiItem(e)) return true;
  return false;
};

/** Places a picture can come from that are never the person's own photo. */
const NOT_OWN: ReadonlySet<unknown> = new Set(['collection_item', 'catalogue_product', 'plan']);

/**
 * The person's own photo of their home, wherever they added it from: their phone, their project, a
 * saved board or the photo a design began with. A picture Tatva AI made is not one, and neither is a
 * published picture with its maker's credit. When in doubt it counts as their own, so it stays private.
 */
export function isOwnPhoto(e: Pick<SceneElement, 'type' | 'props'>): boolean {
  if (e.type !== 'image' || e.props.made_with_ai === true) return false;
  if (typeof e.props.generated === 'object' && e.props.generated !== null) return false;
  if (e.props.credit_locked === true) return false;
  const from = (e.props.source as { kind?: unknown } | undefined)?.kind;
  return from === undefined ? typeof e.props.file_id === 'string' : !NOT_OWN.has(from);
}

/** A private note: a sticky, or a note pinned to an item (MB-07), whose words sit inside its group. */
const isNote = (e: Item): boolean =>
  e.type === 'sticky' || (e.type === 'group' && typeof e.props.callout_for === 'string');

/**
 * The elements that may leave the editor: hidden layers, private notes and empty template places go,
 * with everything inside them. Comments and people are never elements, so they cannot be here.
 */
export function outside<T extends Item>(els: readonly T[], keep: { photos?: boolean } = {}): T[] {
  const shown = new Map(els.filter((e) => !e.hidden).map((e) => [e.id, e]));
  const drop = (test: (e: T) => boolean) => {
    for (const e of [...shown.values()]) if (test(e)) shown.delete(e.id);
  };
  const orphans = () => {
    for (let before = -1; before !== shown.size;) {
      before = shown.size;
      drop((e) => !!e.parent_id && !shown.has(e.parent_id));
    }
  };
  orphans();
  drop((e) => isNote(e) || (keep.photos === false && isOwnPhoto(e)));
  orphans();
  const held = new Set([...shown.values()].map((e) => e.parent_id));
  drop((e) => e.type === 'frame' && typeof e.props.slot === 'object' && !held.has(e.id));
  return els.filter((e) => shown.has(e.id));
}

/** How many of the person's own photos are on the moodboard (the share sheet says so). */
export const ownPhotoCount = (els: readonly Item[]): number =>
  outside(els).filter((e) => isOwnPhoto(e)).length;
