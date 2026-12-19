import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Put } from '@nestjs/common';
import {
  LeadNotePut,
  PipelineStagePatch,
  type Pipeline,
  type PipelineLead,
  type ProMetrics,
} from '@tatva/contracts';
import { Access } from '../../common/access/access.decorator';
import { CurrentUser, type UserActor } from '../../common/access/current-user.decorator';
import { ApiError } from '../../common/errors/api-error';
import { RateLimit } from '../../common/rate-limit/rate-limit.decorator';
import { ZodPipe } from '../../common/validation/zod.pipe';
import { PipelineService } from './pipeline.service';

const uuid = new ParseUUIDPipe({ exceptionFactory: () => new ApiError('NOT_FOUND') });
const READ = {
  realm: 'app',
  auth: 'session',
  states: ['active', 'suspended'],
  role: 'professional',
} as const;
const WRITE = { realm: 'app', auth: 'session', states: ['active'], role: 'professional' } as const;
const L_READ = { id: 'pipeline.read', limit: 120, windowS: 60, key: 'user' } as const;
const L_WRITE = { id: 'pipeline.write', limit: 60, windowS: 60, key: 'user' } as const;

/** HZ-10: the professional's own pipeline, private notes and metrics. 404 while off. */
@Controller('professionals/me')
export class PipelineController {
  constructor(private readonly pipeline: PipelineService) {}

  @Get('pipeline')
  @Access(READ)
  @RateLimit(L_READ)
  list(@CurrentUser() actor: UserActor): Promise<Pipeline> {
    return this.pipeline.pipeline(actor);
  }

  @Get('metrics')
  @Access(READ)
  @RateLimit(L_READ)
  metrics(@CurrentUser() actor: UserActor): Promise<ProMetrics> {
    return this.pipeline.metrics(actor);
  }

  @Patch('conversations/:id/stage')
  @Access(WRITE)
  @RateLimit(L_WRITE)
  stage(
    @CurrentUser() actor: UserActor,
    @Param('id', uuid) id: string,
    @Body(new ZodPipe(PipelineStagePatch)) body: PipelineStagePatch,
  ): Promise<PipelineLead> {
    return this.pipeline.setStage(actor, id, body.stage);
  }

  @Put('conversations/:id/note')
  @Access(WRITE)
  @RateLimit(L_WRITE)
  note(
    @CurrentUser() actor: UserActor,
    @Param('id', uuid) id: string,
    @Body(new ZodPipe(LeadNotePut)) body: LeadNotePut,
  ): Promise<PipelineLead> {
    return this.pipeline.setNote(actor, id, body);
  }
}
