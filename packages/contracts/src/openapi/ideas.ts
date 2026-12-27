import type { OpenAPIRegistry, ResponseConfig } from '@asteasolutions/zod-to-openapi';
import {
  IdeaDetail,
  IdeaList,
  IdeasQuery,
  IdeasSearchBody,
  IdeasSearchCountsBody,
  IdeasSearchResult,
  RelatedIdeas,
  StyleList,
  SearchCounts,
} from '../ideas';
import { InspirationBands, RecentIdeas, TrendingIdeas } from '../inspiration';
import { PortfolioIdeasTags } from '../portfolio';
import { SearchParseBody, SearchParseResult } from '../search-parse';
import { CityList } from '../taxonomy';
import { z } from '../zod';

interface Helpers {
  error: (description: string) => ResponseConfig;
  requestIdHeader: Record<string, { schema: { type: 'string' }; description: string }>;
}

/**
 * MB-4 Ideas (Batch A18 feed and detail, 21/08 C.1). Guests and members read the feed; every route
 * answers 404 while `features.canvas` is off. An ineligible or unknown idea is 404, never 403.
 */
export function registerIdeas(registry: OpenAPIRegistry, { error, requestIdHeader }: Helpers) {
  const list = registry.register('IdeaList', IdeaList);
  const detail = registry.register('IdeaDetail', IdeaDetail);
  const styles = registry.register('StyleList', StyleList);
  const cities = registry.register('CityList', CityList);
  const tagsState = registry.register('PortfolioIdeasTags', PortfolioIdeasTags);
  const searchResult = registry.register('IdeasSearchResult', IdeasSearchResult);
  const related = registry.register('RelatedIdeas', RelatedIdeas);
  const parsed = registry.register('SearchParseResult', SearchParseResult);
  const json = (schema: z.ZodType) => ({ content: { 'application/json': { schema } } });
  const ok = (description: string, schema: z.ZodType) => ({
    description,
    headers: requestIdHeader,
    ...json(schema),
  });
  const optional: Record<string, string[]>[] = [{}, { session: [] }];

  registry.registerPath({
    method: 'get',
    path: '/ideas',
    operationId: 'listIdeas',
    summary: 'Ideas feed in the published order (C-01): main photo first, newest work first',
    tags: ['Ideas'],
    security: optional,
    request: { query: IdeasQuery },
    responses: {
      200: ok('A page of ideas', list),
      400: error('INVALID_CURSOR, VALIDATION_FAILED'),
      404: error('Ideas off'),
      429: error('RATE_LIMITED (guest 60 per minute per IP, member 300)'),
    },
  });

  registry.registerPath({
    method: 'get',
    path: '/ideas/{id}',
    operationId: 'getIdea',
    summary: 'One idea with its colours and place in the project (C-02)',
    tags: ['Ideas'],
    security: optional,
    request: { params: z.object({ id: z.uuid() }) },
    responses: {
      200: ok('The idea', detail),
      404: error('IDEA_NOT_FOUND (ineligible, unknown or Ideas off)'),
      429: error('RATE_LIMITED'),
    },
  });

  registry.registerPath({
    method: 'post',
    path: '/ideas/search',
    operationId: 'searchIdeas',
    summary: 'Search Ideas (C-03): recognised words become chips, the rest is matched by trigrams',
    tags: ['Ideas'],
    security: optional,
    request: { body: json(IdeasSearchBody) },
    responses: {
      200: ok('A page of matching ideas with what the search understood', searchResult),
      400: error('VALIDATION_FAILED (text length, digits_not_allowed), INVALID_CURSOR'),
      404: error('Ideas off'),
      429: error('RATE_LIMITED (guest 60 per minute per IP, member 300)'),
      503: error('SERVICE_UNAVAILABLE (statement timeout)'),
    },
  });

  registry.registerPath({
    method: 'post',
    path: '/ideas/search/counts',
    operationId: 'countIdeasSearches',
    summary:
      'PT-06: how many ideas each looser search would find, for "Remove Pune to see 24 more"; nothing is stored',
    tags: ['Ideas'],
    security: optional,
    request: { body: json(IdeasSearchCountsBody) },
    responses: {
      200: ok('One count per search, in order', registry.register('SearchCounts', SearchCounts)),
      400: error('VALIDATION_FAILED (as the search itself; a cursor or a limit)'),
      404: error('Ideas off, or mvx_search_v2 off'),
      429: error('RATE_LIMITED (shares the Ideas search allowance)'),
      503: error('SERVICE_UNAVAILABLE (statement timeout)'),
    },
  });

  registry.registerPath({
    method: 'post',
    path: '/search/parse',
    operationId: 'parseSearch',
    summary:
      'SMC-10: one sentence into filters the person can remove; nothing is searched or stored',
    tags: ['Ideas'],
    security: optional,
    request: { body: json(SearchParseBody) },
    responses: {
      200: ok('The filters, what was not understood, and how it was read', parsed),
      400: error('VALIDATION_FAILED (text length, digits_not_allowed)'),
      404: error('features.smc_nl_search off, or the surface itself is off'),
      429: error('RATE_LIMITED (guest 60 per minute per IP, member 30)'),
    },
  });

  registry.registerPath({
    method: 'get',
    path: '/ideas/{id}/related',
    operationId: 'getRelatedIdeas',
    summary: 'Related ideas for C-02: same room, then shared styles, then trade, then area',
    tags: ['Ideas'],
    security: optional,
    request: { params: z.object({ id: z.uuid() }) },
    responses: {
      200: ok('Up to 8 related ideas (empty when the rail is switched off)', related),
      404: error('IDEA_NOT_FOUND (ineligible, unknown or Ideas off)'),
      429: error('RATE_LIMITED'),
      503: error('SERVICE_UNAVAILABLE (statement timeout)'),
    },
  });

  // EC-007 inspiration engine.
  const recent = registry.register('RecentIdeas', RecentIdeas);
  const trending = registry.register('TrendingIdeas', TrendingIdeas);
  const bands = registry.register('InspirationBands', InspirationBands);
  const member = [{ session: [] }];
  registry.registerPath({
    method: 'get',
    path: '/ideas/recently-viewed',
    operationId: 'getRecentlyViewedIdeas',
    summary: "The member's own recently viewed Ideas, newest first (EC-007)",
    tags: ['Ideas'],
    security: member,
    responses: {
      200: ok('Up to 20, only Ideas still visible to the member', recent),
      401: error('Signed out'),
      404: error('NOT_FOUND (Ideas off)'),
      429: error('RATE_LIMITED'),
    },
  });
  registry.registerPath({
    method: 'delete',
    path: '/ideas/recently-viewed',
    operationId: 'clearRecentlyViewedIdeas',
    summary: "Clears the member's own recently viewed Ideas (EC-007)",
    tags: ['Ideas'],
    security: member,
    responses: {
      204: { description: 'Cleared', headers: requestIdHeader },
      401: error('Signed out'),
      429: error('RATE_LIMITED'),
    },
  });
  registry.registerPath({
    method: 'get',
    path: '/ideas/trending',
    operationId: 'getTrendingIdeas',
    summary:
      'Ideas the most different people saved or opened in the window; empty below the floor (EC-007)',
    tags: ['Ideas'],
    security: optional,
    responses: {
      200: ok('Trending Ideas, no counts', trending),
      404: error('NOT_FOUND (Ideas off)'),
      429: error('RATE_LIMITED'),
    },
  });
  registry.registerPath({
    method: 'get',
    path: '/professionals/me/portfolio-projects/{id}/inspiration-tags',
    operationId: 'getPortfolioInspirationTags',
    summary: "A project's home type, budget and room size tags; null where untagged (EC-007)",
    tags: ['Portfolio'],
    security: member,
    request: { params: z.object({ id: z.uuid() }) },
    responses: {
      200: ok('The three tags', bands),
      401: error('Signed out'),
      404: error('NOT_FOUND'),
    },
  });

  registry.registerPath({
    method: 'get',
    path: '/taxonomy/cities',
    operationId: 'getTaxonomyCities',
    summary: 'Cities with Ideas on show, most first (empty while the city filter is off)',
    tags: ['Taxonomy'],
    security: [],
    responses: { 200: ok('OK', cities), 429: error('Rate limited (L-30)') },
  });

  registry.registerPath({
    method: 'get',
    path: '/taxonomy/styles',
    operationId: 'getTaxonomyStyles',
    summary: 'Active interior styles (empty while every style is draft)',
    tags: ['Taxonomy'],
    security: [],
    responses: { 200: ok('OK', styles), 429: error('Rate limited (L-30)') },
  });

  registry.registerPath({
    method: 'get',
    path: '/professionals/me/portfolio-projects/{id}/ideas-tags',
    operationId: 'getPortfolioIdeasTags',
    summary: "The owner's Ideas tagging state for a project (P-14)",
    tags: ['Portfolio'],
    security: [{ session: [] }],
    request: { params: z.object({ id: z.uuid() }) },
    responses: {
      200: ok('OK', tagsState),
      401: error('Signed out'),
      403: error('ROLE_REQUIRED'),
      404: error("NOT_FOUND (not the caller's project)"),
    },
  });
}
