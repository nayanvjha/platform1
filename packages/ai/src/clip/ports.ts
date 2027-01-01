import type { VisualSearchCrop, VisualSearchMime } from '@tatva/contracts';

/** PT-07: one photo in, one vector out. The API embeds the query, the worker the library. */
export interface ImageEmbedder {
  /** Recorded with every vector, so a model change can re-embed. */
  readonly modelVersion: string;
  readonly dimensions: number;
  embed(image: Buffer, mime: VisualSearchMime, crop?: VisualSearchCrop): Promise<number[]>;
}
