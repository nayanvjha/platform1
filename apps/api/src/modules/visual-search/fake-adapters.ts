import { createHash } from 'node:crypto';
import { VISUAL_SEARCH_MIN_INDEXED } from '@tatva/contracts';
import type { ImageEmbedder, VisualIndex } from './ports';

/**
 * PT-07 fakes for tests and local runs only, never wired in a deployed environment: a vector made
 * from the photo's hash (same photo, same vector) and an index over a fixed list.
 */
export class FakeImageEmbedder implements ImageEmbedder {
  readonly modelVersion = 'fake-hash-8';
  readonly dimensions = 8;
  calls = 0;
  embed(image: Buffer): Promise<number[]> {
    this.calls += 1;
    const digest = createHash('sha256').update(image).digest();
    return Promise.resolve(Array.from(digest.subarray(0, this.dimensions), (x) => x / 255));
  }
}

export class FakeVisualIndex implements VisualIndex {
  constructor(
    private readonly ids: string[] | null,
    /** What FR-8 counts; enough for search unless a test says otherwise. */
    private readonly indexed: number = VISUAL_SEARCH_MIN_INDEXED,
  ) {}
  count() {
    return Promise.resolve(this.ids === null ? null : this.indexed);
  }
  nearest(_v: readonly number[], _m: string, limit: number) {
    return Promise.resolve(
      this.ids === null ? null : this.ids.slice(0, limit).map((design_id) => ({ design_id })),
    );
  }
}
