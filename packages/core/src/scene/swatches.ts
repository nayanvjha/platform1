import type { SceneElement } from './index';

/**
 * MB-05 (FR-7) "Share palette": the row a chosen colour is in, else the chosen one, else every colour.
 */
export function swatchesToShare(
  sc: Map<string, SceneElement>,
  selected: readonly string[],
): string[] {
  const all = [...sc.values()].filter((e) => e.type === 'swatch' && !e.hidden);
  const chosen = selected.map((id) => sc.get(id)).filter((e) => !!e);
  const groups = new Set(
    chosen.flatMap((e) =>
      e.type === 'group'
        ? [e.id]
        : e.type === 'swatch' && e.parent_id && sc.get(e.parent_id)?.type === 'group'
          ? [e.parent_id]
          : [],
    ),
  );
  const near = all.filter(
    (e) => selected.includes(e.id) || (e.parent_id !== null && groups.has(e.parent_id)),
  );
  return (near.length ? near : all).map((e) => e.id);
}
