import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Param,
  ParseIntPipe,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
} from '@nestjs/common';
import {
  AddLibraryItemsBody,
  FeeOptionsPut,
  FirmApprovalCreate,
  FirmClientPut,
  FirmCreate,
  FirmDetails,
  FirmFillFromPlan,
  FirmFinalise,
  FirmJobClose,
  FirmJobCreate,
  FirmJobPatch,
  FirmJobPlanCreate,
  FirmMemberInvite,
  FirmMemberPatch,
  PricedDraftBody,
  QuoteShareCreate,
  type EstimateExport,
  type Firm,
  type FirmClient,
  type FirmClientList,
  type FirmFilled,
  type FirmJob,
  type FirmJobList,
  type FirmJobPlanMade,
  type FirmList,
  type FirmMember,
  type FirmMemberList,
  type QuoteDocument,
  type QuoteDraft,
  type QuoteShareCreated,
  type QuoteShareList,
  type RateLibrary,
} from '@tatva/contracts';
import { Access, WebSession } from '../../common/access/access.decorator';
import { CurrentUser, type UserActor } from '../../common/access/current-user.decorator';
import { ApiError } from '../../common/errors/api-error';
import { RateLimit } from '../../common/rate-limit/rate-limit.decorator';
import { ZodPipe } from '../../common/validation/zod.pipe';
import { QuoteService } from '../quotation-studio/quote.service';
import { FirmJobsService } from './firm-jobs.service';
import { FirmsService } from './firms.service';

/** Any signed-in person: the role that counts here is the one in the firm, not the app's. */
const SIGNED_IN = { realm: 'app', auth: 'session', states: ['active'], role: 'any' } as const;
const L_FIRM_WRITE = { id: 'L-FIRM-WRITE', limit: 60, windowS: 60, key: 'user' } as const;
const L_FIRM_INVITE = { id: 'L-FIRM-INVITE', limit: 30, windowS: 86_400, key: 'user' } as const;

const uuid = new ParseUUIDPipe({ exceptionFactory: () => new ApiError('NOT_FOUND') });
const version = new ParseIntPipe({ exceptionFactory: () => new ApiError('NOT_FOUND') });
const NO_STORE = ['Cache-Control', 'private, no-store'] as const;
const JOB = 'firms/:firmId/jobs/:jobId';
const DRAFT = `${JOB}/estimates/draft`;
const VERSION = `${JOB}/estimates/:version`;

/**
 * Every route answers 404 while `lab_firms` is off. What each one needs is in
 * `FIRM_ROUTE_NEEDS`, and the services check it through `firmAccess` and `firmJobAccess`.
 */
@Controller()
@WebSession()
@Access(SIGNED_IN)
export class FirmsController {
  constructor(
    private readonly firms: FirmsService,
    private readonly jobs: FirmJobsService,
    private readonly quotes: QuoteService,
  ) {}

  /** The quote routes are shared with marketplace jobs, so the switch is checked here for a firm. */
  private async ref(firmId: string, jobId: string) {
    await this.firms.assertOn();
    return { firm_id: firmId, id: jobId };
  }

  @Get('firms')
  @Header(...NO_STORE)
  list(@CurrentUser() actor: UserActor): Promise<FirmList> {
    return this.firms.list(actor);
  }

  @Post('firms')
  @RateLimit(L_FIRM_WRITE)
  create(
    @CurrentUser() actor: UserActor,
    @Body(new ZodPipe(FirmCreate)) body: FirmCreate,
  ): Promise<Firm> {
    return this.firms.create(actor, body);
  }

  @Post('firm-invites/:memberId/accept')
  @RateLimit(L_FIRM_WRITE)
  @HttpCode(200)
  accept(
    @CurrentUser() actor: UserActor,
    @Param('memberId', uuid) memberId: string,
  ): Promise<FirmList> {
    return this.firms.respond(actor, memberId, true);
  }

  @Post('firm-invites/:memberId/decline')
  @RateLimit(L_FIRM_WRITE)
  @HttpCode(200)
  decline(
    @CurrentUser() actor: UserActor,
    @Param('memberId', uuid) memberId: string,
  ): Promise<FirmList> {
    return this.firms.respond(actor, memberId, false);
  }

  @Get('firms/:firmId')
  @Header(...NO_STORE)
  get(@CurrentUser() actor: UserActor, @Param('firmId', uuid) firmId: string): Promise<Firm> {
    return this.firms.get(actor, firmId);
  }

  @Put('firms/:firmId/details')
  @RateLimit(L_FIRM_WRITE)
  putDetails(
    @CurrentUser() actor: UserActor,
    @Param('firmId', uuid) firmId: string,
    @Body(new ZodPipe(FirmDetails)) body: FirmDetails,
  ): Promise<Firm> {
    return this.firms.putDetails(actor, firmId, body);
  }

  @Get('firms/:firmId/rate-library')
  @Header(...NO_STORE)
  rates(
    @CurrentUser() actor: UserActor,
    @Param('firmId', uuid) firmId: string,
  ): Promise<RateLibrary> {
    return this.firms.rates(actor, firmId);
  }

  @Get('firms/:firmId/members')
  @Header(...NO_STORE)
  members(
    @CurrentUser() actor: UserActor,
    @Param('firmId', uuid) firmId: string,
  ): Promise<FirmMemberList> {
    return this.firms.members(actor, firmId);
  }

  @Post('firms/:firmId/members')
  @RateLimit(L_FIRM_INVITE)
  invite(
    @CurrentUser() actor: UserActor,
    @Param('firmId', uuid) firmId: string,
    @Body(new ZodPipe(FirmMemberInvite)) body: FirmMemberInvite,
  ): Promise<FirmMember> {
    return this.firms.invite(actor, firmId, body);
  }

  @Patch('firms/:firmId/members/:memberId')
  @RateLimit(L_FIRM_WRITE)
  setRole(
    @CurrentUser() actor: UserActor,
    @Param('firmId', uuid) firmId: string,
    @Param('memberId', uuid) memberId: string,
    @Body(new ZodPipe(FirmMemberPatch)) body: FirmMemberPatch,
  ): Promise<FirmMember> {
    return this.firms.setRole(actor, firmId, memberId, body);
  }

  @Delete('firms/:firmId/members/:memberId')
  @RateLimit(L_FIRM_WRITE)
  @HttpCode(204)
  endMember(
    @CurrentUser() actor: UserActor,
    @Param('firmId', uuid) firmId: string,
    @Param('memberId', uuid) memberId: string,
  ): Promise<void> {
    return this.firms.endMember(actor, firmId, memberId);
  }

  @Get('firms/:firmId/clients')
  @Header(...NO_STORE)
  clients(
    @CurrentUser() actor: UserActor,
    @Param('firmId', uuid) firmId: string,
  ): Promise<FirmClientList> {
    return this.firms.clients(actor, firmId);
  }

  @Post('firms/:firmId/clients')
  @RateLimit(L_FIRM_WRITE)
  addClient(
    @CurrentUser() actor: UserActor,
    @Param('firmId', uuid) firmId: string,
    @Body(new ZodPipe(FirmClientPut)) body: FirmClientPut,
  ): Promise<FirmClient> {
    return this.firms.putClient(actor, firmId, null, body);
  }

  @Put('firms/:firmId/clients/:clientId')
  @RateLimit(L_FIRM_WRITE)
  putClient(
    @CurrentUser() actor: UserActor,
    @Param('firmId', uuid) firmId: string,
    @Param('clientId', uuid) clientId: string,
    @Body(new ZodPipe(FirmClientPut)) body: FirmClientPut,
  ): Promise<FirmClient> {
    return this.firms.putClient(actor, firmId, clientId, body);
  }

  @Delete('firms/:firmId/clients/:clientId')
  @RateLimit(L_FIRM_WRITE)
  @HttpCode(204)
  removeClient(
    @CurrentUser() actor: UserActor,
    @Param('firmId', uuid) firmId: string,
    @Param('clientId', uuid) clientId: string,
  ): Promise<void> {
    return this.firms.removeClient(actor, firmId, clientId);
  }

  @Get('firms/:firmId/jobs')
  @Header(...NO_STORE)
  jobList(
    @CurrentUser() actor: UserActor,
    @Param('firmId', uuid) firmId: string,
  ): Promise<FirmJobList> {
    return this.jobs.list(actor, firmId);
  }

  @Post('firms/:firmId/jobs')
  @RateLimit(L_FIRM_WRITE)
  createJob(
    @CurrentUser() actor: UserActor,
    @Param('firmId', uuid) firmId: string,
    @Body(new ZodPipe(FirmJobCreate)) body: FirmJobCreate,
  ): Promise<FirmJob> {
    return this.jobs.create(actor, firmId, body);
  }

  @Get(JOB)
  @Header(...NO_STORE)
  job(
    @CurrentUser() actor: UserActor,
    @Param('firmId', uuid) firmId: string,
    @Param('jobId', uuid) jobId: string,
  ): Promise<FirmJob> {
    return this.jobs.get(actor, { firm_id: firmId, id: jobId });
  }

  @Patch(JOB)
  @RateLimit(L_FIRM_WRITE)
  renameJob(
    @CurrentUser() actor: UserActor,
    @Param('firmId', uuid) firmId: string,
    @Param('jobId', uuid) jobId: string,
    @Body(new ZodPipe(FirmJobPatch)) body: FirmJobPatch,
  ): Promise<FirmJob> {
    return this.jobs.rename(actor, { firm_id: firmId, id: jobId }, body);
  }

  @Post(`${JOB}/close`)
  @RateLimit(L_FIRM_WRITE)
  @HttpCode(200)
  closeJob(
    @CurrentUser() actor: UserActor,
    @Param('firmId', uuid) firmId: string,
    @Param('jobId', uuid) jobId: string,
    @Body(new ZodPipe(FirmJobClose)) body: FirmJobClose,
  ): Promise<FirmJob> {
    return this.jobs.close(actor, { firm_id: firmId, id: jobId }, body);
  }

  @Post(`${JOB}/plans`)
  @RateLimit(L_FIRM_WRITE)
  addPlan(
    @CurrentUser() actor: UserActor,
    @Param('firmId', uuid) firmId: string,
    @Param('jobId', uuid) jobId: string,
    @Body(new ZodPipe(FirmJobPlanCreate)) body: FirmJobPlanCreate,
  ): Promise<FirmJobPlanMade> {
    return this.jobs.addPlan(actor, { firm_id: firmId, id: jobId }, body);
  }

  @Get(`${DRAFT}/priced`)
  @Header(...NO_STORE)
  async readDraft(
    @CurrentUser() actor: UserActor,
    @Param('firmId', uuid) firmId: string,
    @Param('jobId', uuid) jobId: string,
  ): Promise<QuoteDraft> {
    return this.quotes.readDraft(actor, await this.ref(firmId, jobId));
  }

  @Put(`${DRAFT}/priced`)
  @RateLimit(L_FIRM_WRITE)
  async putDraft(
    @CurrentUser() actor: UserActor,
    @Param('firmId', uuid) firmId: string,
    @Param('jobId', uuid) jobId: string,
    @Body(new ZodPipe(PricedDraftBody)) body: PricedDraftBody,
  ): Promise<QuoteDocument> {
    return this.quotes.putPricedDraft(actor, await this.ref(firmId, jobId), body);
  }

  @Post(`${DRAFT}/add-library-items`)
  @RateLimit(L_FIRM_WRITE)
  @HttpCode(200)
  async addLibraryItems(
    @CurrentUser() actor: UserActor,
    @Param('firmId', uuid) firmId: string,
    @Param('jobId', uuid) jobId: string,
    @Body(new ZodPipe(AddLibraryItemsBody)) body: AddLibraryItemsBody,
  ): Promise<QuoteDocument> {
    return this.quotes.addLibraryItems(actor, await this.ref(firmId, jobId), body);
  }

  @Put(`${DRAFT}/fee-options`)
  @RateLimit(L_FIRM_WRITE)
  async putFees(
    @CurrentUser() actor: UserActor,
    @Param('firmId', uuid) firmId: string,
    @Param('jobId', uuid) jobId: string,
    @Body(new ZodPipe(FeeOptionsPut)) body: FeeOptionsPut,
  ): Promise<QuoteDocument> {
    return this.quotes.putFeeOptions(actor, await this.ref(firmId, jobId), body);
  }

  @Post(`${DRAFT}/fill-from-plan`)
  @RateLimit(L_FIRM_WRITE)
  @HttpCode(200)
  async fill(
    @CurrentUser() actor: UserActor,
    @Param('firmId', uuid) firmId: string,
    @Param('jobId', uuid) jobId: string,
    @Body(new ZodPipe(FirmFillFromPlan)) body: FirmFillFromPlan,
  ): Promise<FirmFilled> {
    return this.quotes.fillFirmDraft(actor, await this.ref(firmId, jobId), body.plan_id);
  }

  @Post(`${DRAFT}/finalise`)
  @RateLimit(L_FIRM_WRITE)
  @HttpCode(200)
  async finalise(
    @CurrentUser() actor: UserActor,
    @Param('firmId', uuid) firmId: string,
    @Param('jobId', uuid) jobId: string,
    @Body(new ZodPipe(FirmFinalise)) body: FirmFinalise,
  ): Promise<QuoteDocument> {
    return this.quotes.finaliseFirmDraft(actor, await this.ref(firmId, jobId), body);
  }

  @Get(`${VERSION}/document`)
  @Header(...NO_STORE)
  async document(
    @CurrentUser() actor: UserActor,
    @Param('firmId', uuid) firmId: string,
    @Param('jobId', uuid) jobId: string,
    @Param('version', version) v: number,
  ): Promise<QuoteDocument> {
    return this.quotes.read(actor, await this.ref(firmId, jobId), v);
  }

  @Post(`${VERSION}/exports`)
  @RateLimit(L_FIRM_WRITE)
  @HttpCode(202)
  async createExport(
    @CurrentUser() actor: UserActor,
    @Param('firmId', uuid) firmId: string,
    @Param('jobId', uuid) jobId: string,
    @Param('version', version) v: number,
  ): Promise<EstimateExport> {
    return this.quotes.createExport(actor, await this.ref(firmId, jobId), v);
  }

  @Get(`${VERSION}/exports/:exportId`)
  @Header(...NO_STORE)
  async getExport(
    @CurrentUser() actor: UserActor,
    @Param('firmId', uuid) firmId: string,
    @Param('jobId', uuid) jobId: string,
    @Param('version', version) v: number,
    @Param('exportId', uuid) exportId: string,
  ): Promise<EstimateExport> {
    return this.quotes.getExport(actor, await this.ref(firmId, jobId), v, exportId);
  }

  @Get(`${VERSION}/shares`)
  @Header(...NO_STORE)
  async shares(
    @CurrentUser() actor: UserActor,
    @Param('firmId', uuid) firmId: string,
    @Param('jobId', uuid) jobId: string,
    @Param('version', version) v: number,
  ): Promise<QuoteShareList> {
    return this.quotes.listShares(actor, await this.ref(firmId, jobId), v);
  }

  @Post(`${VERSION}/shares`)
  @RateLimit(L_FIRM_WRITE)
  async share(
    @CurrentUser() actor: UserActor,
    @Param('firmId', uuid) firmId: string,
    @Param('jobId', uuid) jobId: string,
    @Param('version', version) v: number,
    @Body(new ZodPipe(QuoteShareCreate)) body: QuoteShareCreate,
  ): Promise<QuoteShareCreated> {
    return this.quotes.createShare(actor, await this.ref(firmId, jobId), v, body);
  }

  @Delete(`${VERSION}/shares/:shareId`)
  @RateLimit(L_FIRM_WRITE)
  @HttpCode(204)
  async revokeShare(
    @CurrentUser() actor: UserActor,
    @Param('firmId', uuid) firmId: string,
    @Param('jobId', uuid) jobId: string,
    @Param('version', version) v: number,
    @Param('shareId', uuid) shareId: string,
  ): Promise<void> {
    return this.quotes.revokeShare(actor, await this.ref(firmId, jobId), v, shareId);
  }

  @Post(`${VERSION}/approval`)
  @RateLimit(L_FIRM_WRITE)
  @HttpCode(200)
  recordApproval(
    @CurrentUser() actor: UserActor,
    @Param('firmId', uuid) firmId: string,
    @Param('jobId', uuid) jobId: string,
    @Param('version', version) v: number,
    @Body(new ZodPipe(FirmApprovalCreate)) body: FirmApprovalCreate,
  ): Promise<FirmJob> {
    return this.jobs.recordApproval(actor, { firm_id: firmId, id: jobId }, v, body);
  }
}
