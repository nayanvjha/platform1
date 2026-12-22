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

/** The person's own photo of their home: put here from their phone or their project, not by Tatva AI. */
export function isOwnPhoto(e: Pick<SceneElement, 'type' | 'props'>): boolean {
  const from = (e.props.source as { kind?: unknown } | undefined)?.kind;
  return e.type === 'image' && (from === 'upload' || from === 'project_asset') && !isTatvaAiItem(e);
}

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
  drop((e) => e.type === 'sticky' || (keep.photos === false && isOwnPhoto(e)));
  orphans();
  const held = new Set([...shown.values()].map((e) => e.parent_id));
  drop((e) => e.type === 'frame' && typeof e.props.slot === 'object' && !held.has(e.id));
  return els.filter((e) => shown.has(e.id));
}

/** How many of the person's own photos are on the moodboard (the share sheet says so). */
export const ownPhotoCount = (els: readonly Item[]): number =>
  outside(els).filter((e) => isOwnPhoto(e)).length;
