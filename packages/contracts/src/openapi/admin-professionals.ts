import type { OpenAPIRegistry, ResponseConfig } from '@asteasolutions/zod-to-openapi';
import {
  AddProfessionalNote,
  AdminProfessionalList,
  AdminProfessionalNote,
  AdminProfessionalRecord,
  AdminProfessionalSearch,
  AdminProfessionalSummary,
  ProfessionalListingAction,
  ProfessionalStandingResult,
  ProfessionalVerificationAction,
} from '../admin-professionals';
import { AdminQualification, CheckQualification } from '../professional-extras';
import { z } from '../zod';

interface Helpers {
  error: (description: string) => ResponseConfig;
  requestIdHeader: Record<string, { schema: { type: 'string' }; description: string }>;
}

/** The staff register of professionals (rows 118 to 124 of `ADMIN_OPS_ROUTES`). */
export function registerAdminProfessionals(
  registry: OpenAPIRegistry,
  { error, requestIdHeader }: Helpers,
) {
  const summary = registry.register('AdminProfessionalSummary', AdminProfessionalSummary);
  const list = registry.register('AdminProfessionalList', AdminProfessionalList);
  const record = registry.register('AdminProfessionalRecord', AdminProfessionalRecord);
  const note = registry.register('AdminProfessionalNote', AdminProfessionalNote);
  const qualification = registry.register('AdminQualification', AdminQualification);
  const standing = registry.register('ProfessionalStandingResult', ProfessionalStandingResult);

  const tags = ['Admin professionals'];
  const security = [{ staffSession: [] }];
  const json = (schema: z.ZodType) => ({ content: { 'application/json': { schema } } });
  const ok = (description: string, schema: z.ZodType) => ({
    description,
    headers: requestIdHeader,
    ...json(schema),
  });
  const params = z.object({ id: z.uuid() });
  const accessReason = z.object({ 'x-access-reason': z.string().min(1) });
  const actionReason = z.object({ 'x-action-reason': z.string().min(1) });
  const common = {
    401: error('No staff session, or it ended'),
    403: error('STAFF_ROLE_REQUIRED or CSRF_REJECTED'),
    429: error('Rate limited'),
  };
  const write = {
    ...common,
    400: error('VALIDATION_FAILED or REASON_REQUIRED'),
    404: error('No such professional'),
  };

  registry.registerPath({
    method: 'get',
    path: '/admin/professionals/summary',
    operationId: 'getAdminProfessionalSummary',
    summary: 'How many professionals are at each stage. Counts only; Ops and Super admin',
    tags,
    security,
    responses: { 200: ok('OK', summary), ...common },
  });
  registry.registerPath({
    method: 'post',
    path: '/admin/professionals/search',
    operationId: 'searchAdminProfessionals',
    summary:
      'The register: name, stage, category and area, newest first. The name is never in a URL',
    tags,
    security,
    request: { body: json(AdminProfessionalSearch) },
    responses: {
      200: ok('OK', list),
      ...common,
      400: error('VALIDATION_FAILED or INVALID_CURSOR'),
    },
  });
  registry.registerPath({
    method: 'get',
    path: '/admin/professionals/{id}',
    operationId: 'getAdminProfessional',
    summary:
      'One professional with cases, notes, history and why they are or are not live; audited',
    tags,
    security,
    request: { params, headers: accessReason },
    responses: { 200: ok('OK', record), ...write },
  });
  registry.registerPath({
    method: 'post',
    path: '/admin/professionals/{id}/notes',
    operationId: 'addAdminProfessionalNote',
    summary: 'Add an internal note. Never shown to a member; the audit row does not repeat it',
    tags,
    security,
    request: { params, headers: actionReason, body: json(AddProfessionalNote) },
    responses: { 201: ok('Added', note), ...write },
  });
  registry.registerPath({
    method: 'post',
    path: '/admin/professionals/{id}/listing',
    operationId: 'setAdminProfessionalListing',
    summary:
      'Hide a professional from the marketplace, or show them again (C1). Verification stays',
    tags,
    security,
    request: { params, headers: actionReason, body: json(ProfessionalListingAction) },
    responses: {
      200: ok('The standing now', standing),
      ...write,
      409: error('INVALID_STATE: already hidden or not hidden'),
    },
  });
  registry.registerPath({
    method: 'post',
    path: '/admin/professionals/{id}/qualifications/{qualificationId}/check',
    operationId: 'checkAdminProfessionalQualification',
    summary:
      'Mark a stated qualification as checked by Tatva, or take the mark away (C1). An edit by the owner also removes it',
    tags,
    security,
    request: {
      params: z.object({ id: z.uuid(), qualificationId: z.uuid() }),
      headers: actionReason,
      body: json(CheckQualification),
    },
    responses: {
      200: ok('The qualification now', qualification),
      ...write,
      403: error('STAFF_ROLE_REQUIRED, CSRF_REJECTED or SELF_ACTION_NOT_ALLOWED'),
      404: error('No such professional, or not one of their qualifications'),
      409: error('INVALID_STATE: already so, or changed since `if_updated_at`'),
    },
  });
  registry.registerPath({
    method: 'post',
    path: '/admin/professionals/{id}/verification-status',
    operationId: 'setAdminProfessionalVerification',
    summary:
      'Revoke (reason code) or reinstate verification (C2 both ways). Never reinstated by the person who revoked',
    tags,
    security,
    request: { params, headers: actionReason, body: json(ProfessionalVerificationAction) },
    responses: {
      200: ok('The standing now', standing),
      ...write,
      403: error('STAFF_ROLE_REQUIRED, CSRF_REJECTED or SELF_ACTION_NOT_ALLOWED'),
      409: error('INVALID_STATE: not verified, or not revoked'),
    },
  });
}
