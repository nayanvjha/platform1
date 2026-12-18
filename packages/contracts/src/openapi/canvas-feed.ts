import type { OpenAPIRegistry, ResponseConfig } from '@asteasolutions/zod-to-openapi';
import {
  CanvasFeedList,
  CanvasFeedQuery,
  FeedWhy,
  SeeFewerBody,
  SeeFewerResult,
} from '../canvas-feed';
import type { z } from '../zod';

interface Helpers {
  error: (description: string) => ResponseConfig;
  requestIdHeader: Record<string, { schema: { type: 'string' }; description: string }>;
}

/**
 * The one Canvas feed (Track C Part 2, D-TC-09). Guests and members read; 404 unless both
 * `features.canvas` and `features.studio` are on. Order, page size and cursor keys are the Ideas
 * feed's; a cursor from `GET /ideas` is refused here and the reverse.
 */
export function registerCanvasFeed(registry: OpenAPIRegistry, { error, requestIdHeader }: Helpers) {
  const list = registry.register('CanvasFeedList', CanvasFeedList);
  const ok = (description: string, schema: z.ZodType) => ({
    description,
    headers: requestIdHeader,
    content: { 'application/json': { schema } },
  });
  registry.registerPath({
    method: 'get',
    path: '/canvas/feed',
    operationId: 'listCanvasFeed',
    summary: 'Ideas and curated designs in one feed, in the published Ideas order (C-01)',
    tags: ['Canvas'],
    security: [{}, { session: [] }],
    request: { query: CanvasFeedQuery },
    responses: {
      200: ok('A page of ideas and designs', list),
      400: error('INVALID_CURSOR, VALIDATION_FAILED (an unknown studio_category)'),
      404: error('Canvas or Studio off'),
      429: error('RATE_LIMITED (guest 60 per minute per IP, member 300)'),
    },
  });

  // PT-02 (TATVA-MVP-EXPERIENCE): Why and See fewer, 404 while `mvx_feed_personalise` is off.
  const session = [{ session: [] }];
  const off = error('NOT_FOUND (mvx_feed_personalise off, or a tile the member cannot see)');
  registry.registerPath({
    method: 'get',
    path: '/canvas/feed/why/{ideaId}',
    operationId: 'getFeedWhy',
    summary: "Why am I seeing this: at most two reasons from the member's own picks, and the rule",
    tags: ['Canvas'],
    security: session,
    responses: {
      200: ok('The reasons', registry.register('FeedWhy', FeedWhy)),
      401: error('Signed out'),
      404: off,
    },
  });
  registry.registerPath({
    method: 'post',
    path: '/ideas/{id}/see-fewer',
    operationId: 'seeFewer',
    summary: 'See fewer like this: not my style, wrong room, too expensive or already seen',
    tags: ['Canvas'],
    security: session,
    request: { body: { content: { 'application/json': { schema: SeeFewerBody } } } },
    responses: {
      200: ok('What was recorded', registry.register('SeeFewerResult', SeeFewerResult)),
      400: error('VALIDATION_FAILED'),
      401: error('Signed out'),
      404: off,
      429: error('RATE_LIMITED (60 per hour)'),
    },
  });
  registry.registerPath({
    method: 'delete',
    path: '/ideas/{id}/see-fewer',
    operationId: 'undoSeeFewer',
    summary: 'Undo one See fewer answer: the tile comes back, and only what that answer recorded',
    tags: ['Canvas'],
    security: session,
    request: { query: SeeFewerBody },
    responses: {
      204: { description: 'Undone' },
      400: error('VALIDATION_FAILED'),
      401: error('Signed out'),
      404: off,
      429: error('RATE_LIMITED (60 per hour)'),
    },
  });
}
