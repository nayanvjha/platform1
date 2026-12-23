import type { OpenAPIRegistry, ResponseConfig } from '@asteasolutions/zod-to-openapi';
import {
  AiSelectionCreate,
  AiSelectionList,
  AiSelectionPatch,
  AiSelectionTarget,
  AiSelectionTargetQuery,
  AiSelectionWrite,
} from '../ai-selections';
import { z } from '../zod';

interface Helpers {
  error: (description: string) => ResponseConfig;
  requestIdHeader: Record<string, { schema: { type: 'string' }; description: string }>;
}

/** INT-02: Tatva AI choices on a home project. 404 FEATURE_OFF while `mvx_ai_project_records` is off. */
export function registerAiSelections(
  registry: OpenAPIRegistry,
  { error, requestIdHeader }: Helpers,
) {
  const tags = ['Projects'];
  const security = [{ session: [] }];
  const params = z.object({ id: z.uuid() });
  const one = params.extend({ selectionId: z.uuid() });
  const ok = (description: string, schema: z.ZodType) => ({
    description,
    headers: requestIdHeader,
    content: { 'application/json': { schema } },
  });
  const write = registry.register('AiSelectionWrite', AiSelectionWrite);
  const gone = error('PROJECT_NOT_FOUND, NOT_FOUND, FEATURE_OFF');
  registry.registerPath({
    method: 'get',
    path: '/home-projects/{id}/ai-selections',
    operationId: 'listAiSelections',
    summary: 'What the household chose from Tatva AI for this project (INT-02)',
    tags,
    security,
    request: { params },
    responses: {
      200: ok('Choices by room', registry.register('AiSelectionList', AiSelectionList)),
      404: gone,
    },
  });
  registry.registerPath({
    method: 'get',
    path: '/me/ai-selections/target',
    operationId: 'aiSelectionTarget',
    summary: 'Which project and room one press would put this picture in (INT-02)',
    tags,
    security,
    request: { query: AiSelectionTargetQuery },
    responses: {
      200: ok('Where it goes', registry.register('AiSelectionTarget', AiSelectionTarget)),
      404: error('NOT_FOUND, FEATURE_OFF'),
    },
  });
  registry.registerPath({
    method: 'post',
    path: '/home-projects/{id}/ai-selections',
    operationId: 'createAiSelection',
    summary: 'Use a Tatva AI picture or a product in this project (owner or editor)',
    tags,
    security,
    request: {
      params,
      body: { content: { 'application/json': { schema: AiSelectionCreate } } },
    },
    responses: {
      200: ok('Already there', write),
      201: ok('Chosen', write),
      404: gone,
      409: error('AI_SELECTION_ROOM_TAKEN, AI_OUTPUT_UNDER_REVIEW, AI_SELECTION_LIMIT_REACHED'),
      422: error('ASSET_KIND_MISMATCH'),
      429: error('RATE_LIMITED'),
    },
  });
  registry.registerPath({
    method: 'patch',
    path: '/home-projects/{id}/ai-selections/{selectionId}',
    operationId: 'updateAiSelection',
    summary: 'Change the room or the note, or choose a concept (owner or editor)',
    tags,
    security,
    request: {
      params: one,
      body: { content: { 'application/json': { schema: AiSelectionPatch } } },
    },
    responses: {
      200: ok('Changed', write),
      404: gone,
      409: error('AI_SELECTION_ROOM_TAKEN'),
      429: error('RATE_LIMITED'),
    },
  });
  registry.registerPath({
    method: 'delete',
    path: '/home-projects/{id}/ai-selections/{selectionId}',
    operationId: 'removeAiSelection',
    summary: 'Take a choice off the project; it can come back for 30 days (owner or editor)',
    tags,
    security,
    request: { params: one },
    responses: { 204: { description: 'Removed', headers: requestIdHeader }, 404: gone },
  });
  registry.registerPath({
    method: 'post',
    path: '/home-projects/{id}/ai-selections/{selectionId}/undo',
    operationId: 'undoRemoveAiSelection',
    summary: 'Bring back a choice removed in the last 30 days (owner or editor)',
    tags,
    security,
    request: { params: one },
    responses: { 200: ok('Back', write), 404: gone, 429: error('RATE_LIMITED') },
  });
}
