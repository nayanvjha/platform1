import type { OpenAPIRegistry, ResponseConfig } from '@asteasolutions/zod-to-openapi';
import {
  RoomChangeRequest,
  RoomChangeResult,
  RoomVisualList,
  RoomVisualRequest,
  RoomVisualResult,
} from '../room-visuals';
import { z } from '../zod';

interface Helpers {
  error: (description: string) => ResponseConfig;
  requestIdHeader: Record<string, { schema: { type: 'string' }; description: string }>;
}

/** Room to real: Tatva AI visual ideas of a designed room (behind `room_visualise`). */
export function registerRoomVisuals(
  registry: OpenAPIRegistry,
  { error, requestIdHeader }: Helpers,
) {
  const params = z.object({ id: z.uuid() });
  const body = (schema: z.ZodType) => ({
    required: true,
    content: { 'application/json': { schema } },
  });
  const ok = (description: string, schema: z.ZodType) => ({
    description,
    headers: requestIdHeader,
    content: { 'application/json': { schema } },
  });
  const common = {
    401: error('UNAUTHENTICATED'),
    404: error('DESIGN_PROJECT_NOT_FOUND, or NOT_FOUND while the switch is off'),
  };
  const write = {
    400: error('VALIDATION_FAILED (a view outside the room, or a layout of another room)'),
    403: error('AI_CONSENT_REQUIRED'),
    409: error('DESIGN_VERSION_CONFLICT or AI_RUN_IN_PROGRESS'),
    422: error('DESIGN_ROOM_REQUIRED'),
    429: error('RATE_LIMITED or AI_LIMIT_REACHED'),
    503: error('AI_DISABLED (switched off, not set up, or paused)'),
    ...common,
  };
  registry.registerPath({
    method: 'post',
    path: '/design/projects/{id}/visuals',
    operationId: 'createRoomVisual',
    summary:
      'Queue one Tatva AI visual idea of the saved room, or of a layout card of it; the same room, view and light again answers the earlier picture',
    tags: ['Design'],
    security: [{ session: [] }],
    request: {
      params,
      body: body(registry.register('RoomVisualRequest', RoomVisualRequest)),
    },
    responses: {
      200: ok('The run', registry.register('RoomVisualResult', RoomVisualResult)),
      ...write,
    },
  });
  registry.registerPath({
    method: 'get',
    path: '/design/projects/{id}/visuals',
    operationId: 'listRoomVisuals',
    summary: "The member's visual ideas of this room, newest first, with their checks",
    tags: ['Design'],
    security: [{ session: [] }],
    request: { params },
    responses: {
      200: ok('Up to 40 pictures', registry.register('RoomVisualList', RoomVisualList)),
      ...common,
    },
  });
  registry.registerPath({
    method: 'post',
    path: '/design/projects/{id}/visual-changes',
    operationId: 'changeRoomInWords',
    summary:
      "A change to the room in the member's words: Tatva AI names it, code works out the place, checks the room and saves a new version, or says why not",
    tags: ['Design'],
    security: [{ session: [] }],
    request: {
      params,
      body: body(registry.register('RoomChangeRequest', RoomChangeRequest)),
    },
    responses: {
      200: ok('What was done', registry.register('RoomChangeResult', RoomChangeResult)),
      ...write,
    },
  });
}
