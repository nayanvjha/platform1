import type { OpenAPIRegistry, ResponseConfig } from '@asteasolutions/zod-to-openapi';
import {
  PortfolioConsentDecision,
  PortfolioConsentDetail,
  PortfolioConsentList,
  PortfolioConsentOwn,
  PortfolioConsentOwnList,
  PortfolioConsentWaitingList,
  PortfolioConsentRequestInput,
} from '../portfolio-consent';
import { z } from '../zod';

interface Helpers {
  error: (description: string) => ResponseConfig;
  requestIdHeader: Record<string, { schema: { type: 'string' }; description: string }>;
}

/**
 * P2.6 design parity (screens 092 and 093): portfolio consent. The professional asks on one of
 * their portfolio projects; the homeowner reads and answers under `/me`. Every route answers 404
 * while `features.portfolio_consent` is off (a legal gate, off everywhere).
 */
export function registerPortfolioConsent(
  registry: OpenAPIRegistry,
  { error, requestIdHeader }: Helpers,
) {
  const security = [{ session: [] }];
  const tags = ['Portfolio consent'];
  const json = (schema: z.ZodType) => ({ content: { 'application/json': { schema } } });
  const ok = (description: string, schema: z.ZodType) => ({
    description,
    headers: requestIdHeader,
    ...json(schema),
  });
  const own = registry.register('PortfolioConsentOwn', PortfolioConsentOwn);
  const ownList = registry.register('PortfolioConsentOwnList', PortfolioConsentOwnList);
  const list = registry.register('PortfolioConsentList', PortfolioConsentList);
  const detail = registry.register('PortfolioConsentDetail', PortfolioConsentDetail);
  const waiting = registry.register('PortfolioConsentWaitingList', PortfolioConsentWaitingList);
  const off = 'Not found, not yours, or features.portfolio_consent is off';

  registry.registerPath({
    method: 'get',
    path: '/professionals/me/portfolio-projects/{id}/consent-requests',
    operationId: 'listPortfolioConsentRequests',
    summary: 'The consent requests on one of my portfolio projects, newest first (P2.6)',
    tags,
    security,
    request: { params: z.object({ id: z.uuid() }) },
    responses: { 200: ok('OK', ownList), 401: error('Signed out'), 404: error(off) },
  });

  registry.registerPath({
    method: 'get',
    path: '/professionals/me/portfolio-consents',
    operationId: 'listWaitingPortfolioConsents',
    summary: 'My portfolio projects waiting for the client to answer, newest first (HZ-04)',
    tags,
    security,
    responses: {
      200: ok('OK', waiting),
      401: error('Signed out'),
      403: error('ROLE_REQUIRED'),
    },
  });

  registry.registerPath({
    method: 'post',
    path: '/professionals/me/portfolio-projects/{id}/consent-requests',
    operationId: 'requestPortfolioConsent',
    summary: 'Ask the homeowner of one of my jobs to agree to this portfolio project (P2.6)',
    tags,
    security,
    request: {
      params: z.object({ id: z.uuid() }),
      body: json(PortfolioConsentRequestInput),
    },
    responses: {
      201: ok('Asked; the homeowner gets an in-app notice', own),
      400: error('VALIDATION_FAILED'),
      401: error('Signed out'),
      403: error('ROLE_REQUIRED, ACCOUNT_SUSPENDED or DELETION_PENDING'),
      404: error(`${off}; or the job is not one of mine`),
      409: error(
        'INVALID_STATE: already asked or agreed, no ready photo, job not started, or blocked',
      ),
    },
  });

  registry.registerPath({
    method: 'post',
    path: '/professionals/me/portfolio-projects/{id}/consent-requests/{requestId}/cancel',
    operationId: 'cancelPortfolioConsentRequest',
    summary: 'Take back an unanswered request (P2.6)',
    tags,
    security,
    request: { params: z.object({ id: z.uuid(), requestId: z.uuid() }) },
    responses: {
      200: ok('Cancelled', own),
      401: error('Signed out'),
      404: error(off),
      409: error('INVALID_STATE: already answered'),
    },
  });

  registry.registerPath({
    method: 'get',
    path: '/me/portfolio-consents',
    operationId: 'listMyPortfolioConsents',
    summary: 'Portfolio requests professionals sent me, newest first (P2.6)',
    tags,
    security,
    responses: { 200: ok('OK', list), 401: error('Signed out'), 404: error(off) },
  });

  registry.registerPath({
    method: 'get',
    path: '/me/portfolio-consents/{id}',
    operationId: 'getMyPortfolioConsent',
    summary: 'One portfolio request: the photos, the words and the agreement (screens 092, 093)',
    tags,
    security,
    request: { params: z.object({ id: z.uuid() }) },
    responses: { 200: ok('OK', detail), 401: error('Signed out'), 404: error(off) },
  });

  registry.registerPath({
    method: 'post',
    path: '/me/portfolio-consents/{id}/decision',
    operationId: 'decideMyPortfolioConsent',
    summary: 'Agree, decline, or withdraw an earlier agreement, which hides the project (P2.6)',
    tags,
    security,
    request: { params: z.object({ id: z.uuid() }), body: json(PortfolioConsentDecision) },
    responses: {
      200: ok('The request after the decision', detail),
      400: error('VALIDATION_FAILED'),
      401: error('Signed out'),
      403: error('ACCOUNT_SUSPENDED or DELETION_PENDING'),
      404: error(off),
      409: error('INVALID_STATE: wording_changed, content_changed or not allowed in this state'),
    },
  });
}
