import {
  FirmClientFileCreate,
  QuoteScope,
  type FirmFile,
  type FirmFileExport,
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
  Put,
} from '@nestjs/common';
import { Access, WebSession } from '../../common/access/access.decorator';
import { CurrentUser, type UserActor } from '../../common/access/current-user.decorator';
import { ApiError } from '../../common/errors/api-error';
import { RateLimit } from '../../common/rate-limit/rate-limit.decorator';
import { ZodPipe } from '../../common/validation/zod.pipe';
import { FirmFilesService } from './firm-files.service';

const SIGNED_IN = { realm: 'app', auth: 'session', states: ['active'], role: 'any' } as const;
const uuid = new ParseUUIDPipe({ exceptionFactory: () => new ApiError('NOT_FOUND') });
const version = new ParseIntPipe({ exceptionFactory: () => new ApiError('NOT_FOUND') });
const NO_STORE = ['Cache-Control', 'private, no-store'] as const;
const VERSION = 'firms/:firmId/jobs/:jobId/estimates/:version';
const L_FIRM_FILES = { id: 'L-FIRM-FILES', limit: 60, windowS: 60, key: 'user' } as const;

/** A firm's files of one version of a quote. 404 while `lab_firm_exports` is off. */
@Controller()
@WebSession()
@Access(SIGNED_IN)
export class FirmFilesController {
  constructor(private readonly files: FirmFilesService) {}

  @Get(`${VERSION}/client-copy`)
  @RateLimit(L_FIRM_FILES)
  @Header(...NO_STORE)
  clientCopy(
    @CurrentUser() actor: UserActor,
    @Param('firmId', uuid) firmId: string,
    @Param('jobId', uuid) jobId: string,
    @Param('version', version) v: number,
  ): Promise<FirmFile> {
    return this.files.build(actor, { firm_id: firmId, id: jobId }, v, 'client');
  }

  @Post(`${VERSION}/client-copy`)
  @RateLimit(L_FIRM_FILES)
  @HttpCode(202)
  makeClientCopy(
    @CurrentUser() actor: UserActor,
    @Param('firmId', uuid) firmId: string,
    @Param('jobId', uuid) jobId: string,
    @Param('version', version) v: number,
    @Body(new ZodPipe(FirmClientFileCreate)) body: FirmClientFileCreate,
  ): Promise<FirmFileExport> {
    return this.files.create(actor, { firm_id: firmId, id: jobId }, v, 'client', body.format);
  }

  @Post(`${VERSION}/internal-copy`)
  @RateLimit(L_FIRM_FILES)
  @HttpCode(202)
  makeInternalCopy(
    @CurrentUser() actor: UserActor,
    @Param('firmId', uuid) firmId: string,
    @Param('jobId', uuid) jobId: string,
    @Param('version', version) v: number,
  ): Promise<FirmFileExport> {
    return this.files.create(actor, { firm_id: firmId, id: jobId }, v, 'internal', 'xlsx');
  }

  @Get(`${VERSION}/files/:exportId`)
  @RateLimit(L_FIRM_FILES)
  @Header(...NO_STORE)
  file(
    @CurrentUser() actor: UserActor,
    @Param('firmId', uuid) firmId: string,
    @Param('jobId', uuid) jobId: string,
    @Param('version', version) v: number,
    @Param('exportId', uuid) exportId: string,
  ): Promise<FirmFileExport> {
    return this.files.read(actor, { firm_id: firmId, id: jobId }, v, exportId);
  }

  @Put('firms/:firmId/jobs/:jobId/estimates/draft/scope')
  @RateLimit(L_FIRM_FILES)
  scope(
    @CurrentUser() actor: UserActor,
    @Param('firmId', uuid) firmId: string,
    @Param('jobId', uuid) jobId: string,
    @Body(new ZodPipe(QuoteScope)) body: QuoteScope,
  ): Promise<FirmFile> {
    return this.files.putScope(actor, { firm_id: firmId, id: jobId }, body);
  }
}
