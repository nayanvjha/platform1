import {
  FirmSiteQuery,
  SiteAnswerPut,
  SitePhotoCreate,
  SiteQuestionCreate,
  SiteStage,
  SiteStagePut,
  type FirmSite,
} from '@tatva/contracts';
import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Param,
  ParseEnumPipe,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { Access, WebSession } from '../../common/access/access.decorator';
import { CurrentUser, type UserActor } from '../../common/access/current-user.decorator';
import { ApiError } from '../../common/errors/api-error';
import { RateLimit } from '../../common/rate-limit/rate-limit.decorator';
import { ZodPipe } from '../../common/validation/zod.pipe';
import { FirmSiteService } from './firm-site.service';

const SIGNED_IN = { realm: 'app', auth: 'session', states: ['active'], role: 'any' } as const;
const exceptionFactory = () => new ApiError('NOT_FOUND');
const uuid = new ParseUUIDPipe({ exceptionFactory });
const stageName = new ParseEnumPipe(SiteStage.enum, { exceptionFactory });
const NO_STORE = ['Cache-Control', 'private, no-store'] as const;
const L_FIRM_SITE = { id: 'L-FIRM-SITE', limit: 120, windowS: 60, key: 'user' } as const;

/** A job's site work after its client agreed. 404 while `lab_firm_site` is off. */
@Controller('firms/:firmId/jobs/:jobId/site')
@WebSession()
@Access(SIGNED_IN)
export class FirmSiteController {
  constructor(private readonly site: FirmSiteService) {}

  @Get()
  @Header(...NO_STORE)
  read(
    @CurrentUser() actor: UserActor,
    @Param('firmId', uuid) firm_id: string,
    @Param('jobId', uuid) id: string,
    @Query(new ZodPipe(FirmSiteQuery)) { room }: FirmSiteQuery,
  ): Promise<FirmSite> {
    return this.site.read(actor, { firm_id, id }, room);
  }

  @Put('stages/:stage')
  @RateLimit(L_FIRM_SITE)
  stage(
    @CurrentUser() actor: UserActor,
    @Param('firmId', uuid) firm_id: string,
    @Param('jobId', uuid) id: string,
    @Query(new ZodPipe(FirmSiteQuery)) { room }: FirmSiteQuery,
    @Param('stage', stageName) stage: SiteStage,
    @Body(new ZodPipe(SiteStagePut)) body: SiteStagePut,
  ): Promise<FirmSite> {
    return this.site.putStage(actor, { firm_id, id }, stage, body, room);
  }

  @Post('questions')
  @RateLimit(L_FIRM_SITE)
  @HttpCode(200)
  ask(
    @CurrentUser() actor: UserActor,
    @Param('firmId', uuid) firm_id: string,
    @Param('jobId', uuid) id: string,
    @Query(new ZodPipe(FirmSiteQuery)) { room }: FirmSiteQuery,
    @Body(new ZodPipe(SiteQuestionCreate)) body: SiteQuestionCreate,
  ): Promise<FirmSite> {
    return this.site.ask(actor, { firm_id, id }, body, room);
  }

  @Put('questions/:questionId')
  @RateLimit(L_FIRM_SITE)
  answer(
    @CurrentUser() actor: UserActor,
    @Param('firmId', uuid) firm_id: string,
    @Param('jobId', uuid) id: string,
    @Query(new ZodPipe(FirmSiteQuery)) { room }: FirmSiteQuery,
    @Param('questionId', uuid) questionId: string,
    @Body(new ZodPipe(SiteAnswerPut)) body: SiteAnswerPut,
  ): Promise<FirmSite> {
    return this.site.answer(actor, { firm_id, id }, questionId, body, room);
  }

  @Post('photos')
  @RateLimit(L_FIRM_SITE)
  @HttpCode(200)
  photo(
    @CurrentUser() actor: UserActor,
    @Param('firmId', uuid) firm_id: string,
    @Param('jobId', uuid) id: string,
    @Query(new ZodPipe(FirmSiteQuery)) { room }: FirmSiteQuery,
    @Body(new ZodPipe(SitePhotoCreate)) body: SitePhotoCreate,
  ): Promise<FirmSite> {
    return this.site.addPhoto(actor, { firm_id, id }, body, room);
  }
}
