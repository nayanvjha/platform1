import type { OpenAPIRegistry, ResponseConfig } from '@asteasolutions/zod-to-openapi';
import {
  AdminLookRequest,
  AdminLookRequestList,
  AdminLookRequestPatch,
  AdminLookRequestsQuery,
  LookRequestCreate,
  LookRequestCreated,
} from '../look-requests';
import { z } from '../zod';

interface Helpers {
  error: (description: string) => ResponseConfig;
  requestIdHeader: Record<string, { schema: { type: 'string' }; description: string }>;
}

/** INT-03 FR-8: "Tell us what you need" when nobody fits a look, and the staff side of it. */
export function registerLookRequests(
  registry: OpenAPIRegistry,
  { error, requestIdHeader }: Helpers,
) {
  const created = registry.register('LookRequestCreated', LookRequestCreated);
  const one = registry.register('AdminLookRequest', AdminLookRequest);
  const list = registry.register('AdminLookRequestList', AdminLookRequestList);
  const json = (schema: z.ZodType) => ({ content: { 'application/json': { schema } } });
  const ok = (description: string, schema: z.ZodType) => ({
    description,
    headers: requestIdHeader,
    ...json(schema),
  });
  const staff = [{ staffSession: [] }];
  const common = {
    400: error('VALIDATION_FAILED'),
    401: error('No staff session, or it ended'),
    403: error('STAFF_ROLE_REQUIRED or CSRF_REJECTED'),
    429: error('Rate limited'),
  };

  registry.registerPath({
    method: 'post',
    path: '/discovery/look-requests',
    operationId: 'createLookRequest',
    summary: 'Ask Tatva staff to look for someone; no professional is told (INT-03 FR-8)',
    tags: ['Discovery'],
    security: [{ session: [] }],
    request: {
      headers: z.object({ 'idempotency-key': z.uuid() }),
      body: json(LookRequestCreate),
    },
    responses: {
      201: ok('Kept for staff; the same key answers with the same request', created),
      400: error('VALIDATION_FAILED (an unknown style too) or IDEMPOTENCY_KEY_REQUIRED'),
      401: error('Signed out'),
      403: error('ROLE_REQUIRED (homeowners only) or CSRF_REJECTED'),
      404: error('Switched off'),
      422: error('BLOCKED_TEXT (contact details in the note) or IDEMPOTENCY_KEY_REUSED'),
      429: error('Rate limited (10 a day)'),
    },
  });
  registry.registerPath({
    method: 'get',
    path: '/admin/look-requests',
    operationId: 'listLookRequests',
    summary: 'Requests for a professional, longest waiting first (INT-03 FR-8)',
    tags: ['Admin operations'],
    security: staff,
    request: { query: AdminLookRequestsQuery },
    responses: { 200: ok('OK', list), ...common },
  });
  registry.registerPath({
    method: 'patch',
    path: '/admin/look-requests/{id}',
    operationId: 'updateLookRequest',
    summary: 'Mark a request contacted, closed or new again; audited with the reason',
    tags: ['Admin operations'],
    security: staff,
    request: {
      params: z.object({ id: z.uuid() }),
      headers: z.object({ 'x-action-reason': z.string().min(1) }),
      body: json(AdminLookRequestPatch),
    },
    responses: {
      200: ok('OK', one),
      ...common,
      400: error('VALIDATION_FAILED or REASON_REQUIRED'),
      404: error('No such request'),
    },
  });
}
