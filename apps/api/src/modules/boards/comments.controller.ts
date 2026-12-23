import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import {
  BoardCommentsQuery,
  CreateBoardComment,
  type BoardComment,
  type BoardComments,
} from '@tatva/contracts';
import { Access, WebSession } from '../../common/access/access.decorator';
import { CurrentUser, type UserActor } from '../../common/access/current-user.decorator';
import { ApiError } from '../../common/errors/api-error';
import { RateLimit } from '../../common/rate-limit/rate-limit.decorator';
import { ZodPipe } from '../../common/validation/zod.pipe';
import { BoardCommentsService } from './comments.service';

const uuid = new ParseUUIDPipe({ exceptionFactory: () => new ApiError('NOT_FOUND') });
const boardUuid = new ParseUUIDPipe({ exceptionFactory: () => new ApiError('BOARD_NOT_FOUND') });
const WRITE = { realm: 'app', auth: 'session', states: ['active'], role: 'any' } as const;
/** L-32: the same bucket as every other board write. */
const L32 = {
  id: 'L-32',
  limit: 60,
  windowS: 60,
  key: 'user',
  limitSetting: 'boards_write_per_min',
} as const;

/** PT-05 "Can comment": comments on a shared board. 404 while `mvx_board_collab` is off. */
@Controller('boards')
@WebSession()
export class BoardCommentsController {
  constructor(private readonly comments: BoardCommentsService) {}

  @Get(':id/comments')
  @Access({ realm: 'app', auth: 'session', states: ['active', 'suspended'], role: 'any' })
  list(
    @CurrentUser() actor: UserActor,
    @Param('id', boardUuid) id: string,
    @Query(new ZodPipe(BoardCommentsQuery)) query: BoardCommentsQuery,
  ): Promise<BoardComments> {
    return this.comments.list(actor, id, query);
  }

  @Post(':id/comments')
  @Access(WRITE)
  @RateLimit(L32)
  add(
    @CurrentUser() actor: UserActor,
    @Param('id', boardUuid) id: string,
    @Body(new ZodPipe(CreateBoardComment)) body: CreateBoardComment,
  ): Promise<BoardComment> {
    return this.comments.add(actor, id, body);
  }

  @Delete(':id/comments/:commentId')
  @HttpCode(204)
  @Access(WRITE)
  @RateLimit(L32)
  remove(
    @CurrentUser() actor: UserActor,
    @Param('id', boardUuid) id: string,
    @Param('commentId', uuid) commentId: string,
  ): Promise<void> {
    return this.comments.remove(actor, id, commentId);
  }
}
