import {
  FirmActualCreate,
  FirmActualsQuery,
  FirmTimingStart,
  FirmTimingTaps,
  QuoteCheckCreate,
  type FirmActuals,
  type FirmTiming,
  type FirmTimingExport,
  type FirmTimingList,
  type QuoteCheckList,
} from '@tatva/contracts';
import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Param,
  ParseIntPipe,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import { Access, WebSession } from '../../common/access/access.decorator';
import { CurrentUser, type UserActor } from '../../common/access/current-user.decorator';
import { ApiError } from '../../common/errors/api-error';
import { RateLimit } from '../../common/rate-limit/rate-limit.decorator';
import { ZodPipe } from '../../common/validation/zod.pipe';
import { FirmActualsService } from './firm-actuals.service';
import { FirmTimingService } from './firm-timing.service';

const SIGNED_IN = { realm: 'app', auth: 'session', states: ['active'], role: 'any' } as const;
const uuid = new ParseUUIDPipe({ exceptionFactory: () => new ApiError('NOT_FOUND') });
const version = new ParseIntPipe({ exceptionFactory: () => new ApiError('NOT_FOUND') });
const NO_STORE = ['Cache-Control', 'private, no-store'] as const;
const JOB = 'firms/:firmId/jobs/:jobId';
const L_FIRM_PILOT = { id: 'L-FIRM-PILOT', limit: 120, windowS: 60, key: 'user' } as const;

/**
 * Timing a task (404 while `lab_pilot_measure` is off). The check of a quote and
 * what a job cost (404 while `lab_actuals` is off).
 */
@Controller()
@WebSession()
@Access(SIGNED_IN)
export class FirmPilotController {
  constructor(
    private readonly timing: FirmTimingService,
    private readonly actuals: FirmActualsService,
  ) {}

  @Get(`${JOB}/timings`)
  @Header(...NO_STORE)
  timings(
    @CurrentUser() actor: UserActor,
    @Param('firmId', uuid) firmId: string,
    @Param('jobId', uuid) jobId: string,
  ): Promise<FirmTimingList> {
    return this.timing.list(actor, { firm_id: firmId, id: jobId });
  }

  @Post(`${JOB}/timings`)
  @RateLimit(L_FIRM_PILOT)
  @HttpCode(201)
  start(
    @CurrentUser() actor: UserActor,
    @Param('firmId', uuid) firmId: string,
    @Param('jobId', uuid) jobId: string,
    @Body(new ZodPipe(FirmTimingStart)) body: FirmTimingStart,
  ): Promise<FirmTiming> {
    return this.timing.start(actor, { firm_id: firmId, id: jobId }, body);
  }

  @Post(`${JOB}/timings/:timingId/taps`)
  @RateLimit(L_FIRM_PILOT)
  @HttpCode(200)
  taps(
    @CurrentUser() actor: UserActor,
    @Param('firmId', uuid) firmId: string,
    @Param('jobId', uuid) jobId: string,
    @Param('timingId', uuid) timingId: string,
    @Body(new ZodPipe(FirmTimingTaps)) body: FirmTimingTaps,
  ): Promise<FirmTiming> {
    return this.timing.taps(actor, { firm_id: firmId, id: jobId }, timingId, body);
  }

  @Get('firms/:firmId/timing-export')
  @RateLimit(L_FIRM_PILOT)
  @Header(...NO_STORE)
  export(
    @CurrentUser() actor: UserActor,
    @Param('firmId', uuid) firmId: string,
  ): Promise<FirmTimingExport> {
    return this.timing.export(actor, firmId);
  }

  @Get(`${JOB}/estimates/:version/checks`)
  @Header(...NO_STORE)
  checks(
    @CurrentUser() actor: UserActor,
    @Param('firmId', uuid) firmId: string,
    @Param('jobId', uuid) jobId: string,
    @Param('version', version) v: number,
  ): Promise<QuoteCheckList> {
    return this.actuals.checks(actor, { firm_id: firmId, id: jobId }, v);
  }

  @Post(`${JOB}/estimates/:version/checks`)
  @RateLimit(L_FIRM_PILOT)
  @HttpCode(201)
  check(
    @CurrentUser() actor: UserActor,
    @Param('firmId', uuid) firmId: string,
    @Param('jobId', uuid) jobId: string,
    @Param('version', version) v: number,
    @Body(new ZodPipe(QuoteCheckCreate)) body: QuoteCheckCreate,
  ): Promise<QuoteCheckList> {
    return this.actuals.check(actor, { firm_id: firmId, id: jobId }, v, body);
  }

  @Get(`${JOB}/actuals`)
  @Header(...NO_STORE)
  compare(
    @CurrentUser() actor: UserActor,
    @Param('firmId', uuid) firmId: string,
    @Param('jobId', uuid) jobId: string,
    @Query(new ZodPipe(FirmActualsQuery)) q: FirmActualsQuery,
  ): Promise<FirmActuals> {
    return this.actuals.compare(actor, { firm_id: firmId, id: jobId }, q.version);
  }

  @Post(`${JOB}/actuals`)
  @RateLimit(L_FIRM_PILOT)
  @HttpCode(201)
  add(
    @CurrentUser() actor: UserActor,
    @Param('firmId', uuid) firmId: string,
    @Param('jobId', uuid) jobId: string,
    @Query(new ZodPipe(FirmActualsQuery)) q: FirmActualsQuery,
    @Body(new ZodPipe(FirmActualCreate)) body: FirmActualCreate,
  ): Promise<FirmActuals> {
    return this.actuals.add(actor, { firm_id: firmId, id: jobId }, body, q.version);
  }
}
