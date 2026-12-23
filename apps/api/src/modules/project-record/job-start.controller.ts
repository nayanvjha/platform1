import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { ConfirmDatesBody, LinkJobProjectBody, type StartChecklist } from '@tatva/contracts';
import { Access, WebSession } from '../../common/access/access.decorator';
import { CurrentUser, type UserActor } from '../../common/access/current-user.decorator';
import { ApiError } from '../../common/errors/api-error';
import { RateLimit } from '../../common/rate-limit/rate-limit.decorator';
import { ZodPipe } from '../../common/validation/zod.pipe';
import { JobStartService } from './job-start.service';

const uuid = new ParseUUIDPipe({ exceptionFactory: () => new ApiError('NOT_FOUND') });
const READ = {
  realm: 'app',
  auth: 'session',
  states: ['active', 'suspended'],
  role: 'homeowner',
} as const;
const WRITE = { realm: 'app', auth: 'session', states: ['active'], role: 'homeowner' } as const;
const L_JOB_START = { id: 'L-JOB-START', limit: 30, windowS: 60, key: 'user' } as const;

/** INT-06: the first actions after a homeowner accepts. Behind `features.mvx_job_start`. */
@Controller('projects/:id/start-checklist')
@WebSession()
export class JobStartController {
  constructor(private readonly start: JobStartService) {}

  @Get()
  @Access(READ)
  read(@CurrentUser() actor: UserActor, @Param('id', uuid) id: string): Promise<StartChecklist> {
    return this.start.read(actor, id);
  }

  @Post('dismiss')
  @HttpCode(200)
  @Access(WRITE)
  @RateLimit(L_JOB_START)
  dismiss(@CurrentUser() actor: UserActor, @Param('id', uuid) id: string): Promise<StartChecklist> {
    return this.start.dismiss(actor, id);
  }

  /** The homeowner puts the job on a project of theirs. Once only: a link that is set stays. */
  @Post('project')
  @HttpCode(200)
  @Access(WRITE)
  @RateLimit(L_JOB_START)
  linkProject(
    @CurrentUser() actor: UserActor,
    @Param('id', uuid) id: string,
    @Body(new ZodPipe(LinkJobProjectBody)) body: LinkJobProjectBody,
  ): Promise<StartChecklist> {
    return this.start.linkProject(actor, id, body.home_project_id);
  }

  /** The homeowner says the agreed milestone dates suit them. It changes no date. */
  @Post('dates')
  @HttpCode(200)
  @Access(WRITE)
  @RateLimit(L_JOB_START)
  confirmDates(
    @CurrentUser() actor: UserActor,
    @Param('id', uuid) id: string,
    @Body(new ZodPipe(ConfirmDatesBody)) body: ConfirmDatesBody,
  ): Promise<StartChecklist> {
    return this.start.confirmDates(actor, id, body);
  }
}
