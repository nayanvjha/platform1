import type { OpenAPIRegistry, ResponseConfig } from '@asteasolutions/zod-to-openapi';
import { PlanPictureList, PlanPictureRequest, PlanPictureResult } from '../plan-pictures';
import { z } from '../zod';

interface Helpers {
  error: (description: string) => ResponseConfig;
  requestIdHeader: Record<string, { schema: { type: 'string' }; description: string }>;
}

/** AHS-P07.1: a Tatva AI visual idea from a 3D view (behind `plan_picture_from_view`). */
export function registerPlanPictures(
  registry: OpenAPIRegistry,
  { error, requestIdHeader }: Helpers,
) {
  const request = registry.register('PlanPictureRequest', PlanPictureRequest);
  const result = registry.register('PlanPictureResult', PlanPictureResult);
  registry.registerPath({
    method: 'post',
    path: '/plans/{id}/pictures',
    operationId: 'createPlanPicture',
    summary:
      'Queue one Tatva AI visual idea made from a view of the current saved plan version (owner or editor; Idempotency-Key required); poll GET /ai/runs/{id}',
    tags: ['Plans'],
    security: [{ session: [] }],
    request: {
      params: z.object({ id: z.uuid() }),
      body: { required: true, content: { 'application/json': { schema: request } } },
    },
    responses: {
      201: {
        description: 'The queued run (a repeat with the same key answers the same run)',
        headers: requestIdHeader,
        content: { 'application/json': { schema: result } },
      },
      400: error('IDEMPOTENCY_KEY_REQUIRED or VALIDATION_FAILED (a render of the wrong size)'),
      401: error('UNAUTHENTICATED'),
      403: error('FORBIDDEN (a viewer or commenter of the plan) or AI_CONSENT_REQUIRED'),
      404: error('NOT_FOUND (no such plan or render, no access, or the switch is off)'),
      409: error(
        'INVALID_STATE (not the current saved version, render not ready or older than the version) or AI_RUN_IN_PROGRESS',
      ),
      429: error('RATE_LIMITED or AI_LIMIT_REACHED'),
      503: error('AI_DISABLED (ai.capabilities.plan_render off, no route, or paused)'),
    },
  });
  const list = registry.register('PlanPictureList', PlanPictureList);
  registry.registerPath({
    method: 'get',
    path: '/plans/{id}/pictures',
    operationId: 'listPlanPictures',
    summary:
      "The caller's own Tatva AI visual ideas of this plan, newest first, with the drift verdict and staleness computed on read (AHS-P07.3)",
    tags: ['Plans'],
    security: [{ session: [] }],
    request: { params: z.object({ id: z.uuid() }) },
    responses: {
      200: {
        description: 'Up to 50 pictures',
        headers: requestIdHeader,
        content: { 'application/json': { schema: list } },
      },
      401: error('UNAUTHENTICATED'),
      404: error('NOT_FOUND (no such plan, no access, or the switch is off)'),
    },
  });
}
