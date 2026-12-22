import type { Env } from '../../config/env';
import { OnnxClipEmbedder } from './onnx-clip-embedder';
import type { ImageEmbedder } from './ports';

/**
 * Which image encoder a deployed environment uses. A real one only when a model path is configured;
 * the caller has already checked the switch `mvx_visual_search` is on. Otherwise null, and the route
 * answers 503 `index_not_ready`. The fakes are for tests and are never chosen here.
 */
export function selectEmbedder(env: Pick<Env, 'VISUAL_SEARCH_MODEL_PATH'>): ImageEmbedder | null {
  const path = env.VISUAL_SEARCH_MODEL_PATH?.trim();
  return path ? new OnnxClipEmbedder(path) : null;
}
