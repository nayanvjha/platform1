import type { RoomType } from '@tatva/contracts';

export type { ImageEmbedder } from '@tatva/ai/clip';

/**
 * PT-07 ports. The real encoder (`@tatva/ai/clip`) is chosen only when a model path is
 * configured and the switch is on; the index (`pg-visual-index.ts`) needs pgvector. With either
 * missing the route answers 503 `index_not_ready`. Tests plug in the fakes in `fake-adapters.ts`.
 */
export interface VisualIndex {
  /**
   * How many eligible pictures are indexed for these rooms (all rooms when empty), asked before any
   * photo is encoded (FR-8). `null` while there is no index.
   */
  count(modelVersion: string, rooms: readonly RoomType[]): Promise<number | null>;
  /**
   * Nearest eligible library designs (`visual_search_eligible`, not hidden or reported by the
   * caller), nearest first. `null` while the index is not ready.
   */
  nearest(
    vector: readonly number[],
    modelVersion: string,
    limit: number,
    viewerUserId: string,
    rooms: readonly RoomType[],
  ): Promise<{ design_id: string }[] | null>;
}
