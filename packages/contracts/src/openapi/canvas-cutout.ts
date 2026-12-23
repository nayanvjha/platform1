import type { OpenAPIRegistry, ResponseConfig } from '@asteasolutions/zod-to-openapi';
import {
  CanvasCutoutBody,
  CanvasCutoutCheck,
  CanvasCutoutStarted,
  CanvasCutoutState,
} from '../canvas-cutout';
import { z } from '../zod';

interface Helpers {
  error: (description: string) => ResponseConfig;
  requestIdHeader: Record<string, { schema: { type: 'string' }; description: string }>;
}

/** MB-03: cut a picture out of its background. 404 FEATURE_OFF while `mvx_moodboard_cutout` is off. */
export function registerCanvasCutout(
  registry: OpenAPIRegistry,
  { error, requestIdHeader }: Helpers,
) {
  const tags = ['Canvas'];
  const security = [{ session: [] }];
  const ok = (description: string, schema: z.ZodType) => ({
    description,
    headers: requestIdHeader,
    content: { 'application/json': { schema } },
  });
  const state = ok('State', registry.register('CanvasCutoutState', CanvasCutoutState));
  const missing = error('NOT_FOUND, FEATURE_OFF');
  registry.registerPath({
    method: 'get',
    path: '/canvas/documents/{id}/cutout',
    operationId: 'checkCanvasCutout',
    summary: 'Whether this picture can be cut out, and one already under way (MB-03)',
    tags,
    security,
    request: { params: z.object({ id: z.uuid() }), query: z.object({ element_id: z.uuid() }) },
    responses: {
      200: ok('Check', registry.register('CanvasCutoutCheck', CanvasCutoutCheck)),
      404: missing,
    },
  });
  registry.registerPath({
    method: 'post',
    path: '/canvas/documents/{id}/cutout',
    operationId: 'startCanvasCutout',
    summary: 'Cut a picture out of its background; the original stays (MB-03)',
    tags,
    security,
    request: {
      params: z.object({ id: z.uuid() }),
      body: { content: { 'application/json': { schema: CanvasCutoutBody } } },
    },
    responses: {
      202: ok('Started', registry.register('CanvasCutoutStarted', CanvasCutoutStarted)),
      403: error('FORBIDDEN (reason not_yours or licence)'),
      404: missing,
      413: error('FILE_TOO_LARGE'),
      422: error('AI_INPUT_NOT_ALLOWED (not a picture), FILE_NOT_READY'),
      429: error('RATE_LIMITED'),
    },
  });
  registry.registerPath({
    method: 'get',
    path: '/canvas/cutouts/{jobId}',
    operationId: 'canvasCutout',
    summary: 'How it is going; the first read after it is done places it (MB-03)',
    tags,
    security,
    request: { params: z.object({ jobId: z.uuid() }) },
    responses: { 200: state, 404: missing },
  });
  registry.registerPath({
    method: 'post',
    path: '/canvas/cutouts/{jobId}/cancel',
    operationId: 'cancelCanvasCutout',
    summary: 'Stop it (MB-03)',
    tags,
    security,
    request: { params: z.object({ jobId: z.uuid() }) },
    responses: { 200: state, 404: missing },
  });
}
