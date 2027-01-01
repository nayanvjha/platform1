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
} from '@nestjs/common';
import {
  FirmRateBookCreate,
  RateFileCheckBody,
  type FirmQuoteRates,
  type FirmRateBook,
  type FirmRateBookList,
  type FirmRateExport,
  type FirmRepriced,
  type RateFileCheck,
} from '@tatva/contracts';
import { Access, WebSession } from '../../common/access/access.decorator';
import { CurrentUser, type UserActor } from '../../common/access/current-user.decorator';
import { ApiError } from '../../common/errors/api-error';
import { RateLimit } from '../../common/rate-limit/rate-limit.decorator';
import { ZodPipe } from '../../common/validation/zod.pipe';
import { QuoteService } from '../quotation-studio/quote.service';
import { FirmRatesService } from './firm-rates.service';

const SIGNED_IN = { realm: 'app', auth: 'session', states: ['active'], role: 'any' } as const;
/** Each answer on the check screen reads the file again. */
const L_FIRM_RATE_FILE = { id: 'L-FIRM-RATE-FILE', limit: 60, windowS: 60, key: 'user' } as const;
const L_FIRM_RATES = { id: 'L-FIRM-RATES', limit: 60, windowS: 60, key: 'user' } as const;
const uuid = new ParseUUIDPipe({ exceptionFactory: () => new ApiError('NOT_FOUND') });
const version = new ParseIntPipe({ exceptionFactory: () => new ApiError('NOT_FOUND') });
const NO_STORE = ['Cache-Control', 'private, no-store'] as const;
const BOOKS = 'firms/:firmId/rate-books';
const QUOTE = 'firms/:firmId/jobs/:jobId/estimates';

/** A firm's own rate file. Every route answers 404 while `lab_firm_rates` is off. */
@Controller()
@WebSession()
@Access(SIGNED_IN)
export class FirmRatesController {
  constructor(
    private readonly rates: FirmRatesService,
    private readonly quotes: QuoteService,
  ) {}

  @Post(`${BOOKS}/check`)
  @RateLimit(L_FIRM_RATE_FILE)
  @HttpCode(200)
  @Header(...NO_STORE)
  check(
    @CurrentUser() actor: UserActor,
    @Param('firmId', uuid) firmId: string,
    @Body(new ZodPipe(RateFileCheckBody)) body: RateFileCheckBody,
  ): Promise<RateFileCheck> {
    return this.rates.check(actor, firmId, body);
  }

  @Get(BOOKS)
  @Header(...NO_STORE)
  list(
    @CurrentUser() actor: UserActor,
    @Param('firmId', uuid) firmId: string,
  ): Promise<FirmRateBookList> {
    return this.rates.list(actor, firmId);
  }

  @Post(BOOKS)
  @RateLimit(L_FIRM_RATE_FILE)
  create(
    @CurrentUser() actor: UserActor,
    @Param('firmId', uuid) firmId: string,
    @Body(new ZodPipe(FirmRateBookCreate)) body: FirmRateBookCreate,
  ): Promise<FirmRateBook> {
    return this.rates.create(actor, firmId, body);
  }

  @Get(`${BOOKS}/:version`)
  @Header(...NO_STORE)
  get(
    @CurrentUser() actor: UserActor,
    @Param('firmId', uuid) firmId: string,
    @Param('version', version) v: number,
  ): Promise<FirmRateBook> {
    return this.rates.get(actor, firmId, v);
  }

  @Get(`${BOOKS}/:version/export`)
  @Header(...NO_STORE)
  exportCsv(
    @CurrentUser() actor: UserActor,
    @Param('firmId', uuid) firmId: string,
    @Param('version', version) v: number,
  ): Promise<FirmRateExport> {
    return this.rates.exportCsv(actor, firmId, v);
  }

  @Post(`${BOOKS}/:version/withdraw`)
  @RateLimit(L_FIRM_RATES)
  @HttpCode(200)
  withdraw(
    @CurrentUser() actor: UserActor,
    @Param('firmId', uuid) firmId: string,
    @Param('version', version) v: number,
  ): Promise<FirmRateBookList> {
    return this.rates.withdraw(actor, firmId, v);
  }

  @Post(`${QUOTE}/draft/reprice`)
  @RateLimit(L_FIRM_RATES)
  @HttpCode(200)
  async reprice(
    @CurrentUser() actor: UserActor,
    @Param('firmId', uuid) firmId: string,
    @Param('jobId', uuid) jobId: string,
  ): Promise<FirmRepriced> {
    await this.rates.assertOn();
    return this.quotes.repriceFirmDraft(actor, { firm_id: firmId, id: jobId });
  }

  @Get(`${QUOTE}/:version/rates`)
  @Header(...NO_STORE)
  quoteRates(
    @CurrentUser() actor: UserActor,
    @Param('firmId', uuid) firmId: string,
    @Param('jobId', uuid) jobId: string,
    @Param('version', version) v: number,
  ): Promise<FirmQuoteRates> {
    return this.rates.quoteRates(actor, { firm_id: firmId, id: jobId }, v);
  }
}
