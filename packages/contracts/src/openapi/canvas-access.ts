import type { OpenAPIRegistry, ResponseConfig } from '@asteasolutions/zod-to-openapi';
import { CanvasAccessList, CanvasInvite, CanvasInviteCreate } from '../canvas-access';
import { z } from '../zod';

interface Helpers {
  error: (description: string) => ResponseConfig;
  requestIdHeader: Record<string, { schema: { type: 'string' }; description: string }>;
}

/** MB-07: who can open one moodboard, and asking a shortlisted professional to it. */
export function registerCanvasAccess(
  registry: OpenAPIRegistry,
  { error, requestIdHeader }: Helpers,
) {
  const tags = ['Canvas'];
  const security = [{ session: [] }];
  const params = z.object({ id: z.uuid() });
  const ok = (description: string, schema: z.ZodType) => ({
    description,
    headers: requestIdHeader,
    content: { 'application/json': { schema } },
  });
  registry.registerPath({
    method: 'get',
    path: '/canvas/documents/{id}/access',
    operationId: 'canvasAccess',
    summary: 'Who can open this moodboard (MB-07)',
    tags,
    security,
    request: { params },
    responses: {
      200: ok('People', registry.register('CanvasAccessList', CanvasAccessList)),
      404: error('NOT_FOUND, FEATURE_OFF'),
    },
  });
  registry.registerPath({
    method: 'post',
    path: '/canvas/documents/{id}/invites',
    operationId: 'inviteToCanvas',
    summary: 'Ask a shortlisted professional to look at this one moodboard (MB-07)',
    tags,
    security,
    request: {
      params,
      body: { content: { 'application/json': { schema: CanvasInviteCreate } } },
    },
    responses: {
      201: ok('Asked', registry.register('CanvasInvite', CanvasInvite)),
      403: error('FORBIDDEN'),
      404: error('NOT_FOUND, FEATURE_OFF'),
      429: error('RATE_LIMITED'),
    },
  });
}
