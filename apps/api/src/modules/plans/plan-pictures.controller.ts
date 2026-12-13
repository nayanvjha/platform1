import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Res,
} from '@nestjs/common';
import { PlanPictureRequest, type PlanPictureList, type PlanPictureResult } from '@tatva/contracts';
import type { Response } from 'express';
import { Access, WebSession } from '../../common/access/access.decorator';
import { CurrentUser, type UserActor } from '../../common/access/current-user.decorator';
import { ApiError } from '../../common/errors/api-error';
import { RateLimit } from '../../common/rate-limit/rate-limit.decorator';
import { ZodPipe } from '../../common/validation/zod.pipe';
import { PlanPictureService } from './plan-picture.service';

const uuid = new ParseUUIDPipe({ exceptionFactory: () => new ApiError('NOT_FOUND') });
const WRITE = { realm: 'app', auth: 'session', states: ['active'], role: 'any' } as const;
const READ = {
  realm: 'app',
  auth: 'session',
  states: ['active', 'suspended'],
  role: 'any',
} as const;
const L_PLAN = {
  id: 'L-PLAN',
  limit: 60,
  windowS: 60,
  key: 'user',
  limitSetting: 'design_write_per_min',
} as const;

/**
 * AHS-P07.1: a Tatva AI visual idea from a view of a plan's current saved version. 404 while
 * `plan_picture_from_view` is off.
 */
@Controller('plans')
@WebSession()
export class PlanPicturesController {
  constructor(private readonly pictures: PlanPictureService) {}

  /**
   * Queues one `plan_render` run made from the render (`Idempotency-Key` required; a repeat answers
   * the same run). 201 `{ run_id, status }`; poll `GET /ai/runs/{id}`. 403 for a viewer, 404 for a
   * stranger or while off, 409 `INVALID_STATE` on an old version or a render not ready, 400 for a
   * render of the wrong size, 503 `AI_DISABLED` while `ai.capabilities.plan_render` is off.
   */
  @Post(':id/pictures')
  @HttpCode(201)
  @Access(WRITE)
  @RateLimit(L_PLAN)
  async create(
    @CurrentUser() actor: UserActor,
    @Param('id', uuid) id: string,
    @Body(new ZodPipe(PlanPictureRequest)) body: PlanPictureRequest,
    @Headers('idempotency-key') key: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ): Promise<PlanPictureResult> {
    const result = await this.pictures.create(actor, id, body, key);
    if (result.replayed) res.setHeader('Idempotent-Replayed', 'true');
    return result;
  }

  /**
   * AHS-P07.3: the caller's own pictures of this plan, newest first, with the drift verdict and
   * whether each is still made from the plan as it is now (`current`, `stale_version`,
   * `stale_piece`), computed on read. 404 for a stranger or while the switch is off.
   */
  @Get(':id/pictures')
  @Access(READ)
  async list(
    @CurrentUser() actor: UserActor,
    @Param('id', uuid) id: string,
  ): Promise<PlanPictureList> {
    return this.pictures.list(actor, id);
  }
}
