import type { OpenAPIRegistry, ResponseConfig } from '@asteasolutions/zod-to-openapi';
import {
  EditPublishedBoard,
  Publication,
  PublicationList,
  PublicationsQuery,
  PublicPublication,
  PublishedConceptList,
  PublishedConceptsQuery,
  PublishRequest,
} from '../publications';
import { z } from '../zod';

interface Helpers {
  error: (description: string) => ResponseConfig;
  requestIdHeader: Record<string, { schema: { type: 'string' }; description: string }>;
}

/**
 * PT-08 publishing. Member routes need a session and answer 404 while `mvx_publish_v2` or
 * `mvx_member_publish` is off. The public read needs no sign-in and answers one 404 for every
 * page that is private, held, withdrawn, unknown or switched off.
 */
export function registerPublications(
  registry: OpenAPIRegistry,
  { error, requestIdHeader }: Helpers,
) {
  const publication = registry.register('Publication', Publication);
  const list = registry.register('PublicationList', PublicationList);
  const publicPage = registry.register('PublicPublication', PublicPublication);
  const concepts = registry.register('PublishedConceptList', PublishedConceptList);
  const tags = ['Publications'];
  const session = [{ session: [] }];
  const json = (schema: z.ZodType) => ({ content: { 'application/json': { schema } } });
  const ok = (description: string, schema: z.ZodType) => ({
    description,
    headers: requestIdHeader,
    ...json(schema),
  });
  const params = z.object({ id: z.uuid() });
  const common = {
    401: error('Signed out'),
    404: error("Publishing off, or not the caller's publication"),
    429: error('RATE_LIMITED'),
  };

  registry.registerPath({
    method: 'post',
    path: '/publications',
    operationId: 'publishBoard',
    summary:
      "PT-08: publish the ticked items of the caller's board, or one of their own Tatva AI pictures; the same Idempotency-Key answers the same publication",
    tags,
    security: session,
    request: { headers: z.object({ 'idempotency-key': z.uuid() }), body: json(PublishRequest) },
    responses: {
      201: ok(
        'Published; a replay of the same Idempotency-Key answers the same publication with Idempotent-Replayed: true',
        publication,
      ),
      400: error('VALIDATION_FAILED'),
      422: error('CANNOT_PUBLISH (details.items lists each refused item and why)'),
      ...common,
    },
  });
  registry.registerPath({
    method: 'get',
    path: '/publications',
    operationId: 'listPublications',
    summary:
      "PT-08: the caller's publications, newest first; boards unless `kind` asks for concepts",
    tags,
    security: session,
    request: { query: PublicationsQuery },
    responses: { 200: ok('Publications', list), ...common },
  });
  registry.registerPath({
    method: 'get',
    path: '/publications/concepts',
    operationId: 'listPublishedConcepts',
    summary:
      'PT-08 FR-5: concepts members published, newest first, for the "Made with Tatva AI" collection only (no sign-in needed)',
    tags,
    request: { query: PublishedConceptsQuery },
    responses: {
      200: ok('A page of concepts', concepts),
      400: error('VALIDATION_FAILED or INVALID_CURSOR'),
      404: error('Publishing off'),
      429: error('RATE_LIMITED'),
    },
  });
  registry.registerPath({
    method: 'get',
    path: '/publications/{id}',
    operationId: 'getPublication',
    summary: "PT-08: one of the caller's publications",
    tags,
    security: session,
    request: { params },
    responses: { 200: ok('The publication', publication), ...common },
  });
  registry.registerPath({
    method: 'put',
    path: '/publications/{id}/items',
    operationId: 'editPublishedBoard',
    summary:
      'PT-08 FR-8: change what a published board shows; the link stays the same, every item is ticked again and the edit is a new proof',
    tags,
    security: session,
    request: {
      params,
      headers: z.object({ 'idempotency-key': z.uuid() }),
      body: json(EditPublishedBoard),
    },
    responses: {
      200: ok(
        'The page as it now stands; a replay of the same Idempotency-Key answers with Idempotent-Replayed: true',
        publication,
      ),
      400: error('VALIDATION_FAILED'),
      422: error(
        'CANNOT_PUBLISH (details.items lists each refused item; details.reason not_live, not_a_board or under_review)',
      ),
      ...common,
    },
  });
  registry.registerPath({
    method: 'post',
    path: '/publications/{id}/withdraw',
    operationId: 'withdrawPublication',
    summary: 'PT-08: hide the page everywhere; the proof stays',
    tags,
    security: session,
    request: { params },
    responses: { 200: ok('Withdrawn', publication), ...common },
  });
  registry.registerPath({
    method: 'get',
    path: '/publications/{id}/public',
    operationId: 'readPublicPublication',
    summary:
      'PT-08: the public page for a published item (no sign-in); one 404 for every other case',
    tags,
    responses: { 200: ok('The public page', publicPage), 404: error('Private or expired') },
  });
}
