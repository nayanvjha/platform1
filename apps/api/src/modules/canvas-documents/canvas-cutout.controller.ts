import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import {
  CanvasCutoutBody,
  type CanvasCutoutCheck,
  type CanvasCutoutStarted,
  type CanvasCutoutState,
} from '@tatva/contracts';
import { Access, WebSession } from '../../common/access/access.decorator';
import { CurrentUser, type UserActor } from '../../common/access/current-user.decorator';
import { MEMBER_READ, MEMBER_WRITE } from '../../common/access/policies';
import { ApiError } from '../../common/errors/api-error';
import { RateLimit } from '../../common/rate-limit/rate-limit.decorator';
import { ZodPipe } from '../../common/validation/zod.pipe';
import { CanvasCutoutService } from './canvas-cutout.service';

const uuid = new ParseUUIDPipe({ exceptionFactory: () => new ApiError('NOT_FOUND') });
/** FR-6: 20 an hour for each person. Reading how one is going is asked often while it runs. */
const L_START = { id: 'canvas.cutout', limit: 20, windowS: 3600, key: 'user' } as const;
const L_READ = { id: 'canvas.cutout.read', limit: 120, windowS: 60, key: 'user' } as const;

/** MB-03: cut a picture out of its background (`mvx_moodboard_cutout`). */
@Controller('canvas')
@WebSession()
export class CanvasCutoutController {
  constructor(private readonly cutouts: CanvasCutoutService) {}

  @Get('documents/:id/cutout')
  @Access(MEMBER_READ)
  @RateLimit(L_READ)
  check(
    @CurrentUser() actor: UserActor,
    @Param('id', uuid) id: string,
    @Query('element_id', uuid) elementId: string,
  ): Promise<CanvasCutoutCheck> {
    return this.cutouts.check(actor, id, elementId);
  }

  @Post('documents/:id/cutout')
  @HttpCode(202)
  @Access(MEMBER_WRITE)
  @RateLimit(L_START)
  start(
    @CurrentUser() actor: UserActor,
    @Param('id', uuid) id: string,
    @Body(new ZodPipe(CanvasCutoutBody)) body: CanvasCutoutBody,
  ): Promise<CanvasCutoutStarted> {
    return this.cutouts.start(actor, id, body.element_id);
  }

  @Get('cutouts/:jobId')
  @Access(MEMBER_READ)
  @RateLimit(L_READ)
  read(
    @CurrentUser() actor: UserActor,
    @Param('jobId', uuid) jobId: string,
  ): Promise<CanvasCutoutState> {
    return this.cutouts.read(actor, jobId);
  }

  @Post('cutouts/:jobId/cancel')
  @HttpCode(200)
  @Access(MEMBER_WRITE)
  @RateLimit(L_READ)
  cancel(
    @CurrentUser() actor: UserActor,
    @Param('jobId', uuid) jobId: string,
  ): Promise<CanvasCutoutState> {
    return this.cutouts.cancel(actor, jobId);
  }
}
