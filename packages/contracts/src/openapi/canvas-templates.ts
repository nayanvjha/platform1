import type { OpenAPIRegistry, ResponseConfig } from '@asteasolutions/zod-to-openapi';
import { CanvasDocument, CanvasFileVariant } from '../canvas-documents';
import {
  AdminCanvasTemplate,
  AdminCanvasTemplateFull,
  AdminCanvasTemplateImport,
  AdminCanvasTemplateList,
  AdminCanvasTemplatePatch,
  CanvasSlotFill,
  CanvasSlotFillResult,
  CanvasTemplateApply,
  CanvasTemplateFull,
  CanvasTemplateList,
  CanvasTemplateQuery,
} from '../canvas-templates';
import { z } from '../zod';

interface Helpers {
  error: (description: string) => ResponseConfig;
  requestIdHeader: Record<string, { schema: { type: 'string' }; description: string }>;
}

/**
 * SMC-02: board templates. The member routes answer 404 FEATURE_OFF while `features.smc_templates` is
 * off; the staff routes stay open so a first set can be prepared.
 */
export function registerCanvasTemplates(
  registry: OpenAPIRegistry,
  { error, requestIdHeader }: Helpers,
) {
  const tags = ['Canvas'];
  const adminTags = ['Admin Studio'];
  const security = [{ session: [] }];
  const staff = [{ staffSession: [] }];
  const json = (schema: z.ZodType) => ({ content: { 'application/json': { schema } } });
  const ok = (description: string, schema: z.ZodType) => ({
    description,
    headers: requestIdHeader,
    content: { 'application/json': { schema } },
  });
  const missing = error('FEATURE_OFF, NOT_FOUND');
  const read = { 401: error('No staff session, or it ended'), 403: error('STAFF_ROLE_REQUIRED') };
  const write = {
    ...read,
    400: error('VALIDATION_FAILED (also a missing X-Action-Reason)'),
    404: error('NOT_FOUND'),
  };
  const actionReason = z.object({ 'x-action-reason': z.string().min(1) });
  const one = z.object({ id: z.uuid() });
  const picture = z.object({ id: z.uuid(), fileId: z.uuid() });

  registry.registerPath({
    method: 'get',
    path: '/canvas/templates',
    operationId: 'listCanvasTemplates',
    summary: 'Published board templates; with board_id, the closest to that board first (SMC-02)',
    tags,
    security,
    request: { query: CanvasTemplateQuery },
    responses: { 200: ok('Templates', CanvasTemplateList), 404: missing },
  });
  registry.registerPath({
    method: 'get',
    path: '/canvas/templates/{id}',
    operationId: 'getCanvasTemplate',
    summary: 'One published template and what it is made of',
    tags,
    security,
    request: { params: one },
    responses: { 200: ok('The template', CanvasTemplateFull), 404: missing },
  });
  registry.registerPath({
    method: 'get',
    path: '/canvas/templates/{id}/files/{fileId}',
    operationId: 'getCanvasTemplateFile',
    summary: 'A picture in a published template, its licence checked on every read',
    tags,
    security,
    request: { params: picture, query: z.object({ variant: CanvasFileVariant }) },
    responses: { 302: { description: 'A short-lived link' }, 404: missing },
  });
  registry.registerPath({
    method: 'post',
    path: '/canvas/templates/{id}/apply',
    operationId: 'applyCanvasTemplate',
    summary: 'An independent copy of a template as a new canvas in a home project',
    tags,
    security,
    request: { params: one, body: json(CanvasTemplateApply) },
    responses: {
      201: ok('The new canvas', CanvasDocument),
      404: missing,
      409: error('PROJECT_ARCHIVED'),
    },
  });
  registry.registerPath({
    method: 'post',
    path: '/canvas/documents/{id}/fill-from-board',
    operationId: 'fillCanvasFromBoard',
    summary:
      'A board put into the empty places of a canvas by code; nothing is written without apply',
    tags,
    security,
    request: { params: one, body: json(CanvasSlotFill) },
    responses: {
      200: ok('What goes where', CanvasSlotFillResult),
      404: missing,
      409: error('CANVAS_VERSION_CONFLICT'),
    },
  });
  registry.registerPath({
    method: 'get',
    path: '/admin/canvas/templates',
    operationId: 'adminListCanvasTemplates',
    summary: 'Every template with what stops it being published (staff)',
    tags: adminTags,
    security: staff,
    responses: { 200: ok('Templates', AdminCanvasTemplateList), ...read },
  });
  registry.registerPath({
    method: 'post',
    path: '/admin/canvas/templates/import',
    operationId: 'adminImportCanvasTemplate',
    summary: 'A draft template copied from a canvas of the named author account',
    tags: adminTags,
    security: staff,
    request: { headers: actionReason, body: json(AdminCanvasTemplateImport) },
    responses: { 201: ok('The draft', AdminCanvasTemplate), ...write },
  });
  registry.registerPath({
    method: 'get',
    path: '/admin/canvas/templates/{id}',
    operationId: 'adminGetCanvasTemplate',
    summary: 'One template and what it is made of (staff)',
    tags: adminTags,
    security: staff,
    request: { params: one },
    responses: {
      200: ok('The template', AdminCanvasTemplateFull),
      404: error('NOT_FOUND'),
      ...read,
    },
  });
  registry.registerPath({
    method: 'get',
    path: '/admin/canvas/templates/{id}/files/{fileId}',
    operationId: 'adminGetCanvasTemplateFile',
    summary: 'A picture in a template (staff)',
    tags: adminTags,
    security: staff,
    request: { params: picture, query: z.object({ variant: CanvasFileVariant }) },
    responses: { 302: { description: 'A short-lived link' }, 404: error('NOT_FOUND'), ...read },
  });
  registry.registerPath({
    method: 'patch',
    path: '/admin/canvas/templates/{id}',
    operationId: 'adminUpdateCanvasTemplate',
    summary: 'Changes the name, category, styles or rooms of a template',
    tags: adminTags,
    security: staff,
    request: { params: one, headers: actionReason, body: json(AdminCanvasTemplatePatch) },
    responses: { 200: ok('The template', AdminCanvasTemplate), ...write },
  });
  registry.registerPath({
    method: 'post',
    path: '/admin/canvas/templates/{id}/publish',
    operationId: 'adminPublishCanvasTemplate',
    summary: 'Publishes a template; refused while anything in it is missing or unlicensed',
    tags: adminTags,
    security: staff,
    request: { params: one, headers: actionReason },
    responses: { 200: ok('The template', AdminCanvasTemplate), ...write },
  });
  registry.registerPath({
    method: 'post',
    path: '/admin/canvas/templates/{id}/unpublish',
    operationId: 'adminUnpublishCanvasTemplate',
    summary: 'Takes a template away from members; copies already made stay',
    tags: adminTags,
    security: staff,
    request: { params: one, headers: actionReason },
    responses: { 200: ok('The template', AdminCanvasTemplate), ...write },
  });
}
