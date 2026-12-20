import type { VisualSearchCrop, VisualSearchMime } from '@tatva/contracts';

/**
 * PT-07 ports. The real encoder (`onnx-clip-embedder.ts`) is chosen only when a model path is
 * configured and the switch is on; the index (`pg-visual-index.ts`) needs pgvector. With either
 * missing the route answers 503 `index_not_ready`. Tests plug in the fakes in `fake-adapters.ts`.
 */
export interface ImageEmbedder {
  /** Recorded with every vector, so a model change can re-embed (section 9). */
  readonly modelVersion: string;
  readonly dimensions: number;
  embed(image: Buffer, mime: VisualSearchMime, crop?: VisualSearchCrop): Promise<number[]>;
}

export interface VisualIndex {
  /** Optional cheap check before any photo is encoded: false while the table is missing. */
  ready?(): Promise<boolean>;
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
