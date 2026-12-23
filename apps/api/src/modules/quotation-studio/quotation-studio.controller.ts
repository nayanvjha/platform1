import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseIntPipe,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import {
  AddLibraryItemsBody,
  FeeOptionsPut,
  PricedDraftBody,
  JobQuoteCompareQuery,
  QuoteIndicateBody,
  QuoteProfilePut,
  QuoteShareCreate,
  RateItemCreate,
  RateItemPatch,
  RateNodePatch,
  RateRoomCreate,
  RateTypeCreate,
  type JobQuoteCompare,
  type EstimateExport,
  type QuoteDocument,
  type QuoteDraft,
  type QuoteIndicated,
  type QuoteProfile,
  type QuoteShareCreated,
  type QuoteShareList,
  type ProQuoteList,
  type RateLibrary,
  type RateNodeCreated,
} from '@tatva/contracts';
import { Access, WebSession } from '../../common/access/access.decorator';
import { CurrentUser, type UserActor } from '../../common/access/current-user.decorator';
import { ApiError } from '../../common/errors/api-error';
import { RateLimit } from '../../common/rate-limit/rate-limit.decorator';
import { ZodPipe } from '../../common/validation/zod.pipe';
import { QuoteLibraryService } from './library.service';
import { QuoteService } from './quote.service';

const PROFESSIONAL = {
  realm: 'app',
  auth: 'session',
  states: ['active'],
  role: 'professional',
} as const;
const HOMEOWNER = { realm: 'app', auth: 'session', states: ['active'], role: 'homeowner' } as const;
const READ = { realm: 'app', auth: 'session', states: ['active'], role: 'any' } as const;
const PUBLIC = { realm: 'app', auth: 'optional' } as const;
const L_QUOTE_LINK = {
  id: 'L-QUOTE-LINK',
  limit: 30,
  windowS: 60,
  key: 'ip',
} as const;

const uuid = new ParseUUIDPipe({ exceptionFactory: () => new ApiError('NOT_FOUND') });
const version = new ParseIntPipe({ exceptionFactory: () => new ApiError('NOT_FOUND') });

/** INT-04: every route answers 404 while `quotation_studio` is off. */
@Controller()
export class QuotationStudioController {
  constructor(
    private readonly library: QuoteLibraryService,
    private readonly quotes: QuoteService,
  ) {}

  @Get('pro/quote-profile')
  @WebSession()
  @Access(PROFESSIONAL)
  profile(@CurrentUser() actor: UserActor): Promise<QuoteProfile> {
    return this.library.profile(actor);
  }

  @Put('pro/quote-profile')
  @WebSession()
  @Access(PROFESSIONAL)
  putProfile(
    @CurrentUser() actor: UserActor,
    @Body(new ZodPipe(QuoteProfilePut)) body: QuoteProfilePut,
  ): Promise<QuoteProfile> {
    return this.library.putProfile(actor, body);
  }

  /** INT-05 FR-5: the professional's own quotes, newest first. */
  @Get('pro/quotes')
  @WebSession()
  @Access(PROFESSIONAL)
  myQuotes(@CurrentUser() actor: UserActor): Promise<ProQuoteList> {
    return this.quotes.myQuotes(actor);
  }

  @Get('pro/rate-library')
  @WebSession()
  @Access(PROFESSIONAL)
  rateLibrary(@CurrentUser() actor: UserActor): Promise<RateLibrary> {
    return this.library.library(actor);
  }

  @Post('pro/rate-library/types')
  @WebSession()
  @Access(PROFESSIONAL)
  addType(
    @CurrentUser() actor: UserActor,
    @Body(new ZodPipe(RateTypeCreate)) body: RateTypeCreate,
  ): Promise<RateNodeCreated> {
    return this.library.addType(actor, body);
  }

  @Patch('pro/rate-library/types/:id')
  @WebSession()
  @Access(PROFESSIONAL)
  patchType(
    @CurrentUser() actor: UserActor,
    @Param('id', uuid) id: string,
    @Body(new ZodPipe(RateNodePatch)) body: RateNodePatch,
  ): Promise<RateNodeCreated> {
    return this.library.patchNode(actor, 'pro_rate_project_types', id, body);
  }

  @Post('pro/rate-library/rooms')
  @WebSession()
  @Access(PROFESSIONAL)
  addRoom(
    @CurrentUser() actor: UserActor,
    @Body(new ZodPipe(RateRoomCreate)) body: RateRoomCreate,
  ): Promise<RateNodeCreated> {
    return this.library.addRoom(actor, body);
  }

  @Patch('pro/rate-library/rooms/:id')
  @WebSession()
  @Access(PROFESSIONAL)
  patchRoom(
    @CurrentUser() actor: UserActor,
    @Param('id', uuid) id: string,
    @Body(new ZodPipe(RateNodePatch)) body: RateNodePatch,
  ): Promise<RateNodeCreated> {
    return this.library.patchNode(actor, 'pro_rate_rooms', id, body);
  }

  @Post('pro/rate-library/items')
  @WebSession()
  @Access(PROFESSIONAL)
  addItem(
    @CurrentUser() actor: UserActor,
    @Body(new ZodPipe(RateItemCreate)) body: RateItemCreate,
  ): Promise<RateNodeCreated> {
    return this.library.addItem(actor, body);
  }

  @Patch('pro/rate-library/items/:id')
  @WebSession()
  @Access(PROFESSIONAL)
  patchItem(
    @CurrentUser() actor: UserActor,
    @Param('id', uuid) id: string,
    @Body(new ZodPipe(RateItemPatch)) body: RateItemPatch,
  ): Promise<RateNodeCreated> {
    return this.library.patchItem(actor, id, body);
  }

  /** Its own path: the plain draft route and its strict shapes stay as installed apps know them. */
  @Put('projects/:id/estimates/draft/priced')
  @WebSession()
  @Access(PROFESSIONAL)
  putPriced(
    @CurrentUser() actor: UserActor,
    @Param('id', uuid) id: string,
    @Body(new ZodPipe(PricedDraftBody)) body: PricedDraftBody,
  ): Promise<QuoteDocument> {
    return this.quotes.putPricedDraft(actor, id, body);
  }

  /** INT-05 FR-3: the draft as the builder edits it. Reading makes no draft. */
  @Get('projects/:id/estimates/draft/priced')
  @WebSession()
  @Access(PROFESSIONAL)
  readDraft(@CurrentUser() actor: UserActor, @Param('id', uuid) id: string): Promise<QuoteDraft> {
    return this.quotes.readDraft(actor, id);
  }

  @Post('projects/:id/estimates/draft/add-library-items')
  @WebSession()
  @Access(PROFESSIONAL)
  @HttpCode(200)
  addLibraryItems(
    @CurrentUser() actor: UserActor,
    @Param('id', uuid) id: string,
    @Body(new ZodPipe(AddLibraryItemsBody)) body: AddLibraryItemsBody,
  ): Promise<QuoteDocument> {
    return this.quotes.addLibraryItems(actor, id, body);
  }

  @Put('projects/:id/estimates/draft/fee-options')
  @WebSession()
  @Access(PROFESSIONAL)
  putFees(
    @CurrentUser() actor: UserActor,
    @Param('id', uuid) id: string,
    @Body(new ZodPipe(FeeOptionsPut)) body: FeeOptionsPut,
  ): Promise<QuoteDocument> {
    return this.quotes.putFeeOptions(actor, id, body);
  }

  @Post('projects/:id/estimates/:v/exports')
  @WebSession()
  @Access(READ)
  @HttpCode(202)
  createExport(
    @CurrentUser() actor: UserActor,
    @Param('id', uuid) id: string,
    @Param('v', version) v: number,
  ): Promise<EstimateExport> {
    return this.quotes.createExport(actor, id, v);
  }

  @Get('projects/:id/estimates/:v/exports/:exportId')
  @WebSession()
  @Access(READ)
  getExport(
    @CurrentUser() actor: UserActor,
    @Param('id', uuid) id: string,
    @Param('v', version) v: number,
    @Param('exportId', uuid) exportId: string,
  ): Promise<EstimateExport> {
    return this.quotes.getExport(actor, id, v, exportId);
  }

  @Get('projects/:id/estimates/:v/document')
  @WebSession()
  @Access(READ)
  document(
    @CurrentUser() actor: UserActor,
    @Param('id', uuid) id: string,
    @Param('v', version) v: number,
  ): Promise<QuoteDocument> {
    return this.quotes.read(actor, id, v);
  }

  @Get('projects/:id/estimates/:v/shares')
  @WebSession()
  @Access(PROFESSIONAL)
  shares(
    @CurrentUser() actor: UserActor,
    @Param('id', uuid) id: string,
    @Param('v', version) v: number,
  ): Promise<QuoteShareList> {
    return this.quotes.listShares(actor, id, v);
  }

  @Post('projects/:id/estimates/:v/shares')
  @WebSession()
  @Access(PROFESSIONAL)
  share(
    @CurrentUser() actor: UserActor,
    @Param('id', uuid) id: string,
    @Param('v', version) v: number,
    @Body(new ZodPipe(QuoteShareCreate)) body: QuoteShareCreate,
  ): Promise<QuoteShareCreated> {
    return this.quotes.createShare(actor, id, v, body);
  }

  @Delete('projects/:id/estimates/:v/shares/:shareId')
  @WebSession()
  @Access(PROFESSIONAL)
  @HttpCode(204)
  revoke(
    @CurrentUser() actor: UserActor,
    @Param('id', uuid) id: string,
    @Param('v', version) v: number,
    @Param('shareId', uuid) shareId: string,
  ): Promise<void> {
    return this.quotes.revokeShare(actor, id, v, shareId);
  }

  @Get('quote-links/:token')
  @Access(PUBLIC)
  @RateLimit(L_QUOTE_LINK)
  quoteLink(@Param('token') token: string): Promise<QuoteDocument> {
    return this.quotes.publicDocument(token);
  }

  @Post('quote-links/:token/indicate')
  @Access(PUBLIC)
  @RateLimit(L_QUOTE_LINK)
  @HttpCode(200)
  indicate(
    @Param('token') token: string,
    @Body(new ZodPipe(QuoteIndicateBody)) body: QuoteIndicateBody,
  ): Promise<QuoteIndicated> {
    return this.quotes.indicate(token, body.fee_option_id);
  }

  @Get('home-projects/:id/quotes/compare')
  @WebSession()
  @Access(HOMEOWNER)
  compare(
    @CurrentUser() actor: UserActor,
    @Param('id', uuid) id: string,
    @Query(new ZodPipe(JobQuoteCompareQuery)) query: JobQuoteCompareQuery,
  ): Promise<JobQuoteCompare> {
    return this.quotes.compare(actor, id, query.job_ids);
  }
}
