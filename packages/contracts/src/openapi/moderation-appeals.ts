import type { OpenAPIRegistry, ResponseConfig } from '@asteasolutions/zod-to-openapi';
import {
  AdminAppealCase,
  AdminAppealDecision,
  AdminAppealDecisionResult,
  AdminAppealList,
  AppealRequested,
  MemberRemovalList,
  MemberRightsCaseList,
  ModerationCaseList,
  ModerationCasesQuery,
  RequestAppeal,
} from '../moderation-appeals';
import { z } from '../zod';

interface Helpers {
  error: (description: string) => ResponseConfig;
  requestIdHeader: Record<string, { schema: { type: 'string' }; description: string }>;
}

/** PT-10 part 3: every route answers 404 while `features.mvx_moderation_appeals` is off. */
export function registerModerationAppeals(
  registry: OpenAPIRegistry,
  { error, requestIdHeader }: Helpers,
) {
  const mine = registry.register('MemberRemovalList', MemberRemovalList);
  const requested = registry.register('AppealRequested', AppealRequested);
  const appeals = registry.register('AdminAppealList', AdminAppealList);
  const appealCase = registry.register('AdminAppealCase', AdminAppealCase);
  const decided = registry.register('AdminAppealDecisionResult', AdminAppealDecisionResult);
  const cases = registry.register('ModerationCaseList', ModerationCaseList);

  const session = [{ session: [] }];
  const staff = [{ staffSession: [] }];
  const json = (schema: z.ZodType) => ({ content: { 'application/json': { schema } } });
  const ok = (description: string, schema: z.ZodType) => ({
    description,
    headers: requestIdHeader,
    ...json(schema),
  });
  const params = z.object({ id: z.uuid() });
  const common = {
    401: error('No staff session, or it ended'),
    403: error('STAFF_ROLE_REQUIRED or CSRF_REJECTED'),
    404: error('Switched off'),
    429: error('Rate limited'),
  };

  registry.registerPath({
    method: 'get',
    path: '/me/removals',
    operationId: 'listMyRemovals',
    summary: 'Decisions against my own content, with the state of my appeal (PT-10 FR-7)',
    tags: ['Safety'],
    security: session,
    responses: {
      200: ok('OK, newest first', mine),
      401: error('Signed out'),
      404: error('Switched off'),
    },
  });
  registry.registerPath({
    method: 'get',
    path: '/me/rights-cases',
    operationId: 'listMyRightsCases',
    summary: 'Open complaints about who owns my content, to answer once (PT-10 FR-6)',
    tags: ['Safety'],
    security: session,
    responses: {
      200: ok(
        'OK, those waiting for an answer first',
        registry.register('MemberRightsCaseList', MemberRightsCaseList),
      ),
      401: error('Signed out'),
      404: error('Switched off'),
    },
  });
  registry.registerPath({
    method: 'post',
    path: '/me/removals/{id}/appeal',
    operationId: 'appealMyRemoval',
    summary: 'Ask for a second look at one decision, once (PT-10 FR-7)',
    tags: ['Safety'],
    security: session,
    request: { params, body: json(RequestAppeal) },
    responses: {
      200: ok('Sent; a different staff member decides', requested),
      400: error('VALIDATION_FAILED'),
      401: error('Signed out'),
      404: error('Unknown, not a decision on your content, or switched off'),
      409: error('APPEAL_EXISTS, or APPEAL_NOT_POSSIBLE: it is already back'),
    },
  });
  registry.registerPath({
    method: 'get',
    path: '/admin/appeals',
    operationId: 'listAdminAppeals',
    summary: 'Appeals, open first, without the words of the member (PT-10 FR-7)',
    tags: ['Admin operations'],
    security: staff,
    responses: { 200: ok('OK', appeals), ...common },
  });
  registry.registerPath({
    method: 'get',
    path: '/admin/appeals/{id}',
    operationId: 'getAdminAppeal',
    summary: 'One appeal with the words of the member; access reason audited first',
    tags: ['Admin operations'],
    security: staff,
    request: { params, headers: z.object({ 'x-access-reason': z.string().min(1) }) },
    responses: {
      200: ok('OK', appealCase),
      ...common,
      400: error('VALIDATION_FAILED or REASON_REQUIRED'),
      404: error('No such appeal, or switched off'),
    },
  });
  registry.registerPath({
    method: 'post',
    path: '/admin/appeals/{id}/decision',
    operationId: 'decideAdminAppeal',
    summary: 'Uphold or overturn; never by the staff member who decided first (AC-5)',
    tags: ['Admin operations'],
    security: staff,
    request: {
      params,
      headers: z.object({ 'x-action-reason': z.string().min(1) }),
      body: json(AdminAppealDecision),
    },
    responses: {
      200: ok('Decided', decided),
      ...common,
      400: error('VALIDATION_FAILED or REASON_REQUIRED'),
      403: error('APPEAL_SAME_STAFF, STAFF_ROLE_REQUIRED or CSRF_REJECTED'),
      404: error('No such appeal, or switched off'),
      409: error(
        'APPEAL_DECIDED, APPEAL_ORIGINAL_STAFF_UNKNOWN, or APPEAL_RESTORE_UNAVAILABLE (details.reason)',
      ),
    },
  });
  registry.registerPath({
    method: 'get',
    path: '/admin/moderation-queue',
    operationId: 'listModerationQueue',
    summary: 'Open reports and removal requests in one list, nearest clock first (PT-10 FR-7)',
    tags: ['Admin operations'],
    security: staff,
    request: { query: ModerationCasesQuery },
    responses: {
      200: ok('OK', cases),
      ...common,
      400: error('VALIDATION_FAILED or INVALID_CURSOR'),
    },
  });
}
