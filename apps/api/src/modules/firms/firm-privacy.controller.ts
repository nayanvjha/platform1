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
} from '@nestjs/common';
import {
  FirmDeletionCreate,
  FirmPermissionPurpose,
  FirmPermissionPut,
  type FirmAccessHistory,
  type FirmDataExport,
  type FirmDeletionPreview,
  type FirmDeletionReport,
  type FirmPrivacy,
} from '@tatva/contracts';
import { Access, WebSession } from '../../common/access/access.decorator';
import { CurrentUser, type UserActor } from '../../common/access/current-user.decorator';
import { ApiError } from '../../common/errors/api-error';
import { RateLimit } from '../../common/rate-limit/rate-limit.decorator';
import { ZodPipe } from '../../common/validation/zod.pipe';
import { FirmPrivacyService } from './firm-privacy.service';

const SIGNED_IN = { realm: 'app', auth: 'session', states: ['active'], role: 'any' } as const;
const L_FIRM_PRIVACY = { id: 'L-FIRM-PRIVACY', limit: 20, windowS: 3_600, key: 'user' } as const;
const L_FIRM_EXPORT = { id: 'L-FIRM-EXPORT', limit: 5, windowS: 86_400, key: 'user' } as const;
const uuid = new ParseUUIDPipe({ exceptionFactory: () => new ApiError('NOT_FOUND') });
const NO_STORE = ['Cache-Control', 'private, no-store'] as const;

/** For an owner of the firm. 404 while `lab_firm_privacy` is off. */
@Controller()
@WebSession()
@Access(SIGNED_IN)
export class FirmPrivacyController {
  constructor(private readonly privacy: FirmPrivacyService) {}

  @Get('firms/:firmId/privacy')
  @Header(...NO_STORE)
  get(
    @CurrentUser() actor: UserActor,
    @Param('firmId', uuid) firmId: string,
  ): Promise<FirmPrivacy> {
    return this.privacy.get(actor, firmId);
  }

  @Put('firms/:firmId/privacy/:purpose')
  @RateLimit(L_FIRM_PRIVACY)
  put(
    @CurrentUser() actor: UserActor,
    @Param('firmId', uuid) firmId: string,
    @Param('purpose') purpose: string,
    @Body(new ZodPipe(FirmPermissionPut)) body: FirmPermissionPut,
  ): Promise<FirmPrivacy> {
    const known = FirmPermissionPurpose.safeParse(purpose);
    if (!known.success) throw new ApiError('NOT_FOUND');
    return this.privacy.decide(actor, firmId, known.data, body);
  }

  @Get('firms/:firmId/access-history')
  @Header(...NO_STORE)
  history(
    @CurrentUser() actor: UserActor,
    @Param('firmId', uuid) firmId: string,
  ): Promise<FirmAccessHistory> {
    return this.privacy.history(actor, firmId);
  }

  @Post('firms/:firmId/data-exports')
  @HttpCode(202)
  @RateLimit(L_FIRM_EXPORT)
  createExport(
    @CurrentUser() actor: UserActor,
    @Param('firmId', uuid) firmId: string,
  ): Promise<FirmDataExport> {
    return this.privacy.createExport(actor, firmId);
  }

  @Get('firms/:firmId/data-exports/:exportId')
  @Header(...NO_STORE)
  getExport(
    @CurrentUser() actor: UserActor,
    @Param('firmId', uuid) firmId: string,
    @Param('exportId', uuid) exportId: string,
  ): Promise<FirmDataExport> {
    return this.privacy.getExport(actor, firmId, exportId);
  }

  @Get('firms/:firmId/deletion')
  @Header(...NO_STORE)
  preview(
    @CurrentUser() actor: UserActor,
    @Param('firmId', uuid) firmId: string,
  ): Promise<FirmDeletionPreview> {
    return this.privacy.preview(actor, firmId);
  }

  @Post('firms/:firmId/deletion')
  @HttpCode(202)
  @RateLimit(L_FIRM_PRIVACY)
  requestDeletion(
    @CurrentUser() actor: UserActor,
    @Param('firmId', uuid) firmId: string,
    @Body(new ZodPipe(FirmDeletionCreate)) body: FirmDeletionCreate,
  ): Promise<FirmPrivacy> {
    return this.privacy.requestDeletion(actor, firmId, body);
  }

  @Delete('firms/:firmId/deletion')
  @RateLimit(L_FIRM_PRIVACY)
  cancelDeletion(
    @CurrentUser() actor: UserActor,
    @Param('firmId', uuid) firmId: string,
  ): Promise<FirmPrivacy> {
    return this.privacy.cancelDeletion(actor, firmId);
  }

  @Get('firm-deletions/:deletionId')
  @Header(...NO_STORE)
  report(
    @CurrentUser() actor: UserActor,
    @Param('deletionId', uuid) deletionId: string,
  ): Promise<FirmDeletionReport> {
    return this.privacy.report(actor, deletionId);
  }
}
