import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Req,
} from '@nestjs/common';
import {
  PortfolioImportInput,
  PortfolioJobFactsPatch,
  type ImportableJobList,
  type ImportableJobPhotoList,
  type PortfolioImportResult,
  type PortfolioJobFacts,
  type PortfolioProof,
} from '@tatva/contracts';
import type { ActorRequest } from '../../common/access/access.guard';
import { Access, WebSession } from '../../common/access/access.decorator';
import { CurrentUser, type UserActor } from '../../common/access/current-user.decorator';
import { ApiError } from '../../common/errors/api-error';
import { RateLimit } from '../../common/rate-limit/rate-limit.decorator';
import { ZodPipe } from '../../common/validation/zod.pipe';
import { L14 } from '../discovery/discovery.controller';
import { PortfolioImportService } from './portfolio-import.service';

const uuid = new ParseUUIDPipe({ exceptionFactory: () => new ApiError('NOT_FOUND') });
const READ = {
  realm: 'app',
  auth: 'session',
  states: ['active', 'suspended', 'deletion_pending'],
  role: 'professional',
} as const;
const WRITE = { realm: 'app', auth: 'session', states: ['active'], role: 'professional' } as const;

/**
 * HZ-04: the professional's finished jobs and their photos, for import. 404 while the switch is off.
 * The web import page (`/account/portfolio-import`) calls these with the web session cookie.
 */
@WebSession()
@Controller('professionals/me/importable-jobs')
export class ImportableJobsController {
  constructor(private readonly imports: PortfolioImportService) {}

  @Get()
  @Access(READ)
  list(@CurrentUser() actor: UserActor): Promise<ImportableJobList> {
    return this.imports.importableJobs(actor);
  }

  @Get(':jobId/photos')
  @Access(READ)
  photos(
    @CurrentUser() actor: UserActor,
    @Param('jobId', uuid) jobId: string,
  ): Promise<ImportableJobPhotoList> {
    return this.imports.jobPhotos(actor, jobId);
  }
}

/** HZ-04: import a job as a draft, and the job facts of any own project (phone and web). 404 while off. */
@WebSession()
@Controller('professionals/me/portfolio-projects')
export class PortfolioImportController {
  constructor(private readonly imports: PortfolioImportService) {}

  @Post('import')
  @HttpCode(201)
  @Access(WRITE)
  import(
    @CurrentUser() actor: UserActor,
    @Body(new ZodPipe(PortfolioImportInput)) body: PortfolioImportInput,
  ): Promise<PortfolioImportResult> {
    return this.imports.import(actor, body);
  }

  @Get(':id/job-facts')
  @Access(READ)
  facts(
    @CurrentUser() actor: UserActor,
    @Param('id', uuid) id: string,
  ): Promise<PortfolioJobFacts> {
    return this.imports.facts(actor, id);
  }

  @Patch(':id/job-facts')
  @Access(WRITE)
  patchFacts(
    @CurrentUser() actor: UserActor,
    @Param('id', uuid) id: string,
    @Body(new ZodPipe(PortfolioJobFactsPatch)) body: PortfolioJobFactsPatch,
  ): Promise<PortfolioJobFacts> {
    return this.imports.patchFacts(actor, id, body);
  }
}

/** HZ-04 (public): "Done on Tatva" and the job facts of a public project; else the same 404. */
@Controller('portfolio-projects')
export class PortfolioProofController {
  constructor(private readonly imports: PortfolioImportService) {}

  @Get(':id/proof')
  @Access({ realm: 'app', auth: 'optional' })
  @RateLimit(L14)
  proof(@Param('id') id: string, @Req() req: ActorRequest): Promise<PortfolioProof> {
    return this.imports.proof(id, req.actor);
  }
}
