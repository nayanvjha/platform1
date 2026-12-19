import type { OpenAPIRegistry, ResponseConfig } from '@asteasolutions/zod-to-openapi';
import { VisualSearchRequest, VisualSearchResult } from '../visual-search';
import type { z } from '../zod';

interface Helpers {
  error: (description: string) => ResponseConfig;
  requestIdHeader: Record<string, { schema: { type: 'string' }; description: string }>;
}

/**
 * PT-07 "Find this look". Signed-in members only; 404 while `mvx_visual_search` is off; 503
 * `SERVICE_UNAVAILABLE` (details.reason `index_not_ready`) until an image model and an index exist
 * (D-VD-02, D-SMC-11).
 */
export function registerVisualSearch(
  registry: OpenAPIRegistry,
  { error, requestIdHeader }: Helpers,
) {
  const result = registry.register('VisualSearchResult', VisualSearchResult);
  registry.registerPath({
    method: 'post',
    path: '/ideas/visual-search',
    operationId: 'visualSearchIdeas',
    summary:
      'PT-07: ideas that look like one photo (read in memory, never kept); ranked, never a percentage',
    tags: ['Ideas'],
    security: [{ session: [] }],
    request: {
      body: { content: { 'application/json': { schema: VisualSearchRequest as z.ZodType } } },
    },
    responses: {
      200: {
        description: 'Look-alike ideas',
        headers: requestIdHeader,
        content: { 'application/json': { schema: result } },
      },
      400: error('VALIDATION_FAILED (not a JPEG, PNG or WebP, or a crop outside the photo)'),
      401: error('Signed out'),
      404: error('Visual search off'),
      413: error('PAYLOAD_TOO_LARGE'),
      429: error('RATE_LIMITED (6 a minute, 40 a day)'),
      503: error('SERVICE_UNAVAILABLE (details.reason index_not_ready)'),
    },
  });
}
