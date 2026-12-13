import type { OpenAPIRegistry, ResponseConfig } from '@asteasolutions/zod-to-openapi';
import {
  AddCaptureMeasurement,
  AddCapturePhoto,
  PutCaptureNote,
  SiteCaptureList,
  SiteCaptureRoom,
} from '../site-capture';
import { z } from '../zod';

interface Helpers {
  error: (description: string) => ResponseConfig;
  requestIdHeader: Record<string, { schema: { type: 'string' }; description: string }>;
}

/**
 * Design parity P2.10 (screens 106 to 111): site capture, room by room, over a home plan's own
 * rooms. Members who can read the plan read it; owners and editors add photos, measurements and
 * the room note. Every route answers 404 while `features.plan_site_visit` is off (a legal gate,
 * off everywhere until counsel reads the wording).
 */
export function registerSiteCapture(
  registry: OpenAPIRegistry,
  { error, requestIdHeader }: Helpers,
) {
  const security = [{ session: [] }];
  const tags = ['Site capture'];
  const json = (schema: z.ZodType) => ({ content: { 'application/json': { schema } } });
  const ok = (description: string, schema: z.ZodType) => ({
    description,
    headers: requestIdHeader,
    ...json(schema),
  });
  const list = registry.register('SiteCaptureList', SiteCaptureList);
  const room = registry.register('SiteCaptureRoom', SiteCaptureRoom);
  const off = 'Not found, not a member, or features.plan_site_visit is off';
  const roomParams = z.object({ id: z.uuid(), roomId: z.string() });
  const writeErrors = {
    400: error('VALIDATION_FAILED or BLOCKED_TEXT'),
    401: error('Signed out'),
    403: error('ACCOUNT_SUSPENDED or DELETION_PENDING'),
    404: error(`${off}; the room is not in the current plan; or the caller only views`),
    409: error('LIMIT_REACHED: the room has the most photos or measurements it can hold'),
    422: error('PLAN_SITE_MEASUREMENT_INVALID: the photo is not my finished site_photo file'),
  };

  registry.registerPath({
    method: 'get',
    path: '/plans/{id}/site-capture',
    operationId: 'getSiteCapture',
    summary: 'The plan rooms with their site photos and measured sizes (screens 106, 111)',
    tags,
    security,
    request: { params: z.object({ id: z.uuid() }) },
    responses: { 200: ok('OK', list), 401: error('Signed out'), 404: error(off) },
  });

  registry.registerPath({
    method: 'get',
    path: '/plans/{id}/site-capture/rooms/{roomId}',
    operationId: 'getSiteCaptureRoom',
    summary: "One room's photos, measurements and note (screen 108)",
    tags,
    security,
    request: { params: roomParams },
    responses: { 200: ok('OK', room), 401: error('Signed out'), 404: error(off) },
  });

  registry.registerPath({
    method: 'post',
    path: '/plans/{id}/site-capture/rooms/{roomId}/measurements',
    operationId: 'addSiteCaptureMeasurement',
    summary:
      'Add a measurement; length, width and height replace the earlier one; the state is recomputed (screen 109)',
    tags,
    security,
    request: { params: roomParams, body: json(AddCaptureMeasurement) },
    responses: { 201: ok('The room after the change', room), ...writeErrors },
  });

  registry.registerPath({
    method: 'post',
    path: '/plans/{id}/site-capture/rooms/{roomId}/photos',
    operationId: 'addSiteCapturePhoto',
    summary: 'Add one of my uploaded site_photo files to the room (screens 108, 110)',
    tags,
    security,
    request: { params: roomParams, body: json(AddCapturePhoto) },
    responses: { 201: ok('The room after the change', room), ...writeErrors },
  });

  registry.registerPath({
    method: 'put',
    path: '/plans/{id}/site-capture/rooms/{roomId}/note',
    operationId: 'putSiteCaptureNote',
    summary: "Set or clear the room's note (screen 108)",
    tags,
    security,
    request: { params: roomParams, body: json(PutCaptureNote) },
    responses: { 200: ok('The room after the change', room), ...writeErrors },
  });
}
