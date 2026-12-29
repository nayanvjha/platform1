/**
 * PT-07: the image encoder the API and the worker share (`@tatva/ai/clip`), so a library picture and
 * a member's photo are prepared and encoded the same way. A separate entry, so importing the rest of
 * `@tatva/ai` loads neither sharp nor onnxruntime.
 */
import { OnnxClipEmbedder } from './onnx-clip-embedder';
import type { ImageEmbedder } from './ports';

export * from './clip-model';
export * from './onnx-clip-embedder';
export * from './ports';

/** pgvector literal: only finite numbers may reach it (the callers check the vector first). */
export const vectorLiteral = (v: readonly number[]): string => `[${v.join(',')}]`;

/** The real encoder when a model path is configured, else null: nothing is loaded or downloaded. */
export function selectEmbedder(env: {
  VISUAL_SEARCH_MODEL_PATH?: string | undefined;
}): ImageEmbedder | null {
  const path = env.VISUAL_SEARCH_MODEL_PATH?.trim();
  return path ? new OnnxClipEmbedder(path) : null;
}

/** An encoder's output is usable only when it has the promised length and only finite numbers. */
export function validVector(v: readonly number[], dimensions: number): boolean {
  return v.length === dimensions && v.every((x) => Number.isFinite(x));
}
