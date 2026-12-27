import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import {
  CostChange,
  CostRatePut,
  CostSheetQuery,
  CostSwapMake,
  CostTryBody,
  IntelligenceProjectPut,
  IntelligenceProjectQuery,
  IntelligenceRatesPut,
  type CostSheetRead,
  type CostTry,
  type IntelligenceProjectList,
  type IntelligenceProjectRead,
  type IntelligenceProjectSaved,
  type IntelligenceRates,
  ProposalMake,
  type FirmToday,
  type ProposalDesk,
} from '@tatva/contracts';
import { Access, WebSession } from '../../common/access/access.decorator';
import { CurrentUser, type UserActor } from '../../common/access/current-user.decorator';
import { ApiError } from '../../common/errors/api-error';
import { RateLimit } from '../../common/rate-limit/rate-limit.decorator';
import { ZodPipe } from '../../common/validation/zod.pipe';
import { CostSheetService } from './cost-sheet.service';
import { FirmTodayService } from '../firms/firm-today.service';
import { IntelligenceService } from './intelligence.service';
import { ProposalService } from './proposal.service';

/** Any signed-in person: the role that counts here is the one in the firm, not the app's. */
const SIGNED_IN = { realm: 'app', auth: 'session', states: ['active'], role: 'any' } as const;
/** Every message of a conversation saves the project once. */
const L_SAVE = { id: 'L-INTELLIGENCE-SAVE', limit: 120, windowS: 60, key: 'user' } as const;
const uuid = new ParseUUIDPipe({ exceptionFactory: () => new ApiError('NOT_FOUND') });
const NO_STORE = ['Cache-Control', 'private, no-store'] as const;

/**
 * Tatva Intelligence projects and the rate book of a firm. Every route answers 404 while `lab_firms`
 * is off. What each one needs is in `FIRM_ROUTE_NEEDS`.
 */
@Controller('firms/:firmId/intelligence')
@WebSession()
export class IntelligenceController {
  constructor(
    private readonly work: IntelligenceService,
    private readonly costs: CostSheetService,
    private readonly proposals: ProposalService,
    private readonly waiting: FirmTodayService,
  ) {}

  @Get('today')
  @Access(SIGNED_IN)
  @Header(...NO_STORE)
  today(
    @CurrentUser() actor: UserActor,
    @Param('firmId', uuid) firmId: string,
  ): Promise<FirmToday> {
    return this.waiting.today(actor, firmId);
  }

  @Get('projects')
  @Access(SIGNED_IN)
  @Header(...NO_STORE)
  list(
    @CurrentUser() actor: UserActor,
    @Param('firmId', uuid) firmId: string,
    @Query(new ZodPipe(IntelligenceProjectQuery)) { job }: IntelligenceProjectQuery,
  ): Promise<IntelligenceProjectList> {
    return this.work.list(actor, firmId, job);
  }

  @Get('projects/:projectId')
  @Access(SIGNED_IN)
  @Header(...NO_STORE)
  open(
    @CurrentUser() actor: UserActor,
    @Param('firmId', uuid) firmId: string,
    @Param('projectId', uuid) projectId: string,
  ): Promise<IntelligenceProjectRead> {
    return this.work.open(actor, firmId, projectId);
  }

  @Put('projects/:projectId')
  @Access(SIGNED_IN)
  @RateLimit(L_SAVE)
  save(
    @CurrentUser() actor: UserActor,
    @Param('firmId', uuid) firmId: string,
    @Param('projectId', uuid) projectId: string,
    @Body(new ZodPipe(IntelligenceProjectPut)) body: IntelligenceProjectPut,
  ): Promise<IntelligenceProjectSaved> {
    return this.work.save(actor, firmId, projectId, body);
  }

  @Delete('projects/:projectId')
  @Access(SIGNED_IN)
  @RateLimit(L_SAVE)
  @HttpCode(204)
  remove(
    @CurrentUser() actor: UserActor,
    @Param('firmId', uuid) firmId: string,
    @Param('projectId', uuid) projectId: string,
  ): Promise<void> {
    return this.work.remove(actor, firmId, projectId);
  }

  /** Also 404 while `lab_cost_sheet` is off. */
  @Get('projects/:projectId/cost')
  @Access(SIGNED_IN)
  @Header(...NO_STORE)
  cost(
    @CurrentUser() actor: UserActor,
    @Param('firmId', uuid) firmId: string,
    @Param('projectId', uuid) projectId: string,
    @Query(new ZodPipe(CostSheetQuery)) query: CostSheetQuery,
  ): Promise<CostSheetRead> {
    return this.costs.open(actor, firmId, projectId, query.version);
  }

  @Get('projects/:projectId/cost/change')
  @Access(SIGNED_IN)
  @Header(...NO_STORE)
  costChange(
    @CurrentUser() actor: UserActor,
    @Param('firmId', uuid) firmId: string,
    @Param('projectId', uuid) projectId: string,
  ): Promise<CostChange> {
    return this.costs.change(actor, firmId, projectId);
  }

  @Put('projects/:projectId/cost/rate')
  @Access(SIGNED_IN)
  @RateLimit(L_SAVE)
  setItemRate(
    @CurrentUser() actor: UserActor,
    @Param('firmId', uuid) firmId: string,
    @Param('projectId', uuid) projectId: string,
    @Body(new ZodPipe(CostRatePut)) body: CostRatePut,
  ): Promise<CostSheetRead> {
    return this.costs.setRate(actor, firmId, projectId, body);
  }

  @Post('projects/:projectId/cost/try')
  @HttpCode(200)
  @Access(SIGNED_IN)
  @RateLimit(L_SAVE)
  trySwap(
    @CurrentUser() actor: UserActor,
    @Param('firmId', uuid) firmId: string,
    @Param('projectId', uuid) projectId: string,
    @Body(new ZodPipe(CostTryBody)) body: CostTryBody,
  ): Promise<CostTry> {
    return this.costs.try(actor, firmId, projectId, body);
  }

  @Post('projects/:projectId/cost/swap')
  @HttpCode(200)
  @Access(SIGNED_IN)
  @RateLimit(L_SAVE)
  makeSwap(
    @CurrentUser() actor: UserActor,
    @Param('firmId', uuid) firmId: string,
    @Param('projectId', uuid) projectId: string,
    @Body(new ZodPipe(CostSwapMake)) body: CostSwapMake,
  ): Promise<CostSheetRead> {
    return this.costs.swap(actor, firmId, projectId, body);
  }

  /** Also 404 while `lab_proposal` is off. */
  @Get('projects/:projectId/proposal')
  @Access(SIGNED_IN)
  @Header(...NO_STORE)
  proposal(
    @CurrentUser() actor: UserActor,
    @Param('firmId', uuid) firmId: string,
    @Param('projectId', uuid) projectId: string,
  ): Promise<ProposalDesk> {
    return this.proposals.desk(actor, firmId, projectId);
  }

  @Post('projects/:projectId/proposal')
  @HttpCode(200)
  @Access(SIGNED_IN)
  @RateLimit(L_SAVE)
  makeProposal(
    @CurrentUser() actor: UserActor,
    @Param('firmId', uuid) firmId: string,
    @Param('projectId', uuid) projectId: string,
    @Body(new ZodPipe(ProposalMake)) body: ProposalMake,
  ): Promise<ProposalDesk> {
    return this.proposals.make(actor, firmId, projectId, body);
  }

  @Get('rates')
  @Access(SIGNED_IN)
  @Header(...NO_STORE)
  rates(
    @CurrentUser() actor: UserActor,
    @Param('firmId', uuid) firmId: string,
  ): Promise<IntelligenceRates> {
    return this.work.rates(actor, firmId);
  }

  @Put('rates')
  @Access(SIGNED_IN)
  @RateLimit(L_SAVE)
  setRates(
    @CurrentUser() actor: UserActor,
    @Param('firmId', uuid) firmId: string,
    @Body(new ZodPipe(IntelligenceRatesPut)) body: IntelligenceRatesPut,
  ): Promise<IntelligenceRates> {
    return this.work.setRates(actor, firmId, body);
  }
}
