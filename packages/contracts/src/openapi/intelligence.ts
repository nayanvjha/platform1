import type { OpenAPIRegistry, ResponseConfig } from '@asteasolutions/zod-to-openapi';
import { ProposalAnswerBody, ProposalDesk, ProposalMake, ProposalView } from '../proposal';
import {
  CostChange,
  CostRatePut,
  CostSheetQuery,
  CostSheetRead,
  CostSwapMake,
  CostTry,
  CostTryBody,
} from '../cost-sheet';
import {
  IntelligenceProjectList,
  IntelligenceProjectPut,
  IntelligenceProjectQuery,
  IntelligenceProjectRead,
  IntelligenceProjectSaved,
  IntelligenceRates,
  IntelligenceRatesPut,
} from '../intelligence';
import { FirmToday } from '../firm-today';
import { z } from '../zod';

interface Helpers {
  error: (description: string) => ResponseConfig;
  requestIdHeader: Record<string, { schema: { type: 'string' }; description: string }>;
}

/** Tatva Intelligence projects and the rate book, kept by a firm. */
export function registerIntelligence(
  registry: OpenAPIRegistry,
  { error, requestIdHeader }: Helpers,
) {
  const json = (schema: z.ZodType) => ({ content: { 'application/json': { schema } } });
  const base = '/firms/{firmId}/intelligence';
  const route = (
    method: 'get' | 'put' | 'post' | 'delete',
    path: string,
    operationId: string,
    summary: string,
    out?: z.ZodType,
    body?: z.ZodType,
    query?: typeof IntelligenceProjectQuery | typeof CostSheetQuery,
  ) =>
    registry.registerPath({
      method,
      path: `${base}${path}`,
      operationId,
      summary,
      tags: ['Firms'],
      security: [{ session: [] }],
      request: {
        params: z.object({
          firmId: z.uuid(),
          ...(path.includes('projectId') ? { projectId: z.uuid() } : {}),
        }),
        ...(query ? { query } : {}),
        ...(body ? { body: { required: true, ...json(body) } } : {}),
      },
      responses: {
        [out ? 200 : 204]: {
          description: out ? 'As stored' : 'Deleted',
          headers: requestIdHeader,
          ...(out ? json(out) : {}),
        },
        ...(body
          ? {
              400: error('VALIDATION_FAILED (a version was changed, left out or wrongly priced)'),
              409: error('DESIGN_VERSION_CONFLICT (someone else saved it first), PROJECT_STATE'),
              413: error('PAYLOAD_TOO_LARGE'),
            }
          : {}),
        401: error('UNAUTHENTICATED'),
        403: error('FORBIDDEN (a role that sees no prices, or may not write them)'),
        404: error(
          'NOT_FOUND (lab_firms is off, not staff of this firm, or no such project; for a job also lab_client_rooms)',
        ),
        ...(method === 'get' ? {} : { 429: error('RATE_LIMITED') }),
      },
    });
  route('get', '/projects', 'listIntelligenceProjects', "The firm's projects, newest first", IntelligenceProjectList, undefined, IntelligenceProjectQuery); // prettier-ignore
  route('get', '/projects/{projectId}', 'openIntelligenceProject', 'One project with every version', IntelligenceProjectRead); // prettier-ignore
  route('put', '/projects/{projectId}', 'saveIntelligenceProject', 'Save a project; kept versions never change and new ones are priced again', IntelligenceProjectSaved, IntelligenceProjectPut); // prettier-ignore
  route('delete', '/projects/{projectId}', 'deleteIntelligenceProject', 'Delete a project and its versions'); // prettier-ignore
  // Also 404 while lab_cost_sheet is off.
  route('get', '/projects/{projectId}/cost', 'getCostSheet', 'What one version costs, line by line; an earlier version keeps the rates it had', CostSheetRead, undefined, CostSheetQuery); // prettier-ignore
  route('get', '/projects/{projectId}/cost/change', 'getCostChange', 'What the change that waits for an answer would cost at the firm\'s rates; nothing is kept', CostChange); // prettier-ignore
  route('put', '/projects/{projectId}/cost/rate', 'setCostRate', 'Set or take away the firm\'s rate for one item, for this project or for all its work', CostSheetRead, CostRatePut); // prettier-ignore
  route('post', '/projects/{projectId}/cost/try', 'tryCostSwap', 'What another board or finish would do to the price; nothing is kept', CostTry, CostTryBody); // prettier-ignore
  route('post', '/projects/{projectId}/cost/swap', 'makeCostSwap', 'Make that swap as a new version, if it still costs what was shown', CostSheetRead, CostSwapMake); // prettier-ignore
  // Also 404 while lab_proposal is off.
  route('get', '/projects/{projectId}/proposal', 'getProposalDesk', 'The design as its client would read it, what stands in the way, and every proposal made of it', ProposalDesk); // prettier-ignore
  route('post', '/projects/{projectId}/proposal', 'makeProposal', 'Make a final version of the quote from this design version; nothing is sent', ProposalDesk, ProposalMake); // prettier-ignore
  // Also 404 while lab_firm_today is off.
  route('get', '/today', 'getFirmToday', 'The client rooms that wait on this person, each with one action', FirmToday); // prettier-ignore
  for (const [method, path, operationId, summary, body] of [
    [
      'get',
      '/quote-links/{token}/proposal',
      'openProposal',
      'A proposal from its private link',
      undefined,
    ],
    [
      'post',
      '/quote-links/{token}/answer',
      'answerProposal',
      'Say yes to exactly this version, or ask for a change',
      ProposalAnswerBody,
    ],
  ] as const)
    // prettier-ignore
    registry.registerPath({
      method,
      path,
      operationId,
      summary,
      tags: ['Firms'],
      security: [],
      request: {
        params: z.object({ token: z.string() }),
        ...(body ? { body: { required: true, ...json(body) } } : {}),
      },
      responses: {
        200: { description: 'As it stands now', headers: requestIdHeader, ...json(ProposalView) },
        ...(body
          ? { 400: error('VALIDATION_FAILED'), 409: error('PROJECT_STATE (changed, expired, replaced)') } // prettier-ignore
          : {}),
        404: error('NOT_FOUND (lab_proposal is off, the link has ended, or it is no proposal)'),
        429: error('RATE_LIMITED'),
      },
    });
  route('get', '/rates', 'getIntelligenceRates', "The firm's own rate book", IntelligenceRates);
  route('put', '/rates', 'putIntelligenceRates', 'Set or take away the rate book; projects keep the rates they were made with', IntelligenceRates, IntelligenceRatesPut); // prettier-ignore
}
