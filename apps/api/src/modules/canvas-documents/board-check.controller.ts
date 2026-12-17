import { Body, Controller, HttpCode, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { BoardCheckBody, type BoardCheckResult } from '@tatva/contracts';
import { Access, WebSession } from '../../common/access/access.decorator';
import { CurrentUser, type UserActor } from '../../common/access/current-user.decorator';
import { MEMBER_READ } from '../../common/access/policies';
import { ApiError } from '../../common/errors/api-error';
import { RateLimit } from '../../common/rate-limit/rate-limit.decorator';
import { ZodPipe } from '../../common/validation/zod.pipe';
import { BoardCheckService } from './board-check.service';

const uuid = new ParseUUIDPipe({ exceptionFactory: () => new ApiError('NOT_FOUND') });
/** A target set at build: a check reads a whole board, so 30 a minute (as the canvas writes). */
const L_CHECK = { id: 'canvas.check', limit: 30, windowS: 60, key: 'user' } as const;

/** SMC-09: Check this board, for anyone who may view it. A POST that reads only and stores nothing. */
@Controller('canvas/documents')
@WebSession()
export class BoardCheckController {
  constructor(private readonly checks: BoardCheckService) {}

  @Post(':id/check')
  @Access(MEMBER_READ)
  @RateLimit(L_CHECK)
  @HttpCode(200)
  check(
    @CurrentUser() actor: UserActor,
    @Param('id', uuid) id: string,
    @Body(new ZodPipe(BoardCheckBody)) body: BoardCheckBody,
  ): Promise<BoardCheckResult> {
    return this.checks.check(actor, id, body);
  }
}
