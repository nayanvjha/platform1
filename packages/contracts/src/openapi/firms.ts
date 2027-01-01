import type { OpenAPIRegistry, ResponseConfig } from '@asteasolutions/zod-to-openapi';
import {
  Firm,
  FirmApprovalCreate,
  FirmClient,
  FirmClientList,
  FirmClientPut,
  FirmAccessHistory,
  FirmCreate,
  FirmDataExport,
  FirmDeletionCreate,
  FirmDeletionPreview,
  FirmDeletionReport,
  FirmDetails,
  FirmFilled,
  FirmFillFromPlan,
  FirmFinalise,
  FirmJob,
  FirmJobClose,
  FirmJobCreate,
  FirmJobList,
  FirmJobPatch,
  FirmJobPlanCreate,
  FirmJobPlanMade,
  FirmList,
  FirmMember,
  FirmMemberInvite,
  FirmMemberList,
  FirmMemberPatch,
  FirmPermissionPurpose,
  FirmPermissionPut,
  FirmPrivacy,
} from '../firms';
import {
  FirmQuoteRates,
  FirmRateBook,
  FirmRateBookCreate,
  FirmRateBookList,
  FirmRateExport,
  FirmRepriced,
  RateFileCheck,
  RateFileCheckBody,
} from '../firm-rates';
import { QuoteDraft } from '../quote-draft';
import {
  AddLibraryItemsBody,
  EstimateExport,
  FeeOptionsPut,
  PricedDraftBody,
  QuoteDocument,
  QuoteShareCreate,
  QuoteShareCreated,
  QuoteShareList,
  RateLibrary,
} from '../quotation-studio';
import {
  FirmActualCreate,
  FirmActuals,
  FirmActualsQuery,
  QuoteCheckCreate,
  QuoteCheckList,
} from '../firm-actuals';
import {
  FirmTiming,
  FirmTimingExport,
  FirmTimingList,
  FirmTimingStart,
  FirmTimingTaps,
} from '../firm-timing';
import { FirmClientFileCreate, FirmFile, FirmFileExport } from '../firm-files';
import {
  FirmSite,
  FirmSiteQuery,
  SiteAnswerPut,
  SitePhotoCreate,
  SiteQuestionCreate,
  SiteStagePut,
} from '../firm-site';
import { QuoteScope } from '../quote-scope';
import { z } from '../zod';

interface Helpers {
  error: (description: string) => ResponseConfig;
  requestIdHeader: Record<string, { schema: { type: 'string' }; description: string }>;
}

/** A firm, its staff, its private clients and jobs for clients who are not on Tatva. */
export function registerFirms(registry: OpenAPIRegistry, { error, requestIdHeader }: Helpers) {
  const json = (schema: z.ZodType) => ({ content: { 'application/json': { schema } } });
  const id = z.uuid();
  type Method = 'get' | 'post' | 'put' | 'patch' | 'delete';
  const route = (
    method: Method,
    path: string,
    operationId: string,
    summary: string,
    out: { status?: number; schema?: z.ZodType },
    more: { body?: z.ZodType; query?: z.ZodObject; state?: string } = {},
  ) => {
    const names = [...path.matchAll(/\{(\w+)\}/g)].map((m) => m[1]!);
    const params = z.object(
      Object.fromEntries(
        names.map((n) => [
          n,
          n === 'version'
            ? z.coerce.number().int().min(1)
            : n === 'purpose'
              ? FirmPermissionPurpose
              : id,
        ]),
      ),
    );
    registry.registerPath({
      method,
      path,
      operationId,
      summary,
      tags: ['Firms'],
      security: [{ session: [] }],
      request: {
        ...(names.length > 0 ? { params } : {}),
        ...(more.query ? { query: more.query } : {}),
        ...(more.body ? { body: { required: true, ...json(more.body) } } : {}),
      },
      responses: {
        [out.status ?? 200]: {
          description: out.schema ? 'As stored' : 'Done',
          headers: requestIdHeader,
          ...(out.schema ? json(out.schema) : {}),
        },
        ...(more.body ? { 400: error('VALIDATION_FAILED, BLOCKED_TEXT') } : {}),
        401: error('UNAUTHENTICATED'),
        403: error('FORBIDDEN (staff of this firm whose role does not allow it)'),
        404: error('NOT_FOUND (lab_firms is off, or not active staff of this firm)'),
        ...(more.state ? { 409: error(`PROJECT_STATE (${more.state})`) } : {}),
        ...(operationId === 'finaliseFirmQuote' ? { 422: error('ESTIMATE_INCOMPLETE') } : {}),
        ...(method === 'get' ? {} : { 429: error('RATE_LIMITED') }),
      },
    });
  };
  const firm = '/firms/{firmId}';
  const job = `${firm}/jobs/{jobId}`;
  const draft = `${job}/estimates/draft`;
  const ver = `${job}/estimates/{version}`;
  const made = (schema: z.ZodType) => ({ status: 201, schema });
  const open = 'the job is done or dropped';

  route('get', '/firms', 'listFirms', "The person's firms and open invitations", {
    schema: FirmList,
  });
  route('post', '/firms', 'createFirm', 'Start a firm as its owner', made(Firm), {
    body: FirmCreate,
    state: 'too_many_firms',
  });
  for (const answer of ['accept', 'decline'] as const)
    route(
      'post',
      `/firm-invites/{memberId}/${answer}`,
      `${answer}FirmInvite`,
      `The invited person's own answer: ${answer}`,
      { schema: FirmList },
    );
  route('get', firm, 'getFirm', 'A firm; its business details only for roles that see prices', {
    schema: Firm,
  });
  route(
    'put',
    `${firm}/details`,
    'putFirmDetails',
    "The details printed on the firm's quotes",
    { schema: Firm },
    { body: FirmDetails },
  );
  route(
    'get',
    `${firm}/rate-library`,
    'getFirmRateLibrary',
    'The rates of the professional the firm is linked to, read only',
    { schema: RateLibrary },
  );
  route('get', `${firm}/members`, 'listFirmMembers', 'Staff', { schema: FirmMemberList });
  route(
    'post',
    `${firm}/members`,
    'inviteFirmMember',
    'Invite a phone number. No message is sent',
    made(FirmMember),
    { body: FirmMemberInvite },
  );
  route(
    'patch',
    `${firm}/members/{memberId}`,
    'setFirmMemberRole',
    "Change a person's role",
    { schema: FirmMember },
    { body: FirmMemberPatch, state: 'last_owner' },
  );
  route(
    'delete',
    `${firm}/members/{memberId}`,
    'endFirmMember',
    "Leave, or take a person out. The firm's work stays",
    { status: 204 },
    { state: 'last_owner' },
  );
  route(
    'get',
    `${firm}/clients`,
    'listFirmClients',
    'Private clients; contact and note only for roles that may see them',
    { schema: FirmClientList },
  );
  route('post', `${firm}/clients`, 'createFirmClient', 'Add a private client', made(FirmClient), {
    body: FirmClientPut,
  });
  route(
    'put',
    `${firm}/clients/{clientId}`,
    'putFirmClient',
    'Change a private client',
    { schema: FirmClient },
    { body: FirmClientPut },
  );
  route(
    'delete',
    `${firm}/clients/{clientId}`,
    'removeFirmClient',
    'Erase a private client; its jobs keep "Removed client"',
    { status: 204 },
  );
  route('get', `${firm}/jobs`, 'listFirmJobs', 'Jobs for outside clients, newest first', {
    schema: FirmJobList,
  });
  route(
    'post',
    `${firm}/jobs`,
    'createFirmJob',
    'Start a job for an outside client. Nobody is told',
    made(FirmJob),
    { body: FirmJobCreate },
  );
  route('get', job, 'getFirmJob', 'One outside job; its quotes only for roles that see prices', {
    schema: FirmJob,
  });
  route(
    'patch',
    job,
    'renameFirmJob',
    'Rename an outside job',
    { schema: FirmJob },
    { body: FirmJobPatch, state: open },
  );
  route(
    'post',
    `${job}/close`,
    'closeFirmJob',
    'Mark the job done or dropped',
    { schema: FirmJob },
    { body: FirmJobClose, state: `not_approved, or ${open}` },
  );
  route(
    'post',
    `${job}/plans`,
    'addFirmJobPlan',
    "A new plan for the job, or a copy of the person's own plan",
    made(FirmJobPlanMade),
    { body: FirmJobPlanCreate, state: open },
  );
  route('get', `${draft}/priced`, 'getFirmQuoteDraft', 'What the quote builder opens with', {
    schema: QuoteDraft,
  });
  route(
    'put',
    `${draft}/priced`,
    'putFirmQuoteDraft',
    'Save the whole draft; the server works out every figure',
    { schema: QuoteDocument },
    { body: PricedDraftBody, state: open },
  );
  route(
    'post',
    `${draft}/add-library-items`,
    'addFirmQuoteLibraryItems',
    'Add lines from the rate library',
    { schema: QuoteDocument },
    { body: AddLibraryItemsBody, state: open },
  );
  route(
    'put',
    `${draft}/fee-options`,
    'putFirmQuoteFees',
    'The fee choices offered with the quote',
    { schema: QuoteDocument },
    { body: FeeOptionsPut, state: open },
  );
  route(
    'post',
    `${draft}/fill-from-plan`,
    'fillFirmQuoteFromPlan',
    "Take the quantities of the job's plan into the draft, with no rate on new lines",
    { schema: FirmFilled },
    { body: FirmFillFromPlan, state: `other_plan, or ${open}` },
  );
  route(
    'post',
    `${draft}/finalise`,
    'finaliseFirmQuote',
    'Number and freeze the draft. Nothing is sent to anyone',
    { schema: QuoteDocument },
    { body: FirmFinalise, state: 'no_draft, not_priced, pricing, business_details_changed' },
  );
  route('get', `${ver}/document`, 'getFirmQuoteDocument', 'One version as the client reads it', {
    schema: QuoteDocument,
  });
  route(
    'post',
    `${ver}/exports`,
    'createFirmQuotePdf',
    'Make the PDF of a final version',
    { status: 202, schema: EstimateExport },
    { state: 'not_sent' },
  );
  route('get', `${ver}/exports/{exportId}`, 'getFirmQuotePdf', 'The PDF and its short link', {
    schema: EstimateExport,
  });
  // 404 while lab_firm_exports is off. An internal file needs a role that may write prices.
  route(
    'get',
    `${ver}/client-copy`,
    'getFirmClientCopy',
    'What the client files of a version say',
    {
      schema: FirmFile,
    },
  );
  route(
    'post',
    `${ver}/client-copy`,
    'createFirmClientFile',
    'Make the PDF or the Excel file for the client',
    { status: 202, schema: FirmFileExport },
    { body: FirmClientFileCreate },
  );
  route(
    'post',
    `${ver}/internal-copy`,
    'createFirmInternalFile',
    'Make the Excel file for the firm only',
    { status: 202, schema: FirmFileExport },
  );
  route('get', `${ver}/files/{exportId}`, 'getFirmFile', 'A file and its short link', {
    schema: FirmFileExport,
  });
  route(
    'put',
    `${draft}/scope`,
    'putFirmQuoteScope',
    'What the draft includes, leaves out or expects from others',
    { schema: FirmFile },
    { body: QuoteScope, state: 'no_draft' },
  );
  // 404 while lab_pilot_measure is off; a write is refused until the firm allows timing.
  route('get', `${job}/timings`, 'listFirmTimings', 'Tasks timed on a job', {
    schema: FirmTimingList,
  });
  route(
    'post',
    `${job}/timings`,
    'startFirmTiming',
    'Start timing a task; the same id twice is one start',
    made(FirmTiming),
    { body: FirmTimingStart, state: 'not_allowed, too_many_timings' },
  );
  route(
    'post',
    `${job}/timings/{timingId}/taps`,
    'addFirmTimingTaps',
    'What the person tapped since, in order; a tap that was sent before is left out',
    { schema: FirmTiming },
    { body: FirmTimingTaps, state: 'not_allowed, timing_state, timing_running, timing_finished' },
  );
  // 404 while lab_firm_site is off; a write is refused until the client agreed.
  route(
    'get',
    `${job}/site`,
    'getFirmSite',
    'Site work against the version the client agreed to',
    {
      schema: FirmSite,
    },
    { query: FirmSiteQuery },
  );
  route(
    'put',
    `${job}/site/stages/{stage}`,
    'putFirmSiteStage',
    'Give a stage its day, or say that it is done',
    { schema: FirmSite },
    {
      body: SiteStagePut,
      query: FirmSiteQuery,
      state: 'no_approval, closed, stage_done, stage_before, stage_after',
    },
  );
  route(
    'post',
    `${job}/site/questions`,
    'askFirmSiteQuestion',
    'Write down a question that has to be answered on site',
    { schema: FirmSite },
    {
      body: SiteQuestionCreate,
      query: FirmSiteQuery,
      state: 'no_approval, closed, too_many_questions',
    },
  );
  route(
    'put',
    `${job}/site/questions/{questionId}`,
    'answerFirmSiteQuestion',
    'Answer it, once',
    { schema: FirmSite },
    { body: SiteAnswerPut, query: FirmSiteQuery, state: 'no_approval, closed, answered' },
  );
  route(
    'post',
    `${job}/site/photos`,
    'addFirmSitePhoto',
    "Put the person's own uploaded photo on a stage or a question",
    { schema: FirmSite },
    {
      body: SitePhotoCreate,
      query: FirmSiteQuery,
      state: 'no_approval, closed, stage_not_begun, too_many_photos',
    },
  );
  route(
    'get',
    `${firm}/timing-export`,
    'exportFirmTimings',
    'The raw rows for a private copy of the test workbook',
    { schema: FirmTimingExport },
  );
  // 404 while lab_actuals is off.
  route('get', `${ver}/checks`, 'listFirmQuoteChecks', 'Who checked a final version', {
    schema: QuoteCheckList,
  });
  route(
    'post',
    `${ver}/checks`,
    'checkFirmQuote',
    "A named person's check of a final version",
    made(QuoteCheckList),
    { body: QuoteCheckCreate, state: 'not_final, total_changed' },
  );
  route(
    'get',
    `${job}/actuals`,
    'getFirmActuals',
    'The agreed quote beside what the job cost',
    {
      schema: FirmActuals,
    },
    { query: FirmActualsQuery },
  );
  route(
    'post',
    `${job}/actuals`,
    'addFirmActual',
    'What one line cost, from a paper of the firm',
    made(FirmActuals),
    {
      body: FirmActualCreate,
      query: FirmActualsQuery,
      state: 'no_approval, already_there, dropped',
    },
  );
  route('get', `${ver}/shares`, 'listFirmQuoteLinks', 'Links made for a version', {
    schema: QuoteShareList,
  });
  route(
    'post',
    `${ver}/shares`,
    'createFirmQuoteLink',
    'A link the firm sends itself. The token is shown once',
    made(QuoteShareCreated),
    { body: QuoteShareCreate, state: 'not_sent, too_many_links' },
  );
  route('delete', `${ver}/shares/{shareId}`, 'revokeFirmQuoteLink', 'Stop a link', {
    status: 204,
  });
  route(
    'post',
    `${ver}/approval`,
    'recordFirmApproval',
    'Write down that the outside client agreed ("Recorded by the firm")',
    { schema: FirmJob },
    { body: FirmApprovalCreate, state: 'not_final, total_changed, expired' },
  );

  // For an owner, and 404 while lab_firm_privacy is off.
  route('get', `${firm}/privacy`, 'getFirmPrivacy', 'What the firm allows', {
    schema: FirmPrivacy,
  });
  route(
    'put',
    `${firm}/privacy/{purpose}`,
    'putFirmPermission',
    'Allow Tatva AI or support access, or take it back',
    { schema: FirmPrivacy },
    { body: FirmPermissionPut },
  );
  route('get', `${firm}/access-history`, 'getFirmAccessHistory', 'Who did what in the firm', {
    schema: FirmAccessHistory,
  });
  route(
    'post',
    `${firm}/data-exports`,
    'createFirmDataExport',
    "Ask for a copy of all the firm's data",
    { status: 202, schema: FirmDataExport },
  );
  route(
    'get',
    `${firm}/data-exports/{exportId}`,
    'getFirmDataExport',
    'One copy, with a link that works for five minutes',
    { schema: FirmDataExport },
  );
  route(
    'get',
    `${firm}/deletion`,
    'previewFirmDeletion',
    'What a deletion would take, before anything is asked for',
    { schema: FirmDeletionPreview },
  );
  route(
    'post',
    `${firm}/deletion`,
    'requestFirmDeletion',
    "Ask for the firm's deletion after the waiting days",
    { status: 202, schema: FirmPrivacy },
    { body: FirmDeletionCreate, state: 'a deletion is already asked for' },
  );
  route('delete', `${firm}/deletion`, 'cancelFirmDeletion', 'Keep the firm after all', {
    schema: FirmPrivacy,
  });
  route(
    'get',
    '/firm-deletions/{deletionId}',
    'getFirmDeletionReport',
    'The report of a finished deletion, for the person who asked for it',
    { schema: FirmDeletionReport },
  );

  // Also 404 while lab_firm_rates is off.
  const books = `${firm}/rate-books`;
  const book = `${books}/{version}`;
  route(
    'post',
    `${books}/check`,
    'checkFirmRateFile',
    'Read a rate file and show every row with its doubts. Nothing is stored',
    { schema: RateFileCheck },
    { body: RateFileCheckBody },
  );
  route('get', books, 'listFirmRateBooks', "The firm's rate versions, newest first", {
    schema: FirmRateBookList,
  });
  route(
    'post',
    books,
    'createFirmRateBook',
    'Keep the ready rows of the file that was checked, as a new version',
    made(FirmRateBook),
    { body: FirmRateBookCreate, state: 'check_again, too_many' },
  );
  route('get', book, 'getFirmRateBook', 'One version with its rates', { schema: FirmRateBook });
  route('get', `${book}/export`, 'exportFirmRateBook', 'One version as a CSV file', {
    schema: FirmRateExport,
  });
  route(
    'post',
    `${book}/withdraw`,
    'withdrawFirmRateBook',
    'Stop using a version. Quotes made with it keep their rates',
    { schema: FirmRateBookList },
  );
  route(
    'post',
    `${draft}/reprice`,
    'repriceFirmQuote',
    'Take the rates of the version used now into the draft',
    { schema: FirmRepriced },
    { state: `no_draft, no_rates, rates_ended, or ${open}` },
  );
  route('get', `${ver}/rates`, 'getFirmQuoteRates', 'Which rate version each line came from', {
    schema: FirmQuoteRates,
  });
}
