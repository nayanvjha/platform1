import type { View } from './StaticLayer';

/** PS-06 (AC-6): where the 2D view was left, held by the editor while the canvas is not mounted. */
export type KeptView = ReturnType<typeof createKeptView>;

export function createKeptView() {
  let kept: { fitKey: number; view: View } | null = null;
  return {
    get: () => kept,
    set: (next: { fitKey: number; view: View }) => {
      kept = next;
    },
  };
}
