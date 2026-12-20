import type { VisualSearchCrop, VisualSearchMime } from '@tatva/contracts';

/**
 * PT-07 ports. No real adapter exists: the image model waits on D-VD-02 (model and weights licence)
 * and the index waits on D-SMC-11 (counsel) and pgvector. With either missing the route answers 503
 * `index_not_ready`. Tests plug in the fakes in `fake-adapters.ts`.
 */
export interface ImageEmbedder {
  /** Recorded with every vector, so a model change can re-embed (section 9). */
  readonly modelVersion: string;
  readonly dimensions: number;
  embed(image: Buffer, mime: VisualSearchMime, crop?: VisualSearchCrop): Promise<number[]>;
}

export interface VisualIndex {
  /**
   * Nearest eligible images (licence allows Tatva AI features, published, visible, not held, not
   * blocked for the caller), nearest first. `null` while the index is not ready (FR-8).
   */
  nearest(
    vector: readonly number[],
    modelVersion: string,
    limit: number,
    viewerUserId: string,
  ): Promise<{ portfolio_image_id: string }[] | null>;
}
